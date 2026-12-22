//! sec-guard (scope C): checks code before it goes anywhere.

pub mod scan;

use serde::Deserialize;
use serde_json::json;

use crate::audit::{counts, entry, record};
use crate::core::{caller, check_request_id, check_terms, parse, refuse, reply, Host, Reply, MAX_INPUT};
use crate::detect::RULES_VERSION;
use scan::Mode;

const MAX_FILES: usize = 100;
const MAX_PATH: usize = 300;
const MAX_IGNORE: usize = 1000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    path: String,
    code: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ScanInput {
    request_id: String,
    /// One piece of code, or `files`.
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    files: Vec<File>,
    #[serde(default)]
    mode: Option<String>,
    /// Names and other values to report and hide besides the ones that are detected.
    #[serde(default)]
    redact_terms: Vec<String>,
    /// Fingerprints of findings the caller marked as not a problem.
    #[serde(default)]
    ignore: Vec<String>,
}

pub fn parse_mode(mode: Option<&str>) -> Option<Mode> {
    Some(match mode.unwrap_or("all") {
        "secrets" => Mode::Secrets,
        "pii" => Mode::Pii,
        "finance" => Mode::Finance,
        "all" => Mode::All,
        _ => return None,
    })
}

pub struct Outcome {
    pub findings: Vec<scan::Finding>,
    pub truncated: bool,
    pub ignored: usize,
}

/// Scans `(path, code)` pairs and drops the findings whose fingerprint is in `ignore`. The enclave and the local CLI both
/// run this, so their results match.
pub fn scan_many(files: &[(String, String)], mode: Mode, terms: &[String], ignore: &[String]) -> Outcome {
    let mut findings = Vec::new();
    let mut truncated = false;
    let mut ignored = 0usize;
    for (path, code) in files {
        let report = scan::scan_file(path, code, mode, terms);
        truncated |= report.truncated;
        for f in report.findings {
            if ignore.iter().any(|i| i.eq_ignore_ascii_case(&f.fingerprint)) {
                ignored += 1;
            } else {
                findings.push(f);
            }
        }
    }
    if findings.len() > scan::MAX_FINDINGS {
        findings.truncate(scan::MAX_FINDINGS);
        truncated = true;
    }
    Outcome { findings, truncated, ignored }
}

pub fn scan_code(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ScanInput = parse(input)?;
    check_request_id(&req.request_id)?;
    let mode = parse_mode(req.mode.as_deref()).ok_or_else(|| refuse("invalid_input", "mode must be secrets, pii, finance or all"))?;
    let files: Vec<(String, String)> = match (req.code, req.files.is_empty()) {
        (Some(code), true) => vec![(String::new(), code)],
        (None, false) => req.files.into_iter().map(|f| (f.path, f.code)).collect(),
        _ => return Err(refuse("invalid_input", "send code or files, not both")),
    };
    if files.len() > MAX_FILES {
        return Err(refuse("too_large", "at most 100 files per scan"));
    }
    if files.iter().map(|(p, c)| p.len() + c.len()).sum::<usize>() > MAX_INPUT {
        return Err(refuse("too_large", "code may have 32 KiB"));
    }
    if files.iter().any(|(p, _)| p.len() > MAX_PATH || p.chars().any(char::is_control)) {
        return Err(refuse("invalid_input", "a path is too long or has control characters"));
    }
    if req.ignore.len() > MAX_IGNORE || req.ignore.iter().any(|f| f.len() != 16 || !f.bytes().all(|b| b.is_ascii_hexdigit())) {
        return Err(refuse("invalid_input", "ignore holds up to 1000 fingerprints of 16 hex characters"));
    }
    check_terms(&req.redact_terms)?;

    let Outcome { findings, truncated, ignored } = scan_many(&files, mode, &req.redact_terms, &req.ignore);
    let mut by_type: Vec<(&'static str, u32)> = Vec::new();
    for f in &findings {
        match by_type.iter_mut().find(|(k, _)| *k == f.kind) {
            Some((_, n)) => *n += 1,
            None => by_type.push((f.kind, 1)),
        }
    }
    let mut audit = entry(h, &c, "scan");
    audit.outcome = "ok".into();
    audit.counts = counts(&by_type);
    let audit_ref = record(h, &c, &req.request_id, audit)?;
    reply(&json!({
        "findings": findings,
        "truncated": truncated,
        "ignored": ignored,
        "files": files.len(),
        "scanned_rules_version": RULES_VERSION,
        "audit_ref": audit_ref,
        "custom": { "tt_op": "scan", "findings": findings.len().to_string() },
    }))
}
