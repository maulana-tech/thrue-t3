//! sec-guard (scope C): checks code before it goes anywhere.

pub mod scan;

use serde::Deserialize;
use serde_json::json;

use crate::audit::{counts, entry, record};
use crate::core::{caller, check_request_id, check_terms, parse, refuse, reply, Host, Reply, MAX_INPUT};
use crate::detect::RULES_VERSION;
use scan::Mode;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ScanInput {
    request_id: String,
    code: String,
    #[serde(default)]
    mode: Option<String>,
    /// Names and other values to report and hide besides the ones that are detected.
    #[serde(default)]
    redact_terms: Vec<String>,
}

pub fn scan_code(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ScanInput = parse(input)?;
    check_request_id(&req.request_id)?;
    let mode = match req.mode.as_deref().unwrap_or("all") {
        "secrets" => Mode::Secrets,
        "pii" => Mode::Pii,
        "finance" => Mode::Finance,
        "all" => Mode::All,
        _ => return Err(refuse("invalid_input", "mode must be secrets, pii, finance or all")),
    };
    if req.code.len() > MAX_INPUT {
        return Err(refuse("too_large", "code may have 32 KiB"));
    }
    check_terms(&req.redact_terms)?;
    let report = scan::scan(&req.code, mode, &req.redact_terms);
    let mut by_type: Vec<(&'static str, u32)> = Vec::new();
    for f in &report.findings {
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
        "findings": report.findings,
        "truncated": report.truncated,
        "scanned_rules_version": RULES_VERSION,
        "audit_ref": audit_ref,
        "custom": { "tt_op": "scan", "findings": report.findings.len().to_string() },
    }))
}
