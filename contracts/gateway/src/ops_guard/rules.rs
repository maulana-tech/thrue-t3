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

/// A tighter cap for one counterparty, in one currency.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct CounterpartyLimit {
    pub counterparty: String,
    pub currency: String,
    /// Above this, a payment to this counterparty is denied.
    pub max_per_payment: u64,
}

/// What one agent may ask for, in one currency. An agent without a row only has the general limits.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AgentLimit {
    /// `did:t3n:` and 40 hex characters.
    pub agent: String,
    pub currency: String,
    /// Above this, the agent's request is denied.
    pub max_per_payment: u64,
    /// Most this agent may get allowed or approved in one UTC day.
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
    #[serde(default)]
    pub counterparty_limits: Vec<CounterpartyLimit>,
    #[serde(default)]
    pub agent_limits: Vec<AgentLimit>,
    /// Every request an agent makes waits for the owner, however small.
    #[serde(default)]
    pub agents_need_approval: bool,
    /// Pay only wallets whose holder proved control of them in Thrue-Term (identity). Names cannot be proven.
    #[serde(default)]
    pub verified_wallets_only: bool,
}

fn valid_did(d: &str) -> bool {
    d.strip_prefix("did:t3n:").is_some_and(|h| h.len() == 40 && h.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()))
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
        if self.counterparty_limits.len() > 200 || self.agent_limits.len() > 50 {
            return Err("at most 200 counterparty limits and 50 agent limits");
        }
        for l in &mut self.counterparty_limits {
            l.counterparty = normalise(&l.counterparty);
            if l.counterparty.is_empty() || l.counterparty.len() > 128 || !valid_currency(&l.currency) || l.max_per_payment > MAX_AMOUNT {
                return Err("a counterparty limit needs a counterparty, a currency and an amount below 2^53");
            }
        }
        for l in &mut self.agent_limits {
            l.agent = l.agent.trim().to_lowercase();
            if !valid_did(&l.agent) || !valid_currency(&l.currency) || l.max_per_payment > MAX_AMOUNT || l.daily_max > MAX_AMOUNT {
                return Err("an agent limit needs a did:t3n agent, a currency and amounts below 2^53");
            }
        }
        let mut keys: Vec<_> = self.counterparty_limits.iter().map(|l| (&l.counterparty, &l.currency)).collect();
        keys.sort();
        let mut agents: Vec<_> = self.agent_limits.iter().map(|l| (&l.agent, &l.currency)).collect();
        agents.sort();
        if keys.windows(2).any(|w| w[0] == w[1]) || agents.windows(2).any(|w| w[0] == w[1]) {
            return Err("one limit per counterparty or agent and currency");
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

/// An agent making the request, and what it already got today in this currency.
#[derive(Clone, Copy)]
pub struct AgentCall<'a> {
    pub did: &'a str,
    pub spent: u64,
}

/// Decides on a payment, or on a whole payroll batch: one bad line denies the batch, so nobody is paid from a batch
/// that was not cleared. `spent` is what the day already holds. Anything the policy does not cover is denied.
/// Counterparties in `lines` must be normalised.
pub fn decide(policy: Option<&Policy>, sanctions: Option<&Sanctions>, currency: &str, lines: &[Line], spent: u64) -> Verdict {
    decide_for(policy, sanctions, currency, lines, spent, None, &[])
}

/// [`decide`], with the agent's own limits when an agent asks. `proven[i]` says whether line i's counterparty is a
/// wallet someone proved control of; it is read only when the policy asks for verified wallets.
pub fn decide_for(
    policy: Option<&Policy>,
    sanctions: Option<&Sanctions>,
    currency: &str,
    lines: &[Line],
    spent: u64,
    agent: Option<AgentCall>,
    proven: &[bool],
) -> Verdict {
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
        } else if policy.rules.verified_wallets_only && !proven.get(i).copied().unwrap_or(false) {
            "unverified_counterparty"
        } else if l.amount_minor > limit.deny_above {
            "above_limit"
        } else if policy
            .rules
            .counterparty_limits
            .iter()
            .any(|c| c.counterparty == l.counterparty && c.currency == currency && l.amount_minor > c.max_per_payment)
        {
            "above_counterparty_limit"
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
    let agent_limit = agent.and_then(|a| policy.rules.agent_limits.iter().find(|l| l.agent == a.did && l.currency == currency).map(|l| (l, a.spent)));
    if spent.saturating_add(total) > limit.daily_max {
        verdict(Decision::Denied, "daily_limit")
    } else if agent_limit.is_some_and(|(l, _)| total > l.max_per_payment) {
        verdict(Decision::Denied, "above_agent_limit")
    } else if agent_limit.is_some_and(|(l, got)| got.saturating_add(total) > l.daily_max) {
        verdict(Decision::Denied, "agent_daily_limit")
    } else if total > limit.approve_above {
        verdict(Decision::ApprovalRequired, "above_approval_threshold")
    } else if agent.is_some() && policy.rules.agents_need_approval {
        verdict(Decision::ApprovalRequired, "agent_needs_approval")
    } else {
        verdict(Decision::Allowed, "within_policy")
    }
}
