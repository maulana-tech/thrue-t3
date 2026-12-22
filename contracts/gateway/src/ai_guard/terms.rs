//! The person's own list of words to hide: names of people, companies, projects. Detection cannot know them, so the
//! person lists them once and every ask and chat hides them. Only the person reads or changes the list; an agent
//! acting for them gets its effect, never the words.

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::core::{maps, owner, parse, read, refuse, reply, storage, write, Host, Reply};

pub const MAX_SAVED: usize = 200;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Saved {
    pub version: u32,
    pub updated_at: u64,
    pub terms: Vec<String>,
}

/// The saved list, or an empty one.
pub(crate) fn saved(h: &impl Host, subject: &str) -> Result<Saved, String> {
    match read(h, maps::TERMS, subject)? {
        Some(bytes) => serde_json::from_slice(&bytes).map_err(|_| storage(h, "decode", maps::TERMS)),
        None => Ok(Saved::default()),
    }
}

/// The request's own terms and the saved ones, each once, ignoring case.
pub(crate) fn with_saved(h: &impl Host, subject: &str, own: &[String]) -> Result<Vec<String>, String> {
    let mut all: Vec<String> = own.iter().map(|t| t.trim().to_string()).collect();
    for t in saved(h, subject)?.terms {
        if !all.iter().any(|a| a.eq_ignore_ascii_case(&t)) {
            all.push(t);
        }
    }
    Ok(all)
}

pub fn terms_get(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let s = saved(h, &c.subject)?;
    reply(&json!({ "version": s.version, "updated_at": s.updated_at, "terms": s.terms }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetInput {
    /// The version this edit is based on; 0 for the first list. Stops one tab from overwriting another.
    base_version: u32,
    terms: Vec<String>,
}

pub fn terms_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: SetInput = parse(input)?;
    let mut terms: Vec<String> = Vec::with_capacity(req.terms.len());
    for t in req.terms {
        let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
        if t.chars().count() < 2 || t.len() > 100 {
            return Err(refuse("invalid_input", "each word or name needs 2 to 100 characters"));
        }
        if !terms.iter().any(|a| a.eq_ignore_ascii_case(&t)) {
            terms.push(t);
        }
    }
    if terms.len() > MAX_SAVED {
        return Err(refuse("too_many_terms", "at most 200 words and names"));
    }
    terms.sort_by_key(|t| t.to_lowercase());
    let version = saved(h, &c.subject)?.version;
    if version != req.base_version {
        return Err(refuse("terms_changed", "the list changed since it was read; load it again"));
    }
    let s = Saved { version: version + 1, updated_at: h.now(), terms };
    write(h, maps::TERMS, &c.subject, &s)?;
    // the words themselves are never in a label, a log or the audit trail
    reply(
        &json!({ "version": s.version, "updated_at": s.updated_at, "terms": s.terms, "custom": { "tt_op": "terms_set", "count": s.terms.len().to_string() } }),
    )
}
