//! ai-guard (scope B): redact, ask the model, restore.

pub mod llm;
pub mod redact;

use serde::Deserialize;
use serde_json::json;

use crate::audit::{counts, entry, record, AuditEntry};
use crate::core::{caller, check_request_id, check_terms, maps, parse, refuse, reply, Host, Reply, MAX_INPUT};
use crate::detect::{Options, RULES_VERSION};
use llm::{OwnProvider, Preset, Target};
use redact::{RedactError, Redactor};

pub const MAX_INSTRUCTION: usize = 4 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CallInput {
    request_id: String,
    /// The task, e.g. "Summarise this e-mail".
    instruction: String,
    /// The material: finance text or code.
    input: String,
    #[serde(default)]
    preset: Option<String>,
    /// Names and other values the caller wants redacted too.
    #[serde(default)]
    redact_terms: Vec<String>,
    /// The caller's own provider. Without it the operator's is used.
    #[serde(default)]
    provider: Option<OwnProvider>,
}

pub fn safe_llm_call(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: CallInput = parse(input)?;
    check_request_id(&req.request_id)?;
    // the strictest finance preset is the default
    let preset =
        Preset::parse(req.preset.as_deref().unwrap_or("payroll")).ok_or_else(|| refuse("invalid_input", "preset must be invoice, payroll or code-review"))?;
    if req.instruction.trim().is_empty() || req.input.trim().is_empty() {
        return Err(refuse("invalid_input", "instruction and input must not be empty"));
    }
    if req.input.len() > MAX_INPUT || req.instruction.len() > MAX_INSTRUCTION {
        return Err(refuse("too_large", "input may have 32 KiB and instruction 4 KiB"));
    }
    check_terms(&req.redact_terms)?;
    let own = req.provider.as_ref().map(Target::own).transpose().map_err(|m| refuse("invalid_provider", m))?;

    let mut audit = entry(h, &c, "safe_llm_call");
    audit.preset = Some(preset.name().into());
    audit.provider = Some(own.as_ref().map_or(llm::PROVIDER, |t| &t.provider).into());

    let mut redactor = Redactor::default();
    let outcome = run(h, &req, preset, own, &mut redactor, &mut audit);
    let summary = redactor.summary();
    audit.counts = counts(&summary);
    audit.outcome = outcome.as_ref().map_or_else(|code| (*code).to_string(), |_| "ok".to_string());
    let redactions = json!(audit.counts);
    let label = audit.outcome.clone();
    let audit_ref = record(h, &c, &req.request_id, audit)?;
    let custom = json!({ "tt_op": "safe_llm_call", "preset": preset.name(), "outcome": label, "redacted": redactor.total().to_string() });
    match outcome {
        Ok(a) => {
            let r = redactor.restore(&a.text);
            reply(&json!({
                "status": "ok",
                "answer": r.text,
                "truncated": a.truncated,
                "redactions": redactions,
                "unresolved_placeholders": r.unresolved,
                "withheld_placeholders": r.withheld,
                "audit_ref": audit_ref,
                "rules_version": RULES_VERSION,
                "custom": custom,
            }))
        }
        Err(code) => reply(&json!({
            "status": "failed",
            "code": code,
            "redactions": redactions,
            "audit_ref": audit_ref,
            "rules_version": RULES_VERSION,
            "custom": custom,
        })),
    }
}

/// Redact, then call. Every error returns before raw text could leave, and none falls back to sending it.
fn run(
    h: &impl Host,
    req: &CallInput,
    preset: Preset,
    own: Option<Target>,
    redactor: &mut Redactor,
    audit: &mut AuditEntry,
) -> Result<llm::Answer, &'static str> {
    let opts = Options { amounts: preset.amounts(), bare_amounts: preset == Preset::Payroll, wallets: preset.amounts(), terms: &req.redact_terms, code: false };
    let masked = redactor.redact(&[&req.instruction, &req.input], &opts).map_err(|e| match e {
        RedactError::TooManyValues => "too_many_values",
        RedactError::Leak => "redaction_failed",
    })?;
    let target = match own {
        Some(t) => t,
        None => sealed(h).ok_or("not_configured")?,
    };
    audit.model = Some(target.model.clone());
    let (code, payload) = h.post_json(&target.url, &target.key, llm::request_body(&target, preset, &masked[0], &masked[1])).map_err(|e| {
        // the host's text names hosts and grants only, but it is still not passed on
        let denied = ["egress", "allowlist", "grant"].iter().any(|w| e.contains(w));
        if denied {
            "egress_not_granted"
        } else {
            "provider_unreachable"
        }
    })?;
    match code {
        200 => {}
        401 | 403 => return Err("provider_auth"),
        402 => return Err("provider_no_credit"),
        // an unknown model or path, or a field this model does not take
        400 | 404 | 422 => return Err("provider_rejected"),
        429 => return Err("provider_busy"),
        _ => {
            h.log(&format!("provider answered HTTP {code}"));
            return Err("provider_error");
        }
    }
    let answer = llm::parse_answer(&payload).ok_or("provider_error")?;
    audit.model_tokens = Some(answer.tokens);
    Ok(answer)
}

/// The operator's provider. Missing or broken settings mean no call, never another provider.
fn sealed(h: &impl Host) -> Option<Target> {
    let config = llm::parse_config(&h.get(maps::CONFIG, "provider").ok()??)?;
    let key = String::from_utf8(h.get(maps::SECRETS, "featherless_api_key").ok()??).ok()?;
    Target::sealed(config, &key)
}
