//! ops-guard (scope A): policy, approvals and receipts for proposed payments.

pub mod rules;

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::audit::{entry, page, record, PageInput};
use crate::core::{caller, check_request_id, maps, owner, parse, read, refuse, reply, storage, write, Caller, Host, Reply};
use rules::{AgentCall, Decision, Issue, Line, Policy, Purpose, Rules, Sanctions};

pub mod schedule;

fn load_policy(h: &impl Host, subject: &str) -> Result<Option<Policy>, String> {
    let Some(bytes) = read(h, maps::POLICIES, &format!("{subject}:current"))? else { return Ok(None) };
    // an unreadable policy must not look like "no policy yet" to policy-set, which would restart the versions
    serde_json::from_slice(&bytes).map(Some).map_err(|_| storage(h, "decode", maps::POLICIES))
}

pub fn policy_get(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    reply(&json!({ "policy": load_policy(h, &c.subject)? }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PolicyInput {
    /// The version this edit is based on; 0 for the first policy. Stops one tab from overwriting another.
    base_version: u32,
    rules: Rules,
}

pub fn policy_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: PolicyInput = parse(input)?;
    let rules = req.rules.checked().map_err(|m| refuse("invalid_policy", m))?;
    let version = load_policy(h, &c.subject)?.map_or(0, |p| p.version);
    if version != req.base_version {
        return Err(refuse("policy_changed", "the policy changed since it was read; load it again"));
    }
    let policy = Policy { version: version + 1, updated_at: h.now(), rules };
    // old versions stay, so an old decision can still be explained
    write(h, maps::POLICIES, &format!("{}:v{:010}", c.subject, policy.version), &policy)?;
    write(h, maps::POLICIES, &format!("{}:current", c.subject), &policy)?;
    reply(&json!({ "policy": policy, "custom": { "tt_op": "policy_set", "policy_version": policy.version.to_string() } }))
}

pub const MAX_LINES: usize = 100;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct GuardInput {
    pub(crate) request_id: String,
    pub(crate) purpose: Purpose,
    /// Invoice number or payroll period; the same one is not paid twice.
    #[serde(default)]
    pub(crate) reference: Option<String>,
    pub(crate) currency: String,
    /// One line, or one per employee for payroll.
    pub(crate) lines: Vec<Line>,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Receipt {
    pub(crate) request_id: String,
    pub(crate) decision: Decision,
    pub(crate) reason: String,
    /// The lines that caused a denial.
    pub(crate) issues: Vec<Issue>,
    pub(crate) purpose: Purpose,
    pub(crate) reference: Option<String>,
    pub(crate) currency: String,
    pub(crate) lines: Vec<Line>,
    pub(crate) total_minor: u64,
    /// 0 when there was no policy.
    pub(crate) policy_version: u32,
    /// The sanctions list used, if one was loaded.
    pub(crate) screening_version: Option<String>,
    pub(crate) requested_by: String,
    pub(crate) requested_at: u64,
    pub(crate) expires_at: Option<u64>,
    pub(crate) resolved_at: Option<u64>,
}

impl Receipt {
    /// Still allowed to lead to a payment.
    pub(crate) fn live(&self, now: u64) -> bool {
        match self.decision {
            Decision::Allowed | Decision::Approved => true,
            Decision::ApprovalRequired => self.expires_at.is_some_and(|t| now <= t),
            _ => false,
        }
    }
}

pub(crate) fn check_payment(mut req: GuardInput) -> Result<GuardInput, String> {
    check_request_id(&req.request_id)?;
    req.reference = req.reference.map(|r| r.trim().to_string()).filter(|r| !r.is_empty());
    let max_lines = if req.purpose == Purpose::Payroll { MAX_LINES } else { 1 };
    if req.lines.is_empty() || req.lines.len() > max_lines {
        return Err(refuse("invalid_input", "send one line, or up to 100 for payroll"));
    }
    if matches!(req.purpose, Purpose::Invoice | Purpose::Payroll) && req.reference.is_none() {
        return Err(refuse("invalid_input", "an invoice needs its number and payroll its period as reference"));
    }
    if req.reference.as_ref().is_some_and(|r| r.len() > 100) || !rules::valid_currency(&req.currency) {
        return Err(refuse("invalid_input", "check reference and currency"));
    }
    for l in &mut req.lines {
        l.counterparty = rules::normalise(&l.counterparty);
        if l.counterparty.is_empty() || l.counterparty.len() > 128 || l.amount_minor == 0 || l.amount_minor > rules::MAX_AMOUNT {
            return Err(refuse("invalid_input", "check counterparty and amount_minor of every line"));
        }
    }
    if rules::total(&req.lines) > rules::MAX_AMOUNT {
        return Err(refuse("invalid_input", "the total is too large"));
    }
    Ok(req)
}

fn spend_key(subject: &str, now: u64, currency: &str) -> String {
    format!("{subject}:{}:{currency}", now / 86_400)
}

/// What one agent got allowed or approved today.
fn agent_spend_key(subject: &str, now: u64, currency: &str, agent_hex: &str) -> String {
    format!("{subject}:{}:{currency}:agent:{agent_hex}", now / 86_400)
}

/// The agent behind a request, or None when the owner made it.
fn agent_of(c: &Caller) -> Option<String> {
    c.delegated.then(|| c.actor.clone())
}

fn load<T: DeserializeOwned>(h: &impl Host, map: &str, key: &str) -> Result<Option<T>, String> {
    let Some(b) = read(h, map, key)? else { return Ok(None) };
    serde_json::from_slice(&b).map(Some).map_err(|_| storage(h, "decode", map))
}

/// Different vendors may use the same invoice number; a payroll period is unique for the user.
fn reference_key(subject: &str, req: &GuardInput) -> Option<String> {
    let reference = req.reference.as_ref()?;
    let mut hash = Sha256::new();
    if req.purpose == Purpose::Payroll {
        hash.update(b"payroll");
    } else {
        hash.update(b"payment:");
        hash.update(&req.lines[0].counterparty);
    }
    hash.update([0]);
    hash.update(reference.to_lowercase());
    Some(format!("{subject}:{}", hex::encode(&hash.finalize()[..16])))
}

fn receipt_reply(h: &impl Host, r: &Receipt, audit_ref: Option<String>) -> Reply {
    let bytes = serde_json::to_vec(r).map_err(|_| refuse("internal", "the receipt could not be encoded"))?;
    let digest = Sha256::digest(&bytes);
    // binds this receipt to the ledger entry of this call; there is no signing interface for tenant contracts yet
    let anchored = audit_ref.is_some() && h.set_claims_digest(&digest).is_ok();
    reply(&json!({
        "receipt": r,
        "receipt_sha256": hex::encode(digest),
        "anchored": anchored,
        "audit_ref": audit_ref,
        "custom": { "tt_op": "guard", "decision": r.decision.name() },
    }))
}

fn record_decision(h: &impl Host, c: &Caller, action: &str, r: &Receipt) -> Result<String, String> {
    let mut audit = entry(h, c, action);
    audit.outcome = r.decision.name().into();
    audit.policy_version = Some(r.policy_version);
    audit.purpose = serde_json::to_value(r.purpose).ok().and_then(|v| v.as_str().map(String::from));
    record(h, c, &r.request_id, audit)
}

/// Decides on one payment or payroll batch. Sending the same request again returns the stored decision, which is also
/// how an agent learns that its request was approved.
pub fn guard_action(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req = check_payment(parse(input)?)?;
    let (receipt, audit_ref) = guard(h, &c, req)?;
    receipt_reply(h, &receipt, audit_ref)
}

/// Which lines pay a proven wallet; only read when the policy asks for it.
fn proven_lines(h: &impl Host, policy: Option<&Policy>, lines: &[Line]) -> Result<Vec<bool>, String> {
    if !policy.is_some_and(|p| p.rules.verified_wallets_only) {
        return Ok(Vec::new());
    }
    lines.iter().map(|l| crate::id::proven(h, &l.counterparty)).collect()
}

/// The decision itself, shared by guard-action and the scheduler. The audit reference is None for a repeated request.
pub(crate) fn guard(h: &impl Host, c: &Caller, req: GuardInput) -> Result<(Receipt, Option<String>), String> {
    let key = format!("{}:{}", c.subject, req.request_id);
    if let Some(r) = load::<Receipt>(h, maps::DECISIONS, &key)? {
        let same = r.purpose == req.purpose && r.reference == req.reference && r.currency == req.currency && r.lines == req.lines;
        return if same { Ok((r, None)) } else { Err(refuse("request_id_reused", "this request_id belongs to another payment")) };
    }
    let now = h.now();
    let policy = load_policy(h, &c.subject)?;
    let sanctions: Option<Sanctions> = load(h, maps::SANCTIONS, "current")?;
    let day = spend_key(&c.subject, now, &req.currency);
    let spent: u64 = load(h, maps::SPEND, &day)?.unwrap_or(0);
    let agent = agent_of(c);
    let agent_day = agent.as_ref().map(|a| agent_spend_key(&c.subject, now, &req.currency, a));
    let agent_spent: u64 = match &agent_day {
        Some(k) => load(h, maps::SPEND, k)?.unwrap_or(0),
        None => 0,
    };
    let agent_did = agent.as_ref().map(|a| format!("did:t3n:{a}"));
    let call = agent_did.as_deref().map(|did| AgentCall { did, spent: agent_spent });
    let proven = proven_lines(h, policy.as_ref(), &req.lines)?;
    let mut verdict = rules::decide_for(policy.as_ref(), sanctions.as_ref(), &req.currency, &req.lines, spent, call, &proven);
    let reference = reference_key(&c.subject, &req);
    if let (Some(k), true) = (&reference, verdict.decision != Decision::Denied) {
        if let Some(holder) = load::<String>(h, maps::REFERENCES, k)? {
            let holder: Option<Receipt> = load(h, maps::DECISIONS, &format!("{}:{holder}", c.subject))?;
            if holder.is_some_and(|r| r.live(now)) {
                verdict.decision = Decision::Denied;
                verdict.reason = "duplicate_reference";
            }
        }
    }
    let total = rules::total(&req.lines);
    if verdict.decision == Decision::Allowed {
        write(h, maps::SPEND, &day, &(spent + total))?;
        if let Some(k) = &agent_day {
            write(h, maps::SPEND, k, &(agent_spent + total))?;
        }
    }
    if let (Some(k), true) = (&reference, verdict.decision != Decision::Denied) {
        write(h, maps::REFERENCES, k, &req.request_id)?;
    }
    let receipt = Receipt {
        request_id: req.request_id,
        decision: verdict.decision,
        reason: verdict.reason.into(),
        issues: verdict.issues,
        purpose: req.purpose,
        reference: req.reference,
        currency: req.currency,
        lines: req.lines,
        total_minor: total,
        policy_version: policy.map_or(0, |p| p.version),
        screening_version: sanctions.map(|s| s.version),
        requested_by: format!("did:t3n:{}", c.actor),
        requested_at: now,
        expires_at: (verdict.decision == Decision::ApprovalRequired).then_some(now + rules::APPROVAL_SECS),
        resolved_at: None,
    };
    write(h, maps::DECISIONS, &key, &receipt)?;
    write(h, maps::DECISION_INDEX, &format!("{}:{:016x}-{}", c.subject, u64::MAX - h.seq(), receipt.request_id), &receipt.request_id)?;
    let audit_ref = record_decision(h, c, "guard_action", &receipt)?;
    Ok((receipt, Some(audit_ref)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveInput {
    request_id: String,
    approve: bool,
}

pub fn resolve_action(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: ResolveInput = parse(input)?;
    check_request_id(&req.request_id)?;
    let key = format!("{}:{}", c.subject, req.request_id);
    let mut r: Receipt = load(h, maps::DECISIONS, &key)?.ok_or_else(|| refuse("not_found", "there is no such request"))?;
    if r.decision != Decision::ApprovalRequired {
        return Err(refuse("already_resolved", "this request is not waiting for approval"));
    }
    let now = h.now();
    let (decision, reason) = if !r.live(now) {
        (Decision::Expired, "approval_expired")
    } else if !req.approve {
        (Decision::Rejected, "rejected_by_owner")
    } else {
        // policy, sanctions and the day's total may have changed while the request waited
        let policy = load_policy(h, &c.subject)?;
        let sanctions: Option<Sanctions> = load(h, maps::SANCTIONS, "current")?;
        let day = spend_key(&c.subject, now, &r.currency);
        let spent: u64 = load(h, maps::SPEND, &day)?.unwrap_or(0);
        // an agent's request still has to fit the agent's own limits when it is approved
        let agent = r.requested_by.strip_prefix("did:t3n:").filter(|a| *a != c.subject).map(str::to_string);
        let agent_day = agent.as_ref().map(|a| agent_spend_key(&c.subject, now, &r.currency, a));
        let agent_spent: u64 = match &agent_day {
            Some(k) => load(h, maps::SPEND, k)?.unwrap_or(0),
            None => 0,
        };
        let call = agent.as_ref().map(|_| AgentCall { did: &r.requested_by, spent: agent_spent });
        let proven = proven_lines(h, policy.as_ref(), &r.lines)?;
        let mut verdict = rules::decide_for(policy.as_ref(), sanctions.as_ref(), &r.currency, &r.lines, spent, call, &proven);
        // the owner approving is the approval the rules asked for
        if verdict.decision == Decision::ApprovalRequired {
            verdict.decision = Decision::Allowed;
        }
        r.policy_version = policy.map_or(0, |p| p.version);
        r.screening_version = sanctions.map(|s| s.version);
        r.issues = verdict.issues;
        if verdict.decision == Decision::Denied {
            (Decision::Denied, verdict.reason)
        } else {
            write(h, maps::SPEND, &day, &(spent + r.total_minor))?;
            if let Some(k) = &agent_day {
                write(h, maps::SPEND, k, &(agent_spent + r.total_minor))?;
            }
            (Decision::Approved, "approved_by_owner")
        }
    };
    r.decision = decision;
    r.reason = reason.into();
    r.resolved_at = Some(now);
    write(h, maps::DECISIONS, &key, &r)?;
    let audit_ref = record_decision(h, &c, "resolve_action", &r)?;
    receipt_reply(h, &r, Some(audit_ref))
}

/// The caller's own payment requests with their details, newest first: what an approver needs to see.
pub fn decisions(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let (cursor, limit) = parse::<PageInput>(input)?.checked(50)?;
    let (rows, next) = page(h, maps::DECISION_INDEX, &format!("{}:", c.subject), cursor, limit)?;
    let mut receipts = Vec::with_capacity(rows.len());
    for (_, id) in rows {
        let Some(id) = id.as_str() else { continue };
        receipts.extend(load::<Receipt>(h, maps::DECISIONS, &format!("{}:{id}", c.subject))?);
    }
    reply(&json!({ "decisions": receipts, "next_cursor": next }))
}
