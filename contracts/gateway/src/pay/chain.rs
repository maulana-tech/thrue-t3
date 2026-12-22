//! Reading a token transfer from a public chain, so a payment is marked paid only when the chain says so.
//!
//! The enclave asks the chain's RPC itself: neither the payer nor the web server can claim a payment that did not
//! happen. A transfer is read from the token's `Transfer` event, not from the transaction's sender, so transfers made
//! through a relayer (`transferWithAuthorization`) count for the account the money left.

use serde_json::{json, Value};

use crate::core::Host;

pub struct Chain {
    pub id: &'static str,
    pub rpc: &'static str,
    /// The stablecoin's contract, lowercase.
    pub token: &'static str,
    pub symbol: &'static str,
    /// The token's decimals minus the two of `amount_minor`.
    pub scale: u32,
    pub explorer: &'static str,
}

pub const CHAINS: &[Chain] = &[Chain {
    id: "base-sepolia",
    rpc: "https://sepolia.base.org",
    // Circle's USDC on Base Sepolia
    token: "0x036cbd53842c5426634e7929541ec2318f3dcf7e",
    symbol: "USDC",
    scale: 4,
    explorer: "https://sepolia.basescan.org/tx/",
}];

pub fn chain(id: &str) -> Option<&'static Chain> {
    CHAINS.iter().find(|c| c.id == id)
}

const TRANSFER: &str = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

pub fn valid_address(a: &str) -> bool {
    a.len() == 42 && a.starts_with("0x") && a[2..].bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn valid_tx(t: &str) -> bool {
    t.len() == 66 && t.starts_with("0x") && t[2..].bytes().all(|b| b.is_ascii_hexdigit())
}

/// A transfer of the chain's token, as the chain recorded it.
#[derive(Debug, PartialEq, Eq)]
pub struct Transfer {
    pub from: String,
    /// In `amount_minor`. A value with dust below that is rounded down; see `exact`.
    pub amount_minor: u64,
    pub exact: bool,
    pub block_time: u64,
}

/// `tx` and `to` must be valid. Errors are codes for the caller.
pub fn read_transfer(h: &impl Host, chain: &Chain, tx: &str, to: &str) -> Result<Transfer, &'static str> {
    let receipt = rpc(h, chain, "eth_getTransactionReceipt", json!([tx.to_ascii_lowercase()]))?;
    if receipt.is_null() {
        return Err("tx_not_found");
    }
    let (from, value) = transfer_in(&receipt, chain.token, to)?;
    let block = receipt.get("blockNumber").and_then(Value::as_str).ok_or("chain_error")?;
    let header = rpc(h, chain, "eth_getBlockByNumber", json!([block, false]))?;
    let block_time = header.get("timestamp").and_then(Value::as_str).and_then(quantity).ok_or("chain_error")?;
    let unit = 10u128.pow(chain.scale);
    let amount_minor = u64::try_from(value / unit).map_err(|_| "amount_too_large")?;
    Ok(Transfer { from, amount_minor, exact: value % unit == 0, block_time: u64::try_from(block_time).map_err(|_| "chain_error")? })
}

/// The payer and the total the transaction moved to `to` in `token`. One payer per transaction.
pub fn transfer_in(receipt: &Value, token: &str, to: &str) -> Result<(String, u128), &'static str> {
    if receipt.get("status").and_then(Value::as_str) != Some("0x1") {
        return Err("tx_failed");
    }
    let to = to.to_ascii_lowercase();
    let mut payer: Option<String> = None;
    let mut total: u128 = 0;
    for log in receipt.get("logs").and_then(Value::as_array).into_iter().flatten() {
        let address = log.get("address").and_then(Value::as_str).unwrap_or_default().to_ascii_lowercase();
        let topics: Vec<&str> = log.get("topics").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
        if address != token || topics.len() != 3 || !topics[0].eq_ignore_ascii_case(TRANSFER) {
            continue;
        }
        if topic_address(topics[2]).as_deref() != Some(&to) {
            continue;
        }
        let from = topic_address(topics[1]).ok_or("chain_error")?;
        if payer.as_ref().is_some_and(|p| *p != from) {
            return Err("several_payers");
        }
        payer = Some(from);
        let value = log.get("data").and_then(Value::as_str).and_then(quantity).ok_or("chain_error")?;
        total = total.checked_add(value).ok_or("amount_too_large")?;
    }
    payer.map(|p| (p, total)).ok_or("no_transfer_to_recipient")
}

/// A 32-byte topic that holds an address.
fn topic_address(t: &str) -> Option<String> {
    let hex = t.strip_prefix("0x")?;
    (hex.len() == 64 && hex[..24].bytes().all(|b| b == b'0')).then(|| format!("0x{}", hex[24..].to_ascii_lowercase()))
}

/// A hex quantity or 32-byte word, up to 128 bits.
fn quantity(s: &str) -> Option<u128> {
    let hex = s.strip_prefix("0x")?.trim_start_matches('0');
    if hex.is_empty() {
        return Some(0);
    }
    (hex.len() <= 32).then(|| u128::from_str_radix(hex, 16).ok()).flatten()
}

fn rpc(h: &impl Host, chain: &Chain, method: &str, params: Value) -> Result<Value, &'static str> {
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string().into_bytes();
    let (code, payload) = h.post_json(chain.rpc, "", body).map_err(|e| {
        let denied = ["egress", "allowlist", "grant"].iter().any(|w| e.contains(w));
        if denied {
            "egress_not_granted"
        } else {
            "chain_unreachable"
        }
    })?;
    if code != 200 {
        return Err("chain_error");
    }
    let mut v: Value = serde_json::from_slice(&payload).map_err(|_| "chain_error")?;
    if v.get("error").is_some() {
        return Err("chain_error");
    }
    Ok(v.get_mut("result").map(Value::take).unwrap_or(Value::Null))
}
