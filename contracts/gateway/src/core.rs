//! What the three guards share. They are written against [`Host`] so they run natively in tests.
//!
//! Two kinds of failure:
//! - `Err("T3N_ERROR[code]: …")`: the request was refused before any work. The node rolls the call back.
//! - `Ok({"status": "failed", "code": …})`: work was attempted. The call commits, so its audit entry is kept.
//!
//! No message, log line, label or audit entry may contain input text: only types, counts and codes.

use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;

pub const MAX_INPUT: usize = 32 * 1024;

/// Map tails. The prefix keeps them apart from other contracts of the same tenant.
pub mod maps {
    pub const SECRETS: &str = "tt-secrets";
    pub const CONFIG: &str = "tt-config";
    pub const AUDIT: &str = "tt-audit";
    pub const EVENTS: &str = "tt-events";
    pub const POLICIES: &str = "tt-policies";
    pub const DECISIONS: &str = "tt-decisions";
    /// Newest-first index of `DECISIONS`.
    pub const DECISION_INDEX: &str = "tt-decision-index";
    /// Which request holds an invoice number or payroll period.
    pub const REFERENCES: &str = "tt-references";
    pub const SPEND: &str = "tt-spend";
    pub const SANCTIONS: &str = "tt-sanctions";
    /// Scheduled payments, by user.
    pub const SCHEDULES: &str = "tt-schedules";
}

pub trait Host {
    fn tenant(&self) -> Vec<u8>;
    /// The user the call acts for.
    fn subject(&self) -> Option<Vec<u8>>;
    /// Who made the call: the user, or an agent the user granted.
    fn actor(&self) -> Option<Vec<u8>>;
    fn delegated(&self) -> bool;
    fn now(&self) -> u64;
    fn seq(&self) -> u64;
    fn get(&self, map: &str, key: &str) -> Result<Option<Vec<u8>>, String>;
    fn put(&self, map: &str, key: &str, value: &[u8]) -> Result<(), String>;
    fn scan(&self, map: &str, start: &str, end: &str, limit: u32) -> Result<Vec<(String, Vec<u8>)>, String>;
    fn set_claims_digest(&self, digest: &[u8]) -> Result<(), String>;
    fn post_json(&self, url: &str, bearer: &str, body: Vec<u8>) -> Result<(u16, Vec<u8>), String>;
    fn log(&self, message: &str);
}

pub(crate) type Reply = Result<Vec<u8>, String>;

pub(crate) fn refuse(code: &str, message: &str) -> String {
    format!("T3N_ERROR[{code}]: {message}")
}

pub(crate) fn storage(h: &impl Host, op: &str, map: &str) -> String {
    h.log(&format!("storage {op} failed on {map}"));
    refuse("storage", "the gateway could not reach its storage")
}

pub(crate) fn read(h: &impl Host, map: &str, key: &str) -> Result<Option<Vec<u8>>, String> {
    h.get(map, key).map_err(|_| storage(h, "read", map))
}

pub(crate) fn write(h: &impl Host, map: &str, key: &str, value: &impl Serialize) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|_| storage(h, "encode", map))?;
    h.put(map, key, &bytes).map_err(|_| storage(h, "write", map))
}

/// Serde's own message can quote the input, so it is dropped.
pub(crate) fn parse<T: DeserializeOwned>(input: Option<&[u8]>) -> Result<T, String> {
    serde_json::from_slice(input.unwrap_or(b"{}")).map_err(|_| refuse("invalid_input", "the input does not have the expected shape"))
}

pub(crate) fn reply(v: &Value) -> Reply {
    serde_json::to_vec(v).map_err(|_| refuse("internal", "the reply could not be encoded"))
}

pub(crate) struct Caller {
    pub(crate) subject: String,
    pub(crate) actor: String,
    pub(crate) delegated: bool,
}

pub(crate) fn caller(h: &impl Host) -> Result<Caller, String> {
    let subject = h.subject().ok_or_else(|| refuse("no_caller", "sign in first"))?;
    let actor = h.actor().unwrap_or_else(|| subject.clone());
    Ok(Caller { subject: hex::encode(subject), actor: hex::encode(actor), delegated: h.delegated() })
}

pub(crate) fn owner(h: &impl Host) -> Result<Caller, String> {
    let c = caller(h)?;
    if c.delegated {
        return Err(refuse("owner_only", "only the user can do this; an agent cannot"));
    }
    Ok(c)
}

pub(crate) fn check_request_id(id: &str) -> Result<(), String> {
    let ok = (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    ok.then_some(()).ok_or_else(|| refuse("invalid_input", "request_id must be 8 to 64 letters, digits or dashes"))
}

pub(crate) fn check_terms(terms: &[String]) -> Result<(), String> {
    let ok = terms.len() <= 50 && terms.iter().all(|t| t.trim().len() >= 2 && t.len() <= 100);
    ok.then_some(()).ok_or_else(|| refuse("invalid_input", "at most 50 redact_terms of 2 to 100 characters"))
}
