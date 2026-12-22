//! The person's own documents: texts kept sealed in the enclave so a task or a chat can use one again. Only the
//! person reads, changes or deletes them; an agent acting for them gets none. A document's words are never in a
//! label, a log or the audit trail, and it is sent to a model only through a task or chat, redacted like any input.

use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::core::{maps, owner, parse, read, refuse, reply, storage, write, Host, Reply, MAX_INPUT};

pub const MAX_DOCS: usize = 50;
pub const MAX_NAME: usize = 120;
/// Where a text came from. The original file is never kept, only the text read from it.
const SOURCES: &[&str] = &["paste", "text", "markdown", "csv", "json", "code", "pdf", "docx"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Meta {
    pub id: String,
    pub name: String,
    pub source: String,
    pub bytes: u32,
    pub version: u32,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    docs: Vec<Meta>,
}

fn index(h: &impl Host, subject: &str) -> Result<Index, String> {
    match read(h, maps::DOCS, subject)? {
        Some(b) => serde_json::from_slice(&b).map_err(|_| storage(h, "decode", maps::DOCS)),
        None => Ok(Index::default()),
    }
}

fn valid_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdInput {
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PutInput {
    /// Absent for a new document.
    id: Option<String>,
    /// The version an edit is based on. Stops one tab from overwriting another.
    base_version: Option<u32>,
    name: String,
    source: String,
    text: String,
}

/// Newest first, without the texts.
pub fn doc_list(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let mut docs = index(h, &c.subject)?.docs;
    docs.sort_by_key(|d| std::cmp::Reverse(d.updated_at));
    let used: u32 = docs.iter().map(|d| d.bytes).sum();
    reply(&json!({ "docs": docs, "max_docs": MAX_DOCS, "max_bytes": MAX_INPUT, "used_bytes": used }))
}

pub fn doc_get(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: IdInput = parse(input)?;
    let meta = valid_id(&req.id)
        .then(|| index(h, &c.subject))
        .transpose()?
        .and_then(|i| i.docs.into_iter().find(|d| d.id == req.id))
        .ok_or_else(|| refuse("not_found", "no such document"))?;
    let text: String = read(h, maps::DOC_TEXTS, &format!("{}|{}", c.subject, req.id))?
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or_else(|| storage(h, "decode", maps::DOC_TEXTS))?;
    reply(&json!({ "doc": meta, "text": text }))
}

pub fn doc_put(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: PutInput = parse(input)?;
    let name = req.name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(refuse("invalid_input", "a name needs 1 to 120 characters"));
    }
    if !SOURCES.contains(&req.source.as_str()) {
        return Err(refuse("invalid_input", "source must be paste, text, markdown, csv, json, code, pdf or docx"));
    }
    if req.text.trim().is_empty() {
        return Err(refuse("invalid_input", "the document is empty"));
    }
    if req.text.len() > MAX_INPUT {
        return Err(refuse("too_large", "a document may have 32 KiB of text"));
    }
    if req.text.contains('\0') {
        return Err(refuse("invalid_input", "the text has a null character"));
    }
    let now = h.now();
    let mut idx = index(h, &c.subject)?;
    let meta = match req.id {
        Some(id) => {
            let d = valid_id(&id).then(|| idx.docs.iter_mut().find(|d| d.id == id)).flatten().ok_or_else(|| refuse("not_found", "no such document"))?;
            if req.base_version != Some(d.version) {
                return Err(refuse("doc_changed", "the document changed since it was read; open it again"));
            }
            d.name = name;
            d.source = req.source;
            d.bytes = req.text.len() as u32;
            d.version += 1;
            d.updated_at = now;
            d.clone()
        }
        None => {
            if idx.docs.len() >= MAX_DOCS {
                return Err(refuse("too_many_docs", "50 documents at most; delete one first"));
            }
            let mut hash = Sha256::new();
            hash.update(b"thrue-doc:");
            hash.update(c.subject.as_bytes());
            hash.update(h.seq().to_be_bytes());
            hash.update(now.to_be_bytes());
            let id = hex::encode(&hash.finalize()[..8]);
            let d = Meta { id, name, source: req.source, bytes: req.text.len() as u32, version: 1, created_at: now, updated_at: now };
            idx.docs.push(d.clone());
            d
        }
    };
    write(h, maps::DOC_TEXTS, &format!("{}|{}", c.subject, meta.id), &req.text)?;
    write(h, maps::DOCS, &c.subject, &idx)?;
    reply(&json!({ "doc": meta, "custom": { "tt_op": "doc_put", "bytes": meta.bytes.to_string() } }))
}

pub fn doc_delete(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: IdInput = parse(input)?;
    let mut idx = index(h, &c.subject)?;
    let before = idx.docs.len();
    idx.docs.retain(|d| d.id != req.id);
    if !valid_id(&req.id) || idx.docs.len() == before {
        return Err(refuse("not_found", "no such document"));
    }
    // the host keeps no delete, so the text is overwritten with nothing
    write(h, maps::DOC_TEXTS, &format!("{}|{}", c.subject, req.id), &"")?;
    write(h, maps::DOCS, &c.subject, &idx)?;
    reply(&json!({ "deleted": req.id }))
}
