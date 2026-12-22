//! Identity: a person or business keeps its profile sealed here, proves which wallets it controls, and shares proofs
//! of claims about itself without showing the profile.
//!
//! Two kinds of fact, never mixed up. What the owner *declares* (name, country, registration) is shown as declared:
//! nobody has checked it. What the enclave *checks* itself (a wallet signed for this account, the wallets are not on
//! the sanctions list, how long the profile exists) is marked checked. A proof records which is which.

pub mod wallet;

use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::audit::{entry, record};
use crate::core::{caller, maps, owner, parse, read, refuse, reply, write, Host, Reply};
use crate::ops_guard::rules::{normalise, Sanctions};

pub const MAX_WALLETS: usize = 10;
pub const MAX_CLAIMS: usize = 10;
pub const MAX_PROOFS: usize = 100;
/// A wallet signature older than this is not accepted.
pub const SIGNATURE_SECS: u64 = 24 * 60 * 60;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Business,
    Person,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub kind: Kind,
    pub legal_name: String,
    /// ISO 3166-1 alpha-2, such as ID or SG.
    pub country: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registration_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tax_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub website: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Wallet {
    /// Lowercase.
    pub address: String,
    pub proven_at: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Identity {
    pub version: u32,
    pub created_at: u64,
    pub updated_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<Profile>,
    #[serde(default)]
    pub wallets: Vec<Wallet>,
}

/// One thing a proof can say. Each is checked against the sealed profile when the proof is made.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Claim {
    /// A business, or a person.
    Kind { is: Kind },
    /// Its country is one of these.
    Country { r#in: Vec<String> },
    /// It gave a registration number.
    Registered,
    /// Its legal name is this, ignoring case and spacing.
    LegalName { is: String },
    /// It proved control of this wallet.
    ControlsWallet { address: String },
    /// None of its proven wallets is on the sanctions list.
    NotSanctioned,
    /// Its profile exists for at least this many days.
    KnownForDays { at_least: u32 },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Checked {
    pub claim: Claim,
    pub holds: bool,
    /// `declared`: the owner says so. `checked`: the enclave checked it.
    pub basis: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Proof {
    pub id: String,
    /// Whom it is about.
    pub did: String,
    pub claims: Vec<Checked>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub issued_at: u64,
    pub expires_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revoked_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screening_version: Option<String>,
}

fn text(field: &str, value: &str, max: usize) -> Result<(), String> {
    let ok = !value.trim().is_empty() && value.len() <= max && !value.chars().any(char::is_control);
    ok.then_some(()).ok_or_else(|| refuse("invalid_input", &format!("{field} must have 1 to {max} characters")))
}

fn country(c: &str) -> bool {
    c.len() == 2 && c.bytes().all(|b| b.is_ascii_uppercase())
}

fn load(h: &impl Host, subject: &str) -> Result<Identity, String> {
    Ok(read(h, maps::ID, subject)?.and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default())
}

fn store(h: &impl Host, subject: &str, mut id: Identity) -> Result<Identity, String> {
    let now = h.now();
    id.version += 1;
    id.updated_at = now;
    if id.created_at == 0 {
        id.created_at = now;
    }
    write(h, maps::ID, subject, &id)?;
    Ok(id)
}

pub fn id_get(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let id = load(h, &c.subject)?;
    reply(&json!({ "identity": id, "did": format!("did:t3n:{}", c.subject), "now": h.now() }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetInput {
    base_version: u32,
    profile: Profile,
}

pub fn id_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: SetInput = parse(input)?;
    let mut p = req.profile;
    p.legal_name = p.legal_name.split_whitespace().collect::<Vec<_>>().join(" ");
    text("legal_name", &p.legal_name, 200)?;
    p.country = p.country.trim().to_ascii_uppercase();
    if !country(&p.country) {
        return Err(refuse("invalid_input", "country is a two-letter code such as ID or SG"));
    }
    for (field, value, max) in [("registration_number", &mut p.registration_number, 64), ("tax_id", &mut p.tax_id, 64), ("website", &mut p.website, 200)] {
        *value = value.take().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        if let Some(v) = value {
            text(field, v, max)?;
        }
    }
    let mut id = load(h, &c.subject)?;
    if id.version != req.base_version {
        return Err(refuse("id_changed", "the profile changed since you read it; read it again"));
    }
    id.profile = Some(p);
    reply(&json!({ "identity": store(h, &c.subject, id)? }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WalletInput {
    address: String,
    issued_at: u64,
    /// The wallet's `personal_sign` of [`wallet::message`], 0x and 130 hex characters.
    signature: String,
}

/// Adds a wallet once it signed the message naming this account. Anyone can type an address; only its key can sign.
pub fn id_wallet_add(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: WalletInput = parse(input)?;
    let address = req.address.trim().to_ascii_lowercase();
    if !crate::pay::chain::valid_address(&address) {
        return Err(refuse("invalid_input", "address must be a 0x address"));
    }
    let now = h.now();
    if req.issued_at > now + 300 || req.issued_at + SIGNATURE_SECS < now {
        return Err(refuse("signature_expired", "sign a fresh message: this one is more than a day old"));
    }
    let signed_by = wallet::recover(&wallet::message(&address, &c.subject, req.issued_at), &req.signature)
        .ok_or_else(|| refuse("bad_signature", "the signature could not be read"))?;
    if signed_by != address {
        return Err(refuse("bad_signature", "this signature was not made by that wallet"));
    }
    let holder: Option<String> = read(h, maps::ID_WALLETS, &address)?.and_then(|b| serde_json::from_slice(&b).ok());
    if holder.as_deref().is_some_and(|s| !s.is_empty() && s != c.subject) {
        return Err(refuse("wallet_taken", "another account proved this wallet; it must remove it first"));
    }
    let mut id = load(h, &c.subject)?;
    id.wallets.retain(|w| w.address != address);
    if id.wallets.len() >= MAX_WALLETS {
        return Err(refuse("too_many_wallets", "10 wallets at most"));
    }
    id.wallets.push(Wallet { address: address.clone(), proven_at: now });
    write(h, maps::ID_WALLETS, &address, &c.subject)?;
    reply(&json!({ "identity": store(h, &c.subject, id)? }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AddressInput {
    address: String,
}

pub fn id_wallet_remove(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: AddressInput = parse(input)?;
    let address = req.address.trim().to_ascii_lowercase();
    let mut id = load(h, &c.subject)?;
    let before = id.wallets.len();
    id.wallets.retain(|w| w.address != address);
    if id.wallets.len() == before {
        return Err(refuse("not_found", "no such wallet"));
    }
    // the store has no delete: an empty holder is no holder
    write(h, maps::ID_WALLETS, &address, &"")?;
    reply(&json!({ "identity": store(h, &c.subject, id)? }))
}

/// Whether someone proved control of this counterparty, which must be a normalised 0x address.
pub(crate) fn proven(h: &impl Host, counterparty: &str) -> Result<bool, String> {
    if !crate::pay::chain::valid_address(counterparty) {
        return Ok(false);
    }
    let holder: Option<String> = read(h, maps::ID_WALLETS, counterparty)?.and_then(|b| serde_json::from_slice(&b).ok());
    Ok(holder.is_some_and(|s| !s.is_empty()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProveInput {
    claims: Vec<Claim>,
    #[serde(default)]
    note: Option<String>,
    /// How long it stays valid. 30 days unless given; at most a year.
    #[serde(default)]
    days: Option<u32>,
}

fn check(claim: &Claim, id: &Identity, sanctions: Option<&Sanctions>, now: u64) -> Result<(bool, &'static str), String> {
    let declared =
        |f: &dyn Fn(&Profile) -> bool| id.profile.as_ref().map(|p| (f(p), "declared")).ok_or_else(|| refuse("no_profile", "fill in the profile first"));
    match claim {
        Claim::Kind { is } => declared(&|p| p.kind == *is),
        Claim::Country { r#in } => declared(&|p| r#in.contains(&p.country)),
        Claim::Registered => declared(&|p| p.registration_number.is_some()),
        Claim::LegalName { is } => declared(&|p| normalise(&p.legal_name) == normalise(is)),
        Claim::ControlsWallet { address } => Ok((id.wallets.iter().any(|w| w.address == address.to_ascii_lowercase()), "checked")),
        Claim::NotSanctioned => {
            let list = sanctions.ok_or_else(|| refuse("screening_unavailable", "the sanctions list is not loaded"))?;
            if id.wallets.is_empty() {
                return Err(refuse("invalid_input", "prove a wallet first: not_sanctioned is about your wallets"));
            }
            Ok((!id.wallets.iter().any(|w| list.addresses.binary_search(&normalise(&w.address)).is_ok()), "checked"))
        }
        Claim::KnownForDays { at_least } => Ok((id.created_at > 0 && now.saturating_sub(id.created_at) >= u64::from(*at_least) * 86_400, "checked")),
    }
}

fn valid_claim(claim: &Claim) -> Result<(), String> {
    let ok = match claim {
        Claim::Country { r#in } => !r#in.is_empty() && r#in.len() <= 50 && r#in.iter().all(|c| country(c)),
        Claim::LegalName { is } => !is.trim().is_empty() && is.len() <= 200,
        Claim::ControlsWallet { address } => crate::pay::chain::valid_address(address),
        Claim::KnownForDays { at_least } => (1..=3650).contains(at_least),
        _ => true,
    };
    ok.then_some(()).ok_or_else(|| refuse("invalid_input", "a claim is not well formed"))
}

/// A proof of claims about the owner, kept here so anyone with its id can check it. It never holds the profile.
pub fn id_prove(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: ProveInput = parse(input)?;
    if req.claims.is_empty() || req.claims.len() > MAX_CLAIMS {
        return Err(refuse("invalid_input", "a proof has 1 to 10 claims"));
    }
    if let Some(n) = &req.note {
        text("note", n, 200)?;
    }
    let days = req.days.unwrap_or(30);
    if !(1..=365).contains(&days) {
        return Err(refuse("invalid_input", "days must be 1 to 365"));
    }
    let id = load(h, &c.subject)?;
    let sanctions: Option<Sanctions> = read(h, maps::SANCTIONS, "current")?.and_then(|b| serde_json::from_slice(&b).ok());
    let now = h.now();
    let mut claims = Vec::with_capacity(req.claims.len());
    for claim in req.claims {
        valid_claim(&claim)?;
        let (holds, basis) = check(&claim, &id, sanctions.as_ref(), now)?;
        // a proof says only what is true: a claim that does not hold is refused, not published as false
        if !holds {
            return Err(refuse("claim_does_not_hold", &format!("{} does not hold for you", serde_json::to_string(&claim).unwrap_or_default())));
        }
        claims.push(Checked { claim, holds, basis: basis.into() });
    }
    let existing = h
        .scan(maps::ID_PROOFS, &format!("{}|", c.subject), &format!("{}|~", c.subject), MAX_PROOFS as u32 + 1)
        .map_err(|_| crate::core::storage(h, "scan", maps::ID_PROOFS))?;
    if existing.len() >= MAX_PROOFS {
        return Err(refuse("too_many_proofs", "100 proofs at most"));
    }
    let mut hash = Sha256::new();
    hash.update(b"thrue-id-proof:");
    hash.update(c.subject.as_bytes());
    hash.update(h.seq().to_be_bytes());
    hash.update(now.to_be_bytes());
    let proof_id = hex::encode(&hash.finalize()[..8]);
    let uses_screening = claims.iter().any(|k| k.claim == Claim::NotSanctioned);
    let proof = Proof {
        id: proof_id.clone(),
        did: format!("did:t3n:{}", c.subject),
        claims,
        note: req.note.map(|n| n.trim().to_string()),
        issued_at: now,
        expires_at: now + u64::from(days) * 86_400,
        revoked_at: None,
        screening_version: if uses_screening { sanctions.map(|s| s.version) } else { None },
    };
    write(h, maps::ID_PROOFS, &format!("{}|{proof_id}", c.subject), &proof)?;
    write(h, maps::ID_PROOF_IDS, &proof_id, &c.subject)?;
    let mut audit = entry(h, &c, "id_proof");
    audit.outcome = "issued".into();
    let audit_ref = record(h, &c, &format!("id-{proof_id}"), audit)?;
    reply(&json!({ "proof": proof, "audit_ref": audit_ref }))
}

pub fn id_proofs(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let rows = h
        .scan(maps::ID_PROOFS, &format!("{}|", c.subject), &format!("{}|~", c.subject), MAX_PROOFS as u32)
        .map_err(|_| crate::core::storage(h, "scan", maps::ID_PROOFS))?;
    let mut proofs: Vec<Proof> = rows.iter().filter_map(|(_, v)| serde_json::from_slice(v).ok()).collect();
    proofs.sort_by_key(|p| std::cmp::Reverse(p.issued_at));
    reply(&json!({ "proofs": proofs, "now": h.now() }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdInput {
    id: String,
}

fn valid_proof_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

pub fn id_revoke(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: IdInput = parse(input)?;
    let key = format!("{}|{}", c.subject, req.id);
    let mut proof: Proof = valid_proof_id(&req.id)
        .then(|| read(h, maps::ID_PROOFS, &key))
        .transpose()?
        .flatten()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or_else(|| refuse("not_found", "no such proof"))?;
    if proof.revoked_at.is_none() {
        proof.revoked_at = Some(h.now());
        write(h, maps::ID_PROOFS, &key, &proof)?;
    }
    reply(&json!({ "proof": proof }))
}

/// Anyone with a proof's id may check it: the id is what its owner shares.
pub fn id_verify(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let req: IdInput = parse(input)?;
    let missing = || refuse("not_found", "no such proof");
    if !valid_proof_id(&req.id) {
        return Err(missing());
    }
    let subject: String = read(h, maps::ID_PROOF_IDS, &req.id)?.and_then(|b| serde_json::from_slice(&b).ok()).ok_or_else(missing)?;
    let proof: Proof = read(h, maps::ID_PROOFS, &format!("{subject}|{}", req.id))?.and_then(|b| serde_json::from_slice(&b).ok()).ok_or_else(missing)?;
    let now = h.now();
    let state = if proof.revoked_at.is_some() {
        "revoked"
    } else if proof.expires_at <= now {
        "expired"
    } else {
        "valid"
    };
    reply(&json!({ "proof": proof, "state": state, "now": now }))
}

/// For tests and tools: what a wallet signs.
pub fn wallet_message(address: &str, subject: &str, issued_at: u64) -> String {
    wallet::message(address, subject, issued_at)
}
