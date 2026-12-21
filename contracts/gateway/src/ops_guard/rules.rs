//! Finance guard: a pure decision on one proposed payment. It never moves funds.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// JavaScript clients lose precision above this.
pub const MAX_AMOUNT: u64 = 9_007_199_254_740_991;
pub const APPROVAL_SECS: u64 = 24 * 60 * 60;

/// Amounts are in minor units (cents), per currency.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Limit {
    /// Above this, the owner must approve.
    pub approve_above: u64,
    /// Above this, always denied.
    pub deny_above: u64,
    /// Most that may be allowed or approved in one UTC day; stops a large payment split into small ones.
    pub daily_max: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Rules {
    /// Stops every payment at once.
    #[serde(default)]
    pub paused: bool,
    pub allowlist: Vec<String>,
    pub limits: BTreeMap<String, Limit>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Policy {
    pub version: u32,
    pub updated_at: u64,
    pub rules: Rules,
}

/// Case and spacing do not make a different counterparty.
pub fn normalise(counterparty: &str) -> String {
    counterparty.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_lowercase()
}

pub fn valid_currency(c: &str) -> bool {
    (2..=10).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

impl Rules {
    pub fn checked(mut self) -> Result<Self, &'static str> {
        if self.allowlist.len() > 200 || self.limits.len() > 20 {
            return Err("at most 200 counterparties and 20 currencies");
        }
        self.allowlist = self.allowlist.iter().map(|c| normalise(c)).collect();
        self.allowlist.sort();
        self.allowlist.dedup();
        if self.allowlist.iter().any(|c| c.is_empty() || c.len() > 128) {
            return Err("a counterparty must have 1 to 128 characters");
        }
        for (currency, l) in &self.limits {
            if !valid_currency(currency) {
                return Err("a currency is 2 to 10 capital letters or digits");
            }
            if l.approve_above > l.deny_above || l.deny_above > MAX_AMOUNT || l.daily_max > MAX_AMOUNT {
                return Err("limits must satisfy approve_above <= deny_above and stay below 2^53");
            }
        }
        Ok(self)
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    Allowed,
    Denied,
    ApprovalRequired,
    Approved,
    Rejected,
    Expired,
}

impl Decision {
    pub fn name(self) -> &'static str {
        match self {
            Decision::Allowed => "allowed",
            Decision::Denied => "denied",
            Decision::ApprovalRequired => "approval_required",
            Decision::Approved => "approved",
            Decision::Rejected => "rejected",
            Decision::Expired => "expired",
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    Vendor,
    Invoice,
    Payroll,
    Agent,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Line {
    pub counterparty: String,
    pub amount_minor: u64,
}

/// Sanctioned counterparties, published by the gateway's operator. `addresses` is normalised and sorted.
#[derive(Debug, Serialize, Deserialize)]
pub struct Sanctions {
    pub version: String,
    pub addresses: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Issue {
    /// Index into the request's lines.
    pub line: usize,
    pub reason: String,
}

pub struct Verdict {
    pub decision: Decision,
    pub reason: &'static str,
    pub issues: Vec<Issue>,
}

pub fn total(lines: &[Line]) -> u64 {
    lines.iter().fold(0, |sum, l| sum.saturating_add(l.amount_minor))
}

/// Decides on a payment, or on a whole payroll batch: one bad line denies the batch, so nobody is paid from a batch
/// that was not cleared. `spent` is what the day already holds. Anything the policy does not cover is denied.
/// Counterparties in `lines` must be normalised.
pub fn decide(policy: Option<&Policy>, sanctions: Option<&Sanctions>, currency: &str, lines: &[Line], spent: u64) -> Verdict {
    let verdict = |decision, reason| Verdict { decision, reason, issues: Vec::new() };
    let Some(policy) = policy else { return verdict(Decision::Denied, "no_policy") };
    if policy.rules.paused {
        return verdict(Decision::Denied, "paused");
    }
    let Some(sanctions) = sanctions else { return verdict(Decision::Denied, "screening_unavailable") };
    let Some(limit) = policy.rules.limits.get(currency) else { return verdict(Decision::Denied, "currency_not_allowed") };
    let mut first = None;
    let mut issues = Vec::new();
    for (i, l) in lines.iter().enumerate() {
        let reason = if sanctions.addresses.binary_search(&l.counterparty).is_ok() {
            "sanctioned"
        } else if policy.rules.allowlist.binary_search(&l.counterparty).is_err() {
            "counterparty_not_allowed"
        } else if l.amount_minor > limit.deny_above {
            "above_limit"
        } else {
            continue;
        };
        first = first.or(Some(reason));
        issues.push(Issue { line: i, reason: reason.into() });
    }
    if let Some(reason) = first {
        return Verdict { decision: Decision::Denied, reason, issues };
    }
    let total = total(lines);
    if spent.saturating_add(total) > limit.daily_max {
        verdict(Decision::Denied, "daily_limit")
    } else if total > limit.approve_above {
        verdict(Decision::ApprovalRequired, "above_approval_threshold")
    } else {
        verdict(Decision::Allowed, "within_policy")
    }
}
