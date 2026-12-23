//! The audit trail every guard writes to, and the functions that read it back.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::core::{maps, owner, parse, refuse, reply, storage, write, Caller, Host, Reply};
use crate::detect::RULES_VERSION;

#[derive(Serialize, Deserialize, Default)]
pub(crate) struct Count {
    #[serde(rename = "type")]
    pub(crate) kind: String,
    pub(crate) count: u32,
}

#[derive(Serialize, Deserialize, Default)]
pub(crate) struct AuditEntry {
    pub(crate) action: String,
    pub(crate) at: u64,
    /// The agent's DID on a delegated call.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) agent: Option<String>,
    pub(crate) outcome: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) preset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) model_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) policy_version: Option<u32>,
    /// What a payment decision was for (vendor, invoice, payroll, agent), so payroll can be told from one payment.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub(crate) purpose: Option<String>,
    /// Redacted values or scan findings, by type.
    #[serde(default)]
    pub(crate) counts: Vec<Count>,
    pub(crate) rules_version: String,
}

/// Anonymous copy for the public usage totals: a per-tenant hash instead of the DID.
#[derive(Serialize, Deserialize)]
pub(crate) struct Event {
    at: u64,
    user: String,
    action: String,
    outcome: String,
    counts: Vec<Count>,
}

pub(crate) fn entry(h: &impl Host, c: &Caller, action: &str) -> AuditEntry {
    AuditEntry {
        action: action.into(),
        at: h.now(),
        agent: c.delegated.then(|| format!("did:t3n:{}", c.actor)),
        rules_version: RULES_VERSION.into(),
        ..Default::default()
    }
}

/// Every call writes its own rows. A shared counter would make parallel calls conflict, and the node would then re-run
/// them, provider call included.
pub(crate) fn record(h: &impl Host, c: &Caller, request_id: &str, e: AuditEntry) -> Result<String, String> {
    // newest first
    let audit_ref = format!("{:016x}-{request_id}", u64::MAX - h.seq());
    write(h, maps::AUDIT, &format!("{}:{audit_ref}", c.subject), &e)?;
    let mut hash = Sha256::new();
    hash.update(b"thrue-gateway-user:");
    hash.update(h.tenant());
    hash.update(c.subject.as_bytes());
    let user = hex::encode(&hash.finalize()[..12]);
    let event = Event { at: e.at, user: user.clone(), action: e.action, outcome: e.outcome, counts: e.counts };
    write(h, maps::EVENTS, &format!("{:016x}-{user}-{request_id}", h.seq()), &event)?;
    Ok(audit_ref)
}

pub(crate) fn counts(list: &[(&'static str, u32)]) -> Vec<Count> {
    list.iter().map(|(k, n)| Count { kind: (*k).into(), count: *n }).collect()
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub(crate) struct PageInput {
    #[serde(default)]
    pub(crate) cursor: Option<String>,
    #[serde(default)]
    pub(crate) limit: Option<u32>,
}

impl PageInput {
    pub(crate) fn checked(self, max: u32) -> Result<(Option<String>, u32), String> {
        if self.cursor.as_ref().is_some_and(|c| c.is_empty() || c.len() > 160 || !c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')) {
            return Err(refuse("invalid_input", "unknown cursor"));
        }
        Ok((self.cursor, self.limit.unwrap_or(20).clamp(1, max)))
    }
}

pub(crate) type Rows = Vec<(String, Value)>;

/// Rows after `cursor`, and the cursor of the next page.
pub(crate) fn page(h: &impl Host, map: &str, prefix: &str, cursor: Option<String>, limit: u32) -> Result<(Rows, Option<String>), String> {
    let start = cursor.map_or_else(|| prefix.to_string(), |c| format!("{prefix}{c}\0"));
    let mut rows = h.scan(map, &start, &format!("{prefix}~"), limit + 1).map_err(|_| storage(h, "scan", map))?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let rows: Vec<(String, Value)> =
        rows.into_iter().map(|(k, v)| (k[prefix.len()..].to_string(), serde_json::from_slice(&v).unwrap_or(Value::Null))).collect();
    let next = if more { rows.last().map(|(k, _)| k.clone()) } else { None };
    Ok((rows, next))
}

/// The caller's own audit entries, newest first.
pub fn history(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let (cursor, limit) = parse::<PageInput>(input)?.checked(100)?;
    let (rows, next) = page(h, maps::AUDIT, &format!("{}:", c.subject), cursor, limit)?;
    let entries: Vec<Value> = rows
        .into_iter()
        .map(|(audit_ref, mut v)| {
            if let Some(o) = v.as_object_mut() {
                o.insert("audit_ref".into(), audit_ref.into());
            }
            v
        })
        .collect();
    reply(&json!({ "entries": entries, "next_cursor": next }))
}

/// Anonymous events, oldest first, for the usage dashboard. Only the tenant itself may read them.
pub fn stats(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    if c.subject != hex::encode(h.tenant()) {
        return Err(refuse("operator_only", "only the gateway's operator can read usage events"));
    }
    let (cursor, limit) = parse::<PageInput>(input)?.checked(500)?;
    let (rows, next) = page(h, maps::EVENTS, "", cursor, limit)?;
    reply(&json!({ "events": rows.into_iter().map(|(_, v)| v).collect::<Vec<_>>(), "next_cursor": next }))
}
