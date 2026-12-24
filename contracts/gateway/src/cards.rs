//! Card Pay: company cards as spend controls kept in the enclave, paid from a card account on chain.
//!
//! The company names a card account (a wallet it holds) and moves USDC into it. Each card gets a budget out of that
//! money, limits and the merchants it may pay. A spend is authorized here against the card's rules and holds its
//! amount; the card account then pays the merchant, and the enclave settles the spend only when the chain shows that
//! exact transfer from the card account. Deposits and withdrawals are read from the chain the same way, so the books
//! follow the chain and nobody's word.
//!
//! T3N gives tenant contracts no signing key, so the enclave cannot move the money itself: it authorizes, holds and
//! checks, and the card account's own wallet signs. A card may belong to an agent, which can then spend on that card
//! alone, within its limits.

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::audit::{entry, page, record, PageInput};
use crate::core::{caller, check_request_id, maps, owner, parse, read, refuse, reply, storage, write, Caller, Host, Reply};
use crate::ops_guard::rules::{normalise, Sanctions, MAX_AMOUNT};
use crate::ops_guard::schedule::date;
use crate::pay::chain::{self, read_transfer, valid_address, valid_tx};

pub const MAX_CARDS: usize = 50;
pub const MAX_MERCHANTS: usize = 50;
pub const CATEGORIES: &[&str] = &["software", "cloud", "ads", "travel", "meals", "office", "services", "other"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct Program {
    /// The wallet the cards are paid from, lowercase.
    pub treasury: String,
    /// Moved into the card account, as the chain shows it.
    pub deposited_minor: u64,
    /// Moved out of it, other than to pay a spend.
    pub withdrawn_minor: u64,
    /// The cards' budgets together.
    pub allocated_minor: u64,
    /// Authorized spends not paid yet.
    pub held_minor: u64,
    /// Spends paid.
    pub spent_minor: u64,
    pub created_at: u64,
    pub updated_at: u64,
}

impl Program {
    /// What the card account holds for this program: in, minus out.
    fn balance(&self) -> i128 {
        self.deposited_minor as i128 - self.withdrawn_minor as i128 - self.spent_minor as i128
    }
    /// What no card's budget claims yet. Below zero when more was withdrawn than was free.
    fn unallocated(&self) -> i128 {
        self.deposited_minor as i128 - self.withdrawn_minor as i128 - self.allocated_minor as i128
    }
    /// What a new spend can still be held against.
    fn spendable(&self) -> i128 {
        self.balance() - self.held_minor as i128
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Active,
    Frozen,
    Closed,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(deny_unknown_fields)]
pub struct Limits {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub per_spend_max: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daily_max: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub monthly_max: Option<u64>,
    /// Above this a spend waits for the owner.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub approve_above: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Merchant {
    /// A 0x address, lowercase.
    pub address: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Card {
    pub id: String,
    pub name: String,
    /// Who holds it, as the owner wrote it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub holder: Option<String>,
    /// The agent that may spend on it, `did:t3n:<hex>`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    pub status: Status,
    pub budget_minor: u64,
    pub held_minor: u64,
    pub spent_minor: u64,
    pub limits: Limits,
    /// Empty: any merchant.
    pub merchants: Vec<Merchant>,
    /// Empty: any category.
    pub categories: Vec<String>,
    pub created_at: u64,
    pub updated_at: u64,
}

impl Card {
    fn remaining(&self) -> u64 {
        self.budget_minor.saturating_sub(self.held_minor + self.spent_minor)
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SpendStatus {
    /// Held, waiting for the owner.
    PendingApproval,
    /// Held, waiting to be paid.
    Authorized,
    Settled,
    Declined,
    Voided,
}

impl SpendStatus {
    fn name(self) -> &'static str {
        match self {
            Self::PendingApproval => "pending_approval",
            Self::Authorized => "authorized",
            Self::Settled => "settled",
            Self::Declined => "declined",
            Self::Voided => "voided",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Settlement {
    pub tx: String,
    pub from: String,
    /// When the chain included it.
    pub at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Spend {
    pub id: String,
    pub card: String,
    pub merchant: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merchant_name: Option<String>,
    pub amount_minor: u64,
    pub category: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memo: Option<String>,
    /// A document in the owner's Documents, such as the receipt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub receipt_doc: Option<String>,
    pub status: SpendStatus,
    /// Why it was declined.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// The agent that asked, or none when the owner did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    pub requested_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settlement: Option<Settlement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screening_version: Option<String>,
    /// The day and month it counts towards.
    pub day: String,
    pub month: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Movement {
    /// `deposit` or `withdrawal`.
    pub kind: String,
    pub tx: String,
    pub from: String,
    pub to: String,
    pub amount_minor: u64,
    /// `counted`, or `outside_terms` with a reason: the money moved, so it is shown, but it does not count.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub at: u64,
    pub recorded_at: u64,
}

fn program_key(s: &str) -> String {
    format!("{s}|program")
}
fn card_key(s: &str, id: &str) -> String {
    format!("{s}|card|{id}")
}
fn use_key(s: &str, card: &str, period: &str) -> String {
    format!("{s}|use|{card}|{period}")
}
fn spend_key(s: &str, id: &str) -> String {
    format!("{s}|{id}")
}
/// Newest first.
fn newest(h: &impl Host) -> String {
    format!("{:016x}", u64::MAX - h.seq())
}

fn load<T: DeserializeOwned>(h: &impl Host, map: &str, key: &str) -> Result<Option<T>, String> {
    let Some(b) = read(h, map, key)? else { return Ok(None) };
    serde_json::from_slice(&b).map(Some).map_err(|_| storage(h, "decode", map))
}

fn load_program(h: &impl Host, s: &str) -> Result<Option<Program>, String> {
    load(h, maps::CARDS, &program_key(s))
}

fn load_card(h: &impl Host, s: &str, id: &str) -> Result<Card, String> {
    if id.is_empty() || id.len() > 40 {
        return Err(refuse("invalid_input", "unknown card"));
    }
    load(h, maps::CARDS, &card_key(s, id))?.ok_or_else(|| refuse("not_found", "no such card"))
}

fn cards(h: &impl Host, s: &str) -> Result<Vec<Card>, String> {
    let prefix = format!("{s}|card|");
    let rows = h.scan(maps::CARDS, &prefix, &format!("{prefix}~"), MAX_CARDS as u32 + 1).map_err(|_| storage(h, "scan", maps::CARDS))?;
    let mut list: Vec<Card> = rows.iter().filter_map(|(_, v)| serde_json::from_slice(v).ok()).collect();
    list.sort_by_key(|c| c.created_at);
    Ok(list)
}

fn used(h: &impl Host, s: &str, card: &str, period: &str) -> Result<u64, String> {
    Ok(load::<u64>(h, maps::CARDS, &use_key(s, card, period))?.unwrap_or(0))
}

fn add_use(h: &impl Host, s: &str, sp: &Spend, sign: i8) -> Result<(), String> {
    for period in [&sp.day, &sp.month] {
        let key = use_key(s, &sp.card, period);
        let now = used(h, s, &sp.card, period)?;
        let next = if sign > 0 { now + sp.amount_minor } else { now.saturating_sub(sp.amount_minor) };
        write(h, maps::CARDS, &key, &next)?;
    }
    Ok(())
}

fn text(name: &str, v: &str, max: usize) -> Result<(), String> {
    if v.trim().is_empty() || v.len() > max {
        return Err(refuse("invalid_input", &format!("{name} must be 1 to {max} characters")));
    }
    Ok(())
}

fn opt_text(name: &str, v: Option<String>, max: usize) -> Result<Option<String>, String> {
    let v = v.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    if let Some(t) = &v {
        text(name, t, max)?;
    }
    Ok(v)
}

fn amount(name: &str, v: Option<u64>) -> Result<(), String> {
    if v.is_some_and(|a| a == 0 || a > MAX_AMOUNT) {
        return Err(refuse("invalid_input", &format!("{name} must be above 0")));
    }
    Ok(())
}

fn valid_did(d: &str) -> bool {
    d.strip_prefix("did:t3n:").is_some_and(|h| h.len() == 40 && h.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()))
}

fn sanctions(h: &impl Host) -> Option<Sanctions> {
    read(h, maps::SANCTIONS, "current").ok().flatten().and_then(|b| serde_json::from_slice(&b).ok())
}

fn audit(h: &impl Host, c: &Caller, action: &str, outcome: &str, id: &str) -> Result<String, String> {
    let mut e = entry(h, c, action);
    e.outcome = outcome.into();
    e.purpose = Some("card".into());
    record(h, c, &id[..id.len().min(64)], e)
}

/// The agent's own view of a card it may spend on: no other card, no merchant names.
fn agent_view(c: &Card) -> Value {
    json!({
        "id": c.id, "name": c.name, "status": c.status, "remaining_minor": c.remaining(),
        "limits": c.limits, "merchants": c.merchants.iter().map(|m| &m.address).collect::<Vec<_>>(), "categories": c.categories,
    })
}

fn card_view(h: &impl Host, s: &str, c: &Card) -> Result<Value, String> {
    let today = date(h.now());
    let mut v = serde_json::to_value(c).map_err(|_| refuse("internal", "encode"))?;
    v["remaining_minor"] = json!(c.remaining());
    v["used_today_minor"] = json!(used(h, s, &c.id, &today)?);
    v["used_this_month_minor"] = json!(used(h, s, &c.id, &today[..7])?);
    Ok(v)
}

fn program_view(p: &Program) -> Value {
    let mut v = serde_json::to_value(p).unwrap_or(Value::Null);
    v["balance_minor"] = json!(p.balance());
    v["unallocated_minor"] = json!(p.unallocated());
    v["spendable_minor"] = json!(p.spendable());
    v
}

/// The program and every card. An agent sees only the cards it may spend on.
pub fn card_get(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let all = cards(h, &c.subject)?;
    if c.delegated {
        let me = format!("did:t3n:{}", c.actor);
        let mine: Vec<Value> = all.iter().filter(|k| k.agent.as_deref() == Some(&me)).map(agent_view).collect();
        return reply(&json!({ "cards": mine }));
    }
    let program = load_program(h, &c.subject)?;
    let views = all.iter().map(|k| card_view(h, &c.subject, k)).collect::<Result<Vec<_>, _>>()?;
    let chain = chain::chain("base-sepolia").ok_or_else(|| refuse("internal", "no chain"))?;
    reply(&json!({
        "program": program.as_ref().map(program_view),
        "cards": views,
        "chain": { "id": chain.id, "token": chain.token, "symbol": chain.symbol, "decimals": chain.scale + 2, "explorer": chain.explorer },
        "categories": CATEGORIES,
    }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProgramInput {
    treasury: String,
}

/// Names the card account. It can change only while it holds nothing for the program, so no spend is paid from an
/// account the books do not follow.
pub fn card_program_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: ProgramInput = parse(input)?;
    let treasury = req.treasury.trim().to_ascii_lowercase();
    if !valid_address(&treasury) {
        return Err(refuse("invalid_input", "the card account must be a 0x address"));
    }
    let mut p = load_program(h, &c.subject)?.unwrap_or(Program { created_at: h.now(), ..Default::default() });
    if !p.treasury.is_empty() && p.treasury != treasury && (p.balance() != 0 || p.held_minor != 0) {
        return Err(refuse("account_in_use", "withdraw the card account's money and settle or void its spends first"));
    }
    p.treasury = treasury;
    p.updated_at = h.now();
    write(h, maps::CARDS, &program_key(&c.subject), &p)?;
    let audit_ref = audit(h, &c, "card_program", "updated", &newest(h))?;
    reply(&json!({ "program": program_view(&p), "audit_ref": audit_ref }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CardInput {
    #[serde(default)]
    id: Option<String>,
    name: String,
    #[serde(default)]
    holder: Option<String>,
    #[serde(default)]
    agent: Option<String>,
    #[serde(default)]
    status: Option<Status>,
    budget_minor: u64,
    #[serde(default)]
    limits: Limits,
    #[serde(default)]
    merchants: Vec<Merchant>,
    #[serde(default)]
    categories: Vec<String>,
}

/// Creates a card, or changes one: its budget comes out of the unallocated money, and goes back to it when lowered or
/// when the card is closed.
pub fn card_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: CardInput = parse(input)?;
    let name = req.name.trim().to_string();
    text("name", &name, 60)?;
    let holder = opt_text("holder", req.holder, 80)?;
    let agent = req.agent.map(|a| a.trim().to_ascii_lowercase()).filter(|a| !a.is_empty());
    if agent.as_ref().is_some_and(|a| !valid_did(a)) {
        return Err(refuse("invalid_input", "agent must be did:t3n:<40 hex>"));
    }
    if req.budget_minor > MAX_AMOUNT {
        return Err(refuse("invalid_input", "the budget is too large"));
    }
    let l = &req.limits;
    for (n, v) in [("per_spend_max", l.per_spend_max), ("daily_max", l.daily_max), ("monthly_max", l.monthly_max), ("approve_above", l.approve_above)] {
        amount(n, v)?;
    }
    if req.merchants.len() > MAX_MERCHANTS {
        return Err(refuse("invalid_input", "at most 50 merchants"));
    }
    let mut merchants = Vec::new();
    for m in req.merchants {
        let address = m.address.trim().to_ascii_lowercase();
        if !valid_address(&address) {
            return Err(refuse("invalid_input", "each merchant needs a 0x address"));
        }
        if merchants.iter().any(|x: &Merchant| x.address == address) {
            continue;
        }
        merchants.push(Merchant { address, name: opt_text("merchant name", m.name, 60)? });
    }
    let mut categories: Vec<String> = req.categories.iter().map(|k| k.trim().to_ascii_lowercase()).collect();
    categories.sort();
    categories.dedup();
    if categories.iter().any(|k| !CATEGORIES.contains(&k.as_str())) {
        return Err(refuse("invalid_input", &format!("categories are {}", CATEGORIES.join(", "))));
    }

    let mut p = load_program(h, &c.subject)?.ok_or_else(|| refuse("no_card_account", "name the card account first"))?;
    let now = h.now();
    let (mut card, created) = match req.id.as_deref() {
        Some(id) => (load_card(h, &c.subject, id)?, false),
        None => {
            if cards(h, &c.subject)?.len() >= MAX_CARDS {
                return Err(refuse("too_many", "at most 50 cards"));
            }
            let mut hash = Sha256::new();
            hash.update(c.subject.as_bytes());
            hash.update(h.seq().to_be_bytes());
            let id = format!("card-{}", &hex::encode(hash.finalize())[..10]);
            let card = Card {
                id,
                name: String::new(),
                holder: None,
                agent: None,
                status: Status::Active,
                budget_minor: 0,
                held_minor: 0,
                spent_minor: 0,
                limits: Limits::default(),
                merchants: vec![],
                categories: vec![],
                created_at: now,
                updated_at: now,
            };
            (card, true)
        }
    };
    if card.status == Status::Closed {
        return Err(refuse("card_closed", "a closed card cannot change"));
    }
    let status = req.status.unwrap_or(card.status);
    if status == Status::Closed && card.held_minor > 0 {
        return Err(refuse("card_in_use", "settle or void the card's held spends before closing it"));
    }
    // a closed card gives back what it did not spend
    let budget = if status == Status::Closed { card.spent_minor } else { req.budget_minor };
    if budget < card.held_minor + card.spent_minor {
        return Err(refuse("below_used", "the budget cannot go below what the card has held and spent"));
    }
    let after = p.allocated_minor as i128 - card.budget_minor as i128 + budget as i128;
    let free = p.deposited_minor as i128 - p.withdrawn_minor as i128;
    if budget > card.budget_minor && after > free {
        return Err(refuse("over_unallocated", "the card account does not hold enough unallocated money for this budget"));
    }
    p.allocated_minor = u64::try_from(after).map_err(|_| refuse("internal", "allocation"))?;
    p.updated_at = now;
    card.name = name;
    card.holder = holder;
    card.agent = agent;
    card.status = status;
    card.budget_minor = budget;
    card.limits = req.limits;
    card.merchants = merchants;
    card.categories = categories;
    card.updated_at = now;
    write(h, maps::CARDS, &card_key(&c.subject, &card.id), &card)?;
    write(h, maps::CARDS, &program_key(&c.subject), &p)?;
    let outcome = if created {
        "created"
    } else if status == Status::Closed {
        "closed"
    } else {
        "updated"
    };
    let audit_ref = audit(h, &c, "card_set", outcome, &card.id)?;
    reply(&json!({ "card": card_view(h, &c.subject, &card)?, "program": program_view(&p), "audit_ref": audit_ref }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SpendInput {
    request_id: String,
    card: String,
    merchant: String,
    #[serde(default)]
    merchant_name: Option<String>,
    amount_minor: u64,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    memo: Option<String>,
    #[serde(default)]
    receipt_doc: Option<String>,
}

/// Why a spend on this card is declined, if it is.
fn decline_reason(c: &Card, p: &Program, sp: &Spend, sanctions: Option<&Sanctions>, today: u64, month: u64) -> Option<&'static str> {
    let l = &c.limits;
    if c.status == Status::Frozen {
        Some("card_frozen")
    } else if c.status == Status::Closed {
        Some("card_closed")
    } else if sanctions.is_some_and(|s| s.addresses.binary_search(&normalise(&sp.merchant)).is_ok()) {
        Some("sanctioned_merchant")
    } else if !c.merchants.is_empty() && !c.merchants.iter().any(|m| m.address == sp.merchant) {
        Some("merchant_not_allowed")
    } else if !c.categories.is_empty() && !c.categories.contains(&sp.category) {
        Some("category_not_allowed")
    } else if l.per_spend_max.is_some_and(|m| sp.amount_minor > m) {
        Some("over_per_spend")
    } else if l.daily_max.is_some_and(|m| today + sp.amount_minor > m) {
        Some("over_daily")
    } else if l.monthly_max.is_some_and(|m| month + sp.amount_minor > m) {
        Some("over_monthly")
    } else if sp.amount_minor > c.remaining() {
        Some("over_budget")
    } else if (sp.amount_minor as i128) > p.spendable() {
        Some("card_account_short")
    } else {
        None
    }
}

/// Asks to spend on a card. The same request again returns the stored spend.
pub fn card_spend(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: SpendInput = parse(input)?;
    check_request_id(&req.request_id)?;
    let key = spend_key(&c.subject, &req.request_id);
    if let Some(sp) = load::<Spend>(h, maps::CARD_SPENDS, &key)? {
        if sp.card != req.card || sp.amount_minor != req.amount_minor || sp.merchant != req.merchant.trim().to_ascii_lowercase() {
            return Err(refuse("request_id_reused", "this request_id was used for another spend"));
        }
        return reply(&json!({ "spend": sp, "replayed": true }));
    }
    let merchant = req.merchant.trim().to_ascii_lowercase();
    if !valid_address(&merchant) {
        return Err(refuse("invalid_input", "the merchant must be a 0x address: a card pays on chain"));
    }
    if req.amount_minor == 0 || req.amount_minor > MAX_AMOUNT {
        return Err(refuse("invalid_input", "amount_minor must be above 0"));
    }
    let category = req.category.map(|k| k.trim().to_ascii_lowercase()).unwrap_or_else(|| "other".into());
    if !CATEGORIES.contains(&category.as_str()) {
        return Err(refuse("invalid_input", &format!("category is one of {}", CATEGORIES.join(", "))));
    }
    let memo = opt_text("memo", req.memo, 200)?;
    let receipt_doc = opt_text("receipt_doc", req.receipt_doc, 64)?;
    let merchant_name = opt_text("merchant_name", req.merchant_name, 60)?;
    let mut card = load_card(h, &c.subject, &req.card)?;
    let agent = c.delegated.then(|| format!("did:t3n:{}", c.actor));
    if agent.is_some() && card.agent != agent {
        return Err(refuse("not_your_card", "an agent can spend only on the card given to it"));
    }
    let mut p = load_program(h, &c.subject)?.ok_or_else(|| refuse("no_card_account", "name the card account first"))?;
    let now = h.now();
    let day = date(now);
    let month = day[..7].to_string();
    let merchant_name = merchant_name.or_else(|| card.merchants.iter().find(|m| m.address == merchant).and_then(|m| m.name.clone()));
    let screen = sanctions(h);
    let mut sp = Spend {
        id: req.request_id.clone(),
        card: card.id.clone(),
        merchant,
        merchant_name,
        amount_minor: req.amount_minor,
        category,
        memo,
        receipt_doc,
        status: SpendStatus::Authorized,
        reason: None,
        agent,
        requested_at: now,
        resolved_at: None,
        settlement: None,
        screening_version: screen.as_ref().map(|s| s.version.clone()),
        day: day.clone(),
        month: month.clone(),
    };
    let today_used = used(h, &c.subject, &card.id, &day)?;
    let month_used = used(h, &c.subject, &card.id, &month)?;
    if let Some(reason) = decline_reason(&card, &p, &sp, screen.as_ref(), today_used, month_used) {
        sp.status = SpendStatus::Declined;
        sp.reason = Some(reason.into());
        sp.resolved_at = Some(now);
    } else {
        if card.limits.approve_above.is_some_and(|a| sp.amount_minor > a) {
            sp.status = SpendStatus::PendingApproval;
        }
        card.held_minor += sp.amount_minor;
        card.updated_at = now;
        p.held_minor += sp.amount_minor;
        add_use(h, &c.subject, &sp, 1)?;
        write(h, maps::CARDS, &card_key(&c.subject, &card.id), &card)?;
        write(h, maps::CARDS, &program_key(&c.subject), &p)?;
    }
    write(h, maps::CARD_SPENDS, &key, &sp)?;
    write(h, maps::CARD_SPEND_INDEX, &format!("{}|{}", c.subject, newest(h)), &sp.id)?;
    let audit_ref = audit(h, &c, "card_spend", sp.status.name(), &sp.id)?;
    reply(&json!({ "spend": sp, "remaining_minor": card.remaining(), "audit_ref": audit_ref }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveInput {
    spend: String,
    /// approve, decline, void or note
    action: String,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    memo: Option<String>,
    #[serde(default)]
    receipt_doc: Option<String>,
}

fn load_spend(h: &impl Host, s: &str, id: &str) -> Result<Spend, String> {
    check_request_id(id)?;
    load(h, maps::CARD_SPENDS, &spend_key(s, id))?.ok_or_else(|| refuse("not_found", "no such spend"))
}

fn release(h: &impl Host, s: &str, sp: &Spend) -> Result<(), String> {
    let mut card = load_card(h, s, &sp.card)?;
    let mut p = load_program(h, s)?.ok_or_else(|| refuse("no_card_account", "no card account"))?;
    card.held_minor = card.held_minor.saturating_sub(sp.amount_minor);
    card.updated_at = h.now();
    p.held_minor = p.held_minor.saturating_sub(sp.amount_minor);
    add_use(h, s, sp, -1)?;
    write(h, maps::CARDS, &card_key(s, &card.id), &card)?;
    write(h, maps::CARDS, &program_key(s), &p)
}

/// The owner approves or declines a spend that waits, voids one not paid yet, or writes the expense's notes.
pub fn card_resolve(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: ResolveInput = parse(input)?;
    let mut sp = load_spend(h, &c.subject, &req.spend)?;
    let now = h.now();
    match (req.action.as_str(), sp.status) {
        ("approve", SpendStatus::PendingApproval) => {
            let card = load_card(h, &c.subject, &sp.card)?;
            if card.status != Status::Active {
                return Err(refuse("card_frozen", "the card is not active"));
            }
            sp.status = SpendStatus::Authorized;
        }
        ("decline", SpendStatus::PendingApproval) => {
            release(h, &c.subject, &sp)?;
            sp.status = SpendStatus::Declined;
            sp.reason = Some("declined_by_owner".into());
        }
        ("void", SpendStatus::PendingApproval | SpendStatus::Authorized) => {
            release(h, &c.subject, &sp)?;
            sp.status = SpendStatus::Voided;
        }
        ("note", _) => {
            if let Some(k) = req.category.map(|k| k.trim().to_ascii_lowercase()) {
                if !CATEGORIES.contains(&k.as_str()) {
                    return Err(refuse("invalid_input", &format!("category is one of {}", CATEGORIES.join(", "))));
                }
                sp.category = k;
            }
            if req.memo.is_some() {
                sp.memo = opt_text("memo", req.memo, 200)?;
            }
            if req.receipt_doc.is_some() {
                sp.receipt_doc = opt_text("receipt_doc", req.receipt_doc, 64)?;
            }
            write(h, maps::CARD_SPENDS, &spend_key(&c.subject, &sp.id), &sp)?;
            return reply(&json!({ "spend": sp }));
        }
        ("approve" | "decline" | "void", _) => {
            return Err(refuse("not_open", &format!("the spend is {}", sp.status.name())));
        }
        _ => return Err(refuse("invalid_input", "action is approve, decline, void or note")),
    }
    if sp.status != SpendStatus::Authorized {
        sp.resolved_at = Some(now);
    }
    write(h, maps::CARD_SPENDS, &spend_key(&c.subject, &sp.id), &sp)?;
    let audit_ref = audit(h, &c, "card_resolve", sp.status.name(), &sp.id)?;
    reply(&json!({ "spend": sp, "audit_ref": audit_ref }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfirmInput {
    /// deposit, withdrawal or settle
    kind: String,
    tx: String,
    /// For a withdrawal: where the money went.
    #[serde(default)]
    to: Option<String>,
    /// For a settlement: the spend it pays.
    #[serde(default)]
    spend: Option<String>,
}

fn failed(code: &str) -> Reply {
    reply(&json!({ "status": "failed", "code": code }))
}

/// Records a transfer the chain shows: money into the card account, out of it, or to the merchant of a spend.
pub fn card_confirm(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: ConfirmInput = parse(input)?;
    if !valid_tx(&req.tx) {
        return Err(refuse("invalid_input", "tx must be a 0x transaction hash"));
    }
    let mut p = load_program(h, &c.subject)?.ok_or_else(|| refuse("no_card_account", "name the card account first"))?;
    let chain = chain::chain("base-sepolia").ok_or_else(|| refuse("internal", "no chain"))?;
    let tx = req.tx.to_ascii_lowercase();
    let used_key = format!("{}:{tx}", chain.id);
    if read(h, maps::CHAIN_TXS, &used_key)?.is_some() {
        return Err(refuse("tx_already_used", "this transaction was already recorded"));
    }
    let now = h.now();
    match req.kind.as_str() {
        "deposit" | "withdrawal" => {
            let deposit = req.kind == "deposit";
            let to = if deposit {
                p.treasury.clone()
            } else {
                let to = req.to.as_deref().unwrap_or_default().trim().to_ascii_lowercase();
                if !valid_address(&to) {
                    return Err(refuse("invalid_input", "a withdrawal needs the 0x address it went to"));
                }
                to
            };
            if !deposit && to == p.treasury {
                return Err(refuse("invalid_input", "a withdrawal goes to another account"));
            }
            let t = match read_transfer(h, chain, &tx, &to) {
                Ok(t) => t,
                Err(code) => return failed(code),
            };
            let flagged = sanctions(h).is_some_and(|s| s.addresses.binary_search(&normalise(&t.from)).is_ok());
            let reason = if deposit && t.from == p.treasury {
                Some("from_card_account")
            } else if !deposit && t.from != p.treasury {
                return failed("not_from_card_account");
            } else if deposit && flagged {
                Some("sanctioned_payer")
            } else if t.block_time < p.created_at {
                Some("before_card_account")
            } else if deposit && !t.exact {
                Some("not_whole_cents")
            } else {
                None
            };
            let m = Movement {
                kind: req.kind.clone(),
                tx: tx.clone(),
                from: t.from,
                to,
                amount_minor: t.amount_minor,
                status: if reason.is_some() { "outside_terms".into() } else { "counted".into() },
                reason: reason.map(String::from),
                at: t.block_time,
                recorded_at: now,
            };
            if reason.is_none() {
                if deposit {
                    p.deposited_minor += m.amount_minor;
                } else {
                    p.withdrawn_minor += m.amount_minor;
                }
                p.updated_at = now;
                write(h, maps::CARDS, &program_key(&c.subject), &p)?;
            }
            write(h, maps::CHAIN_TXS, &used_key, &json!({ "card": req.kind }))?;
            write(h, maps::CARD_LEDGER, &format!("{}|{}", c.subject, newest(h)), &m)?;
            let audit_ref = audit(h, &c, if deposit { "card_deposit" } else { "card_withdrawal" }, &m.status, &tx[2..18])?;
            reply(&json!({ "status": "ok", "movement": m, "program": program_view(&p), "audit_ref": audit_ref, "explorer": format!("{}{tx}", chain.explorer) }))
        }
        "settle" => {
            let id = req.spend.as_deref().ok_or_else(|| refuse("invalid_input", "settle needs the spend"))?;
            let mut sp = load_spend(h, &c.subject, id)?;
            if sp.status != SpendStatus::Authorized {
                return Err(refuse("not_authorized", &format!("only an authorized spend can be paid; this one is {}", sp.status.name())));
            }
            let t = match read_transfer(h, chain, &tx, &sp.merchant) {
                Ok(t) => t,
                Err(code) => return failed(code),
            };
            // nothing is stored for a transfer that does not pay this spend, so the right one can still be reported
            if t.from != p.treasury {
                return failed("not_from_card_account");
            }
            if t.block_time < sp.requested_at {
                return failed("before_spend");
            }
            if !t.exact || t.amount_minor != sp.amount_minor {
                return failed("wrong_amount");
            }
            let mut card = load_card(h, &c.subject, &sp.card)?;
            card.held_minor = card.held_minor.saturating_sub(sp.amount_minor);
            card.spent_minor += sp.amount_minor;
            card.updated_at = now;
            p.held_minor = p.held_minor.saturating_sub(sp.amount_minor);
            p.spent_minor += sp.amount_minor;
            p.updated_at = now;
            sp.status = SpendStatus::Settled;
            sp.resolved_at = Some(now);
            sp.settlement = Some(Settlement { tx: tx.clone(), from: t.from, at: t.block_time });
            write(h, maps::CHAIN_TXS, &used_key, &json!({ "card_spend": sp.id }))?;
            write(h, maps::CARD_SPENDS, &spend_key(&c.subject, &sp.id), &sp)?;
            write(h, maps::CARDS, &card_key(&c.subject, &card.id), &card)?;
            write(h, maps::CARDS, &program_key(&c.subject), &p)?;
            let audit_ref = audit(h, &c, "card_settle", "settled", &sp.id)?;
            reply(&json!({ "status": "ok", "spend": sp, "program": program_view(&p), "audit_ref": audit_ref, "explorer": format!("{}{tx}", chain.explorer) }))
        }
        _ => Err(refuse("invalid_input", "kind is deposit, withdrawal or settle")),
    }
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct ListInput {
    #[serde(default)]
    card: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default)]
    limit: Option<u32>,
}

/// Spends, newest first, and the card account's movements. An agent sees the spends of its own card.
pub fn card_spends(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ListInput = parse(input)?;
    let (cursor, limit) = PageInput { cursor: req.cursor, limit: req.limit }.checked(100)?;
    let mine: Option<Vec<String>> = if c.delegated {
        let me = format!("did:t3n:{}", c.actor);
        Some(cards(h, &c.subject)?.into_iter().filter(|k| k.agent.as_deref() == Some(&me)).map(|k| k.id).collect())
    } else {
        None
    };
    let (rows, next) = page(h, maps::CARD_SPEND_INDEX, &format!("{}|", c.subject), cursor, limit)?;
    let mut spends = Vec::new();
    for (_, id) in rows {
        let Some(id) = id.as_str() else { continue };
        let Some(sp) = load::<Spend>(h, maps::CARD_SPENDS, &spend_key(&c.subject, id))? else { continue };
        if mine.as_ref().is_some_and(|m| !m.contains(&sp.card))
            || req.card.as_ref().is_some_and(|k| *k != sp.card)
            || req.status.as_ref().is_some_and(|s| s != sp.status.name())
        {
            continue;
        }
        spends.push(sp);
    }
    let movements: Vec<Value> =
        if c.delegated { vec![] } else { page(h, maps::CARD_LEDGER, &format!("{}|", c.subject), None, 50)?.0.into_iter().map(|(_, v)| v).collect() };
    reply(&json!({ "spends": spends, "next_cursor": next, "movements": movements }))
}
