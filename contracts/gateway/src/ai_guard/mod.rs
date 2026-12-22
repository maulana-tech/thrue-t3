//! ai-guard (scope B): redact, ask the model, restore.

pub mod llm;
pub mod redact;
pub mod terms;

pub use terms::{terms_get, terms_set};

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
    let preset = preset_of(req.preset.as_deref(), "payroll")?;
    if req.instruction.trim().is_empty() || req.input.trim().is_empty() {
        return Err(refuse("invalid_input", "instruction and input must not be empty"));
    }
    if req.input.len() > MAX_INPUT || req.instruction.len() > MAX_INSTRUCTION {
        return Err(refuse("too_large", "input may have 32 KiB and instruction 4 KiB"));
    }
    check_terms(&req.redact_terms)?;
    let own = req.provider.as_ref().map(Target::own).transpose().map_err(|m| refuse("invalid_provider", m))?;
    let hide = terms::with_saved(h, &c.subject, &req.redact_terms)?;
    let ask = Ask { op: "safe_llm_call", request_id: &req.request_id, preset, terms: &hide, own };
    answer(h, &c, ask, &[&req.instruction, &req.input], |target, masked| llm::request_body(target, preset, &masked[0], &masked[1]))
}

/// Turns in one `safe-chat` call. A longer conversation sends only its latest turns.
pub const MAX_TURNS: usize = 40;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Turn {
    /// `user` or `assistant`.
    role: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChatInput {
    request_id: String,
    /// The conversation so far, oldest first, ending with the person's new message.
    messages: Vec<Turn>,
    /// The person's own standing instruction for the conversation.
    #[serde(default)]
    system: Option<String>,
    #[serde(default)]
    preset: Option<String>,
    #[serde(default)]
    redact_terms: Vec<String>,
    #[serde(default)]
    provider: Option<OwnProvider>,
}

/// A conversation. Every turn is redacted with one map, so a value is the same token in every message (also in earlier
/// answers, which come back with real values), and the answer is restored with that map. Nothing of it is stored.
pub fn safe_chat(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ChatInput = parse(input)?;
    check_request_id(&req.request_id)?;
    let preset = preset_of(req.preset.as_deref(), "general")?;
    let n = req.messages.len();
    if n == 0 || n > MAX_TURNS {
        return Err(refuse("invalid_input", "messages must hold 1 to 40 turns"));
    }
    let roles_ok = req.messages.iter().all(|t| t.role == "user" || t.role == "assistant");
    if !roles_ok || req.messages[n - 1].role != "user" || req.messages.iter().any(|t| t.content.trim().is_empty()) {
        return Err(refuse("invalid_input", "each turn is user or assistant with text, and the last is the user's"));
    }
    let total: usize = req.messages.iter().map(|t| t.content.len()).sum();
    if total > MAX_INPUT || req.system.as_ref().is_some_and(|s| s.len() > MAX_INSTRUCTION) {
        return Err(refuse("too_large", "messages may have 32 KiB together and system 4 KiB"));
    }
    check_terms(&req.redact_terms)?;
    let own = req.provider.as_ref().map(Target::own).transpose().map_err(|m| refuse("invalid_provider", m))?;
    let system = req.system.as_deref().filter(|s| !s.trim().is_empty());
    let mut texts: Vec<&str> = req.messages.iter().map(|t| t.content.as_str()).collect();
    if let Some(s) = system {
        texts.push(s);
    }
    let hide = terms::with_saved(h, &c.subject, &req.redact_terms)?;
    let ask = Ask { op: "safe_chat", request_id: &req.request_id, preset, terms: &hide, own };
    answer(h, &c, ask, &texts, |target, masked| {
        let turns: Vec<(&str, String)> = req.messages.iter().zip(masked).map(|(t, m)| (t.role.as_str(), m.clone())).collect();
        llm::chat_body(target, preset, system.map(|_| masked[n].as_str()), &turns)
    })
}

fn preset_of(name: Option<&str>, default: &str) -> Result<Preset, String> {
    Preset::parse(name.unwrap_or(default)).ok_or_else(|| refuse("invalid_input", "preset must be invoice, payroll, code-review or general"))
}

struct Ask<'a> {
    op: &'static str,
    request_id: &'a str,
    preset: Preset,
    terms: &'a [String],
    own: Option<Target>,
}

/// Redact `texts`, call the model with the body `build` makes from them, restore, and audit. Every error returns before
/// raw text could leave, and none falls back to sending it.
fn answer(h: &impl Host, c: &crate::core::Caller, ask: Ask<'_>, texts: &[&str], build: impl FnOnce(&Target, &[String]) -> Vec<u8>) -> Reply {
    let preset = ask.preset;
    let mut audit = entry(h, c, ask.op);
    audit.preset = Some(preset.name().into());
    audit.provider = Some(ask.own.as_ref().map_or(llm::PROVIDER, |t| &t.provider).into());

    let mut redactor = Redactor::default();
    let outcome = run(h, preset, ask.terms, ask.own, texts, build, &mut redactor, &mut audit);
    let summary = redactor.summary();
    audit.counts = counts(&summary);
    audit.outcome = outcome.as_ref().map_or_else(|code| (*code).to_string(), |_| "ok".to_string());
    let redactions = json!(audit.counts);
    let label = audit.outcome.clone();
    let audit_ref = record(h, c, ask.request_id, audit)?;
    let custom = json!({ "tt_op": ask.op, "preset": preset.name(), "outcome": label, "redacted": redactor.total().to_string() });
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

#[allow(clippy::too_many_arguments)]
fn run(
    h: &impl Host,
    preset: Preset,
    terms: &[String],
    own: Option<Target>,
    texts: &[&str],
    build: impl FnOnce(&Target, &[String]) -> Vec<u8>,
    redactor: &mut Redactor,
    audit: &mut AuditEntry,
) -> Result<llm::Answer, &'static str> {
    let opts = Options { amounts: preset.amounts(), bare_amounts: preset == Preset::Payroll, wallets: preset.wallets(), terms, code: false };
    let masked = redactor.redact(texts, &opts).map_err(|e| match e {
        RedactError::TooManyValues => "too_many_values",
        RedactError::Leak => "redaction_failed",
    })?;
    let target = match own {
        Some(t) => t,
        None => sealed(h).ok_or("not_configured")?,
    };
    audit.model = Some(target.model.clone());
    let (code, payload) = h.post_json(&target.url, &target.key, build(&target, &masked)).map_err(|e| {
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
