//! Paying out a cleared decision: the owner's wallet sends each line, and the enclave records a line as paid only when
//! the chain shows that transfer. A line is paid once, a transaction counts once, and only an allowed or approved
//! decision can be paid out, so a batch the policy did not clear cannot be marked paid.

use serde::{Deserialize, Serialize};
use serde_json::json;

use super::chain::{self, read_transfer, valid_address, valid_tx};
use crate::audit::{entry, record};
use crate::core::{caller, check_request_id, maps, parse, read, refuse, reply, storage, write, Host, Reply};
use crate::ops_guard::rules::Decision;
use crate::ops_guard::Receipt;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Payout {
    pub line: usize,
    pub tx: String,
    /// The account the money left.
    pub from: String,
    pub amount_minor: u64,
    pub at: u64,
    pub recorded_at: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfirmInput {
    request_id: String,
    line: usize,
    tx: String,
}

fn payout_key(subject: &str, request_id: &str, line: usize) -> String {
    format!("{subject}:{request_id}:{line:03}")
}

fn decision(h: &impl Host, subject: &str, request_id: &str) -> Result<Receipt, String> {
    check_request_id(request_id)?;
    let bytes = read(h, maps::DECISIONS, &format!("{subject}:{request_id}"))?.ok_or_else(|| refuse("not_found", "no such decision"))?;
    serde_json::from_slice(&bytes).map_err(|_| refuse("storage", "the decision could not be read"))
}

/// Records that one line of a cleared decision was paid, once the chain shows the transfer.
pub fn payout_confirm(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ConfirmInput = parse(input)?;
    if !valid_tx(&req.tx) {
        return Err(refuse("invalid_input", "tx must be a 0x transaction hash"));
    }
    let r = decision(h, &c.subject, &req.request_id)?;
    if !matches!(r.decision, Decision::Allowed | Decision::Approved) {
        return Err(refuse("not_cleared", "only an allowed or approved payment can be paid out"));
    }
    let line = r.lines.get(req.line).ok_or_else(|| refuse("invalid_input", "no such line"))?;
    // only the chain's own stablecoin, to a wallet address
    let chain = chain::chain("base-sepolia").ok_or_else(|| refuse("internal", "no chain"))?;
    if r.currency != chain.symbol || !valid_address(&line.counterparty) {
        return Err(refuse("not_on_chain", "only USDC lines paid to a 0x address can be paid out on chain"));
    }
    let key = payout_key(&c.subject, &r.request_id, req.line);
    if read(h, maps::PAYOUTS, &key)?.is_some() {
        return Err(refuse("already_paid", "this line was already paid"));
    }
    let tx = req.tx.to_ascii_lowercase();
    let used = format!("{}:{tx}", chain.id);
    if read(h, maps::CHAIN_TXS, &used)?.is_some() {
        return Err(refuse("tx_already_used", "this transaction was already recorded"));
    }
    let t = match read_transfer(h, chain, &tx, &line.counterparty) {
        Ok(t) => t,
        Err(code) => return reply(&json!({ "status": "failed", "code": code })),
    };
    let wrong = if t.block_time < r.requested_at {
        Some("before_decision")
    } else if !t.exact || t.amount_minor != line.amount_minor {
        Some("wrong_amount")
    } else {
        None
    };
    // nothing is stored for a transfer that does not pay this line, so the right one can still be reported
    if let Some(code) = wrong {
        return reply(&json!({ "status": "failed", "code": code }));
    }
    let payout = Payout { line: req.line, tx: tx.clone(), from: t.from, amount_minor: t.amount_minor, at: t.block_time, recorded_at: h.now() };
    write(h, maps::CHAIN_TXS, &used, &json!({ "payout": r.request_id }))?;
    write(h, maps::PAYOUTS, &key, &payout)?;
    let mut audit = entry(h, &c, "payout");
    audit.outcome = "paid".into();
    let audit_ref = record(h, &c, &format!("{}-{:03}", &r.request_id[..r.request_id.len().min(56)], req.line), audit)?;
    reply(&json!({ "status": "ok", "payout": payout, "audit_ref": audit_ref, "explorer": format!("{}{tx}", chain.explorer) }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ListInput {
    request_id: String,
}

/// The lines of a decision that are paid.
pub fn payouts(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: ListInput = parse(input)?;
    let r = decision(h, &c.subject, &req.request_id)?;
    let prefix = format!("{}:{}:", c.subject, r.request_id);
    let rows = h.scan(maps::PAYOUTS, &prefix, &format!("{prefix}~"), 200).map_err(|_| storage(h, "scan", maps::PAYOUTS))?;
    let paid: Vec<Payout> = rows.iter().filter_map(|(_, v)| serde_json::from_slice(v).ok()).collect();
    let paid_minor: u64 = paid.iter().map(|p| p.amount_minor).sum();
    reply(&json!({ "payouts": paid, "lines": r.lines.len(), "paid_minor": paid_minor, "total_minor": r.total_minor }))
}
