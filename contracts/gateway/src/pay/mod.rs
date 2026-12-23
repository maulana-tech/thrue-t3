//! Payment links: the owner shares a link, the payer pays from their own wallet, and the enclave reads the transfer
//! from the chain before it records the payment. Nothing is marked paid on anyone's word, and a transfer can be
//! claimed once.
//!
//! A transfer that reached the owner is always recorded, also when it breaks the link's terms (closed, expired, wrong
//! amount, sanctioned payer): the money moved, so the owner has to see it. Only `paid` counts towards the link.

pub mod chain;
pub mod payout;

pub use payout::{payout_confirm, payouts};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::audit::{entry, page, record, PageInput};
use crate::core::{caller, maps, owner, parse, read, refuse, reply, write, Caller, Host, Reply};
use crate::ops_guard::rules::{normalise, Sanctions, MAX_AMOUNT};
use chain::{read_transfer, valid_address, valid_tx};

pub const MAX_LINKS: usize = 100;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Link {
    pub code: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memo: Option<String>,
    pub chain: String,
    pub currency: String,
    /// Where the money goes, lowercase.
    pub recipient: String,
    /// A fixed amount, or a range.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amount_minor: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_minor: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_minor: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<u64>,
    pub created_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<u64>,
    pub paid_count: u32,
    pub paid_minor: u64,
    /// Set for an invoice: the amount is its total, and it is paid once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invoice: Option<Invoice>,
}

pub const MAX_ITEMS: usize = 50;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Invoice {
    pub number: String,
    /// Who sends it, as it should read on the invoice.
    pub issuer: String,
    pub bill_to: String,
    pub items: Vec<Item>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub description: String,
    pub quantity: u32,
    pub unit_minor: u64,
}

impl Invoice {
    /// Checks the fields and gives the total, or why it is refused.
    fn total(&self) -> Result<u64, String> {
        text("number", &self.number, 40)?;
        text("issuer", &self.issuer, 200)?;
        text("bill_to", &self.bill_to, 300)?;
        if let Some(n) = &self.notes {
            text("notes", n, 1000)?;
        }
        if self.items.is_empty() || self.items.len() > MAX_ITEMS {
            return Err(refuse("invalid_input", "an invoice has 1 to 50 items"));
        }
        let mut total: u64 = 0;
        for item in &self.items {
            text("item description", &item.description, 200)?;
            if !(1..=10_000).contains(&item.quantity) || item.unit_minor == 0 {
                return Err(refuse("invalid_input", "each item needs a quantity of 1 to 10000 and a price above 0"));
            }
            total = item
                .unit_minor
                .checked_mul(item.quantity.into())
                .and_then(|line| total.checked_add(line))
                .filter(|t| *t <= MAX_AMOUNT)
                .ok_or_else(|| refuse("invalid_input", "the invoice total is above the limit"))?;
        }
        Ok(total)
    }

    fn trimmed(mut self) -> Self {
        self.number = self.number.trim().into();
        self.issuer = self.issuer.trim().into();
        self.bill_to = self.bill_to.trim().into();
        self.notes = self.notes.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        for item in &mut self.items {
            item.description = item.description.trim().into();
        }
        self
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Payment {
    pub tx: String,
    pub payer: String,
    pub amount_minor: u64,
    /// `paid`, or `outside_terms` with a reason.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// When the chain included the transfer.
    pub at: u64,
    pub recorded_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screening_version: Option<String>,
}

fn link_key(subject: &str, code: &str) -> String {
    format!("{subject}|{code}")
}

fn valid_code(c: &str) -> bool {
    (4..=32).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && !c.starts_with('-')
}

fn text(field: &str, value: &str, max: usize) -> Result<(), String> {
    let ok = !value.trim().is_empty() && value.len() <= max && !value.chars().any(|c| c.is_control() && c != '\n');
    ok.then_some(()).ok_or_else(|| refuse("invalid_input", &format!("{field} must have 1 to {max} characters")))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreateInput {
    #[serde(default)]
    code: Option<String>,
    title: String,
    #[serde(default)]
    memo: Option<String>,
    #[serde(default)]
    chain: Option<String>,
    recipient: String,
    #[serde(default)]
    amount_minor: Option<u64>,
    #[serde(default)]
    min_minor: Option<u64>,
    #[serde(default)]
    max_minor: Option<u64>,
    #[serde(default)]
    expires_at: Option<u64>,
    #[serde(default)]
    invoice: Option<Invoice>,
}

pub fn link_create(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: CreateInput = parse(input)?;
    text("title", &req.title, 120)?;
    if let Some(m) = &req.memo {
        text("memo", m, 500)?;
    }
    let chain = chain::chain(req.chain.as_deref().unwrap_or("base-sepolia")).ok_or_else(|| refuse("invalid_input", "unknown chain"))?;
    if !valid_address(&req.recipient) {
        return Err(refuse("invalid_input", "recipient must be a 0x address"));
    }
    let amount_ok = |a: u64| (1..=MAX_AMOUNT).contains(&a);
    let total = req.invoice.as_ref().map(Invoice::total).transpose()?;
    if total.is_some() && (req.amount_minor.is_some() || req.min_minor.is_some() || req.max_minor.is_some()) {
        return Err(refuse("invalid_input", "an invoice's amount is the total of its items; give no amount"));
    }
    if let (Some(inv), Some(due)) = (&req.invoice, req.invoice.as_ref().and_then(|i| i.due_at)) {
        if due <= h.now() {
            return Err(refuse("invalid_input", &format!("invoice {} is due in the past", inv.number.trim())));
        }
    }
    match (total.or(req.amount_minor), req.min_minor, req.max_minor) {
        (Some(a), None, None) if amount_ok(a) => {}
        (None, min, max) if min.is_none_or(amount_ok) && max.is_none_or(amount_ok) && min.unwrap_or(1) <= max.unwrap_or(MAX_AMOUNT) => {}
        _ => return Err(refuse("invalid_input", "give a fixed amount_minor, or min_minor and max_minor with min ≤ max")),
    }
    if req.expires_at.is_some_and(|e| e <= h.now()) {
        return Err(refuse("invalid_input", "expires_at must be in the future"));
    }
    let existing = h
        .scan(maps::LINKS, &format!("{}|", c.subject), &format!("{}|~", c.subject), MAX_LINKS as u32 + 1)
        .map_err(|_| crate::core::storage(h, "scan", maps::LINKS))?;
    if existing.len() >= MAX_LINKS {
        return Err(refuse("too_many_links", "close or delete links first: 100 at most"));
    }
    let code = match req.code {
        Some(code) if valid_code(&code) => code,
        Some(_) => return Err(refuse("invalid_input", "code must be 4 to 32 lowercase letters, digits or dashes")),
        None => {
            let mut hash = Sha256::new();
            hash.update(c.subject.as_bytes());
            hash.update(h.seq().to_be_bytes());
            hash.update(h.now().to_be_bytes());
            hex::encode(&hash.finalize()[..5])
        }
    };
    if read(h, maps::LINK_CODES, &code)?.is_some() {
        return Err(refuse("code_taken", "that code is taken; choose another"));
    }
    let link = Link {
        code: code.clone(),
        title: req.title.trim().into(),
        memo: req.memo.map(|m| m.trim().to_string()),
        chain: chain.id.into(),
        currency: chain.symbol.into(),
        recipient: req.recipient.to_ascii_lowercase(),
        amount_minor: total.or(req.amount_minor),
        min_minor: req.min_minor,
        max_minor: req.max_minor,
        expires_at: req.expires_at,
        created_at: h.now(),
        closed_at: None,
        paid_count: 0,
        paid_minor: 0,
        invoice: req.invoice.map(Invoice::trimmed),
    };
    write(h, maps::LINKS, &link_key(&c.subject, &code), &link)?;
    write(h, maps::LINK_CODES, &code, &c.subject)?;
    reply(&json!({ "link": link }))
}

pub fn link_list(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let rows = h
        .scan(maps::LINKS, &format!("{}|", c.subject), &format!("{}|~", c.subject), MAX_LINKS as u32)
        .map_err(|_| crate::core::storage(h, "scan", maps::LINKS))?;
    let mut links: Vec<Link> = rows.iter().filter_map(|(_, v)| serde_json::from_slice(v).ok()).collect();
    links.sort_by_key(|l| std::cmp::Reverse(l.created_at));
    reply(&json!({ "links": links, "now": h.now() }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CodeInput {
    code: String,
}

fn own_link(h: &impl Host, c: &Caller, code: &str) -> Result<Link, String> {
    if !valid_code(code) {
        return Err(refuse("invalid_input", "unknown code"));
    }
    let bytes = read(h, maps::LINKS, &link_key(&c.subject, code))?.ok_or_else(|| refuse("not_found", "no such link"))?;
    serde_json::from_slice(&bytes).map_err(|_| refuse("storage", "the link could not be read"))
}

pub fn link_close(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: CodeInput = parse(input)?;
    let mut link = own_link(h, &c, &req.code)?;
    if link.closed_at.is_none() {
        link.closed_at = Some(h.now());
        write(h, maps::LINKS, &link_key(&c.subject, &link.code), &link)?;
    }
    reply(&json!({ "link": link }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PaymentsInput {
    code: String,
    #[serde(flatten)]
    page: PageInput,
}

pub fn link_payments(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: PaymentsInput = parse(input)?;
    let link = own_link(h, &c, &req.code)?;
    let (cursor, limit) = req.page.checked(50)?;
    let (rows, next) = page(h, maps::LINK_PAYMENTS, &format!("{}|", link_key(&c.subject, &link.code)), cursor, limit)?;
    let payments: Vec<Value> = rows.into_iter().map(|(_, v)| v).collect();
    reply(&json!({ "payments": payments, "next_cursor": next }))
}

/// The link's owner, by code. Anyone may ask: the code is what the owner shares.
fn by_code(h: &impl Host, code: &str) -> Result<(String, Link), String> {
    if !valid_code(code) {
        return Err(refuse("not_found", "no such link"));
    }
    let subject: String = read(h, maps::LINK_CODES, code)?.and_then(|b| serde_json::from_slice(&b).ok()).ok_or_else(|| refuse("not_found", "no such link"))?;
    let bytes = read(h, maps::LINKS, &link_key(&subject, code))?.ok_or_else(|| refuse("not_found", "no such link"))?;
    let link = serde_json::from_slice(&bytes).map_err(|_| refuse("storage", "the link could not be read"))?;
    Ok((subject, link))
}

fn state(h: &impl Host, link: &Link) -> &'static str {
    if link.invoice.is_some() && link.paid_count > 0 {
        "paid"
    } else if link.closed_at.is_some() {
        "closed"
    } else if link.expires_at.is_some_and(|e| e <= h.now()) {
        "expired"
    } else {
        "open"
    }
}

/// What a payer sees. Not the owner, not the totals.
fn public(h: &impl Host, link: &Link) -> Value {
    let chain = chain::chain(&link.chain);
    json!({
        "code": link.code,
        "title": link.title,
        "memo": link.memo,
        "chain": link.chain,
        "currency": link.currency,
        "token": chain.map(|c| c.token),
        "decimals": chain.map(|c| c.scale + 2),
        "explorer": chain.map(|c| c.explorer),
        "recipient": link.recipient,
        "amount_minor": link.amount_minor,
        "min_minor": link.min_minor,
        "max_minor": link.max_minor,
        "expires_at": link.expires_at,
        "state": state(h, link),
        "invoice": link.invoice,
    })
}

pub fn link_get(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let req: CodeInput = parse(input)?;
    let (_, link) = by_code(h, &req.code)?;
    reply(&json!({ "link": public(h, &link), "now": h.now() }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PayInput {
    code: String,
    tx: String,
}

/// Records a transfer to the link's recipient, once the chain shows it. Anyone may report one: the chain decides.
pub fn link_pay(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let req: PayInput = parse(input)?;
    if !valid_tx(&req.tx) {
        return Err(refuse("invalid_input", "tx must be a 0x transaction hash"));
    }
    let tx = req.tx.to_ascii_lowercase();
    let (subject, mut link) = by_code(h, &req.code)?;
    let chain = chain::chain(&link.chain).ok_or_else(|| refuse("internal", "the link names an unknown chain"))?;
    let used = format!("{}:{tx}", chain.id);
    if read(h, maps::CHAIN_TXS, &used)?.is_some() {
        return Err(refuse("tx_already_used", "this transaction was already recorded"));
    }
    let transfer = match read_transfer(h, chain, &tx, &link.recipient) {
        Ok(t) => t,
        // nothing is stored: the payer can report it again once the chain has it
        Err(code) => return reply(&json!({ "status": "failed", "code": code })),
    };
    let sanctions: Option<Sanctions> = read(h, maps::SANCTIONS, "current")?.and_then(|b| serde_json::from_slice(&b).ok());
    let flagged = sanctions.as_ref().is_some_and(|s| s.addresses.binary_search(&normalise(&transfer.from)).is_ok());
    let amount = transfer.amount_minor;
    let reason = if flagged {
        Some("sanctioned_payer")
    } else if transfer.block_time < link.created_at {
        Some("before_link")
    } else if link.invoice.is_some() && link.paid_count > 0 {
        Some("already_paid")
    } else if link.closed_at.is_some_and(|t| transfer.block_time > t) {
        Some("closed")
    } else if link.expires_at.is_some_and(|t| transfer.block_time > t) {
        Some("expired")
    } else if !transfer.exact
        || link.amount_minor.is_some_and(|a| a != amount)
        || link.min_minor.is_some_and(|m| amount < m)
        || link.max_minor.is_some_and(|m| amount > m)
    {
        Some("wrong_amount")
    } else {
        None
    };
    let payment = Payment {
        tx: tx.clone(),
        payer: transfer.from,
        amount_minor: amount,
        status: if reason.is_some() { "outside_terms" } else { "paid" }.into(),
        reason: reason.map(String::from),
        at: transfer.block_time,
        recorded_at: h.now(),
        screening_version: sanctions.map(|s| s.version),
    };
    write(h, maps::CHAIN_TXS, &used, &json!({ "link": link.code }))?;
    write(h, maps::LINK_PAYMENTS, &format!("{}|{:016x}", link_key(&subject, &link.code), u64::MAX - h.seq()), &payment)?;
    if reason.is_none() {
        link.paid_count = link.paid_count.saturating_add(1);
        link.paid_minor = link.paid_minor.saturating_add(amount);
        write(h, maps::LINKS, &link_key(&subject, &link.code), &link)?;
    }
    // the owner's trail; the reporter is whoever called
    let owner_view = Caller { subject: subject.clone(), actor: subject, delegated: false };
    let mut audit = entry(h, &owner_view, "link_payment");
    audit.outcome = payment.status.clone();
    let audit_ref = record(h, &owner_view, &format!("link-{}", &tx[2..18]), audit)?;
    reply(&json!({ "status": "ok", "payment": payment, "audit_ref": audit_ref, "explorer": format!("{}{tx}", chain.explorer) }))
}
