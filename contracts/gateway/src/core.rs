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
    /// Payment links, by user and code.
    pub const LINKS: &str = "tt-links";
    /// Which user a link code belongs to.
    pub const LINK_CODES: &str = "tt-link-codes";
    /// Transfers recorded for a link, newest first.
    pub const LINK_PAYMENTS: &str = "tt-link-payments";
    /// Transactions already claimed, by chain and hash.
    pub const CHAIN_TXS: &str = "tt-chain-txs";
    /// Lines of cleared payments that were paid on chain.
    pub const PAYOUTS: &str = "tt-payouts";
    /// Each person's own words to hide.
    pub const TERMS: &str = "tt-terms";
    pub const ID: &str = "tt-id";
    pub const ID_WALLETS: &str = "tt-id-wallets";
    pub const ID_PROOFS: &str = "tt-id-proofs";
    pub const ID_PROOF_IDS: &str = "tt-id-proof-ids";
    /// Each person's list of documents, without their texts.
    pub const DOCS: &str = "tt-docs";
    /// A document's text, by user and id.
    pub const DOC_TEXTS: &str = "tt-doc-texts";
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

/// A sponsored user's subject: a marker byte and a 20-byte id. It is 21 bytes long, so it can never be a T3N DID, and
/// the sponsor can reach only these users, never one who signs in with a T3N account of their own.
pub const SPONSORED: u8 = 0xff;

/// The operator's own server, set in `tt-config` under `sponsor` as `{"did": "did:t3n:<40 hex>"}`.
#[derive(serde::Deserialize)]
struct Sponsor {
    did: String,
}

/// The node's host, or the same host with the subject replaced by a sponsored user.
pub struct Acting<'a, H: Host> {
    inner: &'a H,
    user: Option<Vec<u8>>,
}

impl<H: Host> Acting<'_, H> {
    /// The sponsor's call for one of its users.
    pub fn sponsored(&self) -> bool {
        self.user.is_some()
    }
}

impl<H: Host> Host for Acting<'_, H> {
    fn tenant(&self) -> Vec<u8> {
        self.inner.tenant()
    }
    fn subject(&self) -> Option<Vec<u8>> {
        self.user.clone().or_else(|| self.inner.subject())
    }
    // the server only carries the user's own request, so the user is also the one who made it
    fn actor(&self) -> Option<Vec<u8>> {
        self.user.clone().or_else(|| self.inner.actor())
    }
    fn delegated(&self) -> bool {
        self.user.is_none() && self.inner.delegated()
    }
    fn now(&self) -> u64 {
        self.inner.now()
    }
    fn seq(&self) -> u64 {
        self.inner.seq()
    }
    fn get(&self, map: &str, key: &str) -> Result<Option<Vec<u8>>, String> {
        self.inner.get(map, key)
    }
    fn put(&self, map: &str, key: &str, value: &[u8]) -> Result<(), String> {
        self.inner.put(map, key, value)
    }
    fn scan(&self, map: &str, start: &str, end: &str, limit: u32) -> Result<Vec<(String, Vec<u8>)>, String> {
        self.inner.scan(map, start, end, limit)
    }
    fn set_claims_digest(&self, digest: &[u8]) -> Result<(), String> {
        self.inner.set_claims_digest(digest)
    }
    fn post_json(&self, url: &str, bearer: &str, body: Vec<u8>) -> Result<(u16, Vec<u8>), String> {
        self.inner.post_json(url, bearer, body)
    }
    fn log(&self, message: &str) {
        self.inner.log(message)
    }
}

/// The sponsor's DID as 40 hex, if the operator set one.
pub(crate) fn sponsor(h: &impl Host) -> Result<Option<String>, String> {
    let Some(b) = read(h, maps::CONFIG, "sponsor")? else { return Ok(None) };
    let s: Sponsor = serde_json::from_slice(&b).map_err(|_| storage(h, "decode", maps::CONFIG))?;
    Ok(s.did.strip_prefix("did:t3n:").map(str::to_string))
}

/// The sponsor made the call as itself, or through the operator's own grant. That grant is how a sponsor with only an
/// API key gets outbound hosts: an API key cannot write a self-grant, so the tenant grants the hosts to it instead.
/// A grant from anyone else does not count: a user cannot lend the sponsor their account.
pub(crate) fn is_sponsor(h: &impl Host) -> Result<bool, String> {
    let Some(me) = h.actor().or_else(|| h.subject()) else { return Ok(false) };
    let own = !h.delegated() || h.subject().is_some_and(|s| s == h.tenant());
    Ok(own && sponsor(h)?.is_some_and(|s| s == hex::encode(me)))
}

fn is_id(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Runs `f` for the user named in the input's `for_user`, when the sponsor sent it, and otherwise for the caller.
/// `for_user` is taken out of the input before `f` reads it.
pub fn with_user<H: Host>(h: &H, input: Option<&[u8]>, f: impl FnOnce(&Acting<'_, H>, Option<&[u8]>) -> Reply) -> Reply {
    let mut value: Option<Value> = input.and_then(|b| serde_json::from_slice(b).ok());
    let named = value.as_mut().and_then(Value::as_object_mut).and_then(|o| o.remove("for_user"));
    let Some(named) = named else { return f(&Acting { inner: h, user: None }, input) };
    let id = named.as_str().filter(|s| is_id(s)).ok_or_else(|| refuse("invalid_input", "for_user must be 40 lowercase hex"))?;
    if !is_sponsor(h)? {
        return Err(refuse("not_sponsor", "only the operator's server may act for a user"));
    }
    let mut user = vec![SPONSORED];
    user.extend(hex::decode(id).map_err(|_| refuse("invalid_input", "for_user must be 40 lowercase hex"))?);
    let rest = serde_json::to_vec(&value).map_err(|_| refuse("internal", "the input could not be encoded"))?;
    f(&Acting { inner: h, user: Some(user) }, Some(&rest))
}
