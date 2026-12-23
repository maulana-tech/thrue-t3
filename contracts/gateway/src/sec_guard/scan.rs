//! Code pre-check: leaked secrets, personal data and risky finance patterns, by line. Text rules only (no parser), so a clean result
//! means "none of these patterns", not "safe".

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::detect::{self, Kind, Options, Span};

pub const MAX_FINDINGS: usize = 200;
const EXCERPT_CHARS: usize = 160;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Secrets,
    Pii,
    Finance,
    All,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Finding {
    /// The file, when the caller named one.
    #[serde(skip_serializing_if = "str::is_empty")]
    pub path: String,
    pub line: usize,
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub severity: &'static str,
    pub message: &'static str,
    /// The source line: detected values become their type, and all other string and comment text becomes `…`, because
    /// names and addresses there cannot be recognised.
    #[serde(rename = "redactedExcerpt")]
    pub excerpt: String,
    /// Stable id for "not a problem" lists: a hash of the path, the type and the redacted line, so it holds no value
    /// and survives edits elsewhere in the file.
    pub fingerprint: String,
}

pub struct Report {
    pub findings: Vec<Finding>,
    pub truncated: bool,
}

/// `terms` are names and other values the caller wants reported and hidden.
pub fn scan(code: &str, mode: Mode, terms: &[String]) -> Report {
    scan_file("", code, mode, terms)
}

/// The fingerprint of a finding; see [`Finding::fingerprint`].
pub fn fingerprint(path: &str, kind: &str, excerpt: &str) -> String {
    let mut h = Sha256::new();
    for part in [path, kind, excerpt.trim()] {
        h.update(part.as_bytes());
        h.update([0]);
    }
    hex::encode(&h.finalize()[..8])
}

/// [`scan`] for one file of several; `path` is copied into each finding and its fingerprint.
pub fn scan_file(path: &str, code: &str, mode: Mode, terms: &[String]) -> Report {
    let spans = detect::detect(code, &Options { wallets: true, terms, code: true, ..Options::default() });
    let lines = Lines::new(code);
    let mut found: Vec<(usize, Rule)> = Vec::new();
    for s in &spans {
        let wanted = match mode {
            Mode::Secrets => s.kind.is_secret(),
            Mode::Pii => !s.kind.is_secret(),
            Mode::Finance => false,
            Mode::All => true,
        };
        if let (true, Some((severity, message))) = (wanted, describe(s.kind, &code[s.start..s.end], line_text(code, &lines, s.start))) {
            found.push((lines.of(s.start), (s.kind.label(), severity, message)));
        }
    }
    if matches!(mode, Mode::Finance | Mode::All) {
        found.extend(finance(&strip_comments(code)).into_iter().map(|(at, rule)| (lines.of(at), rule)));
    }
    found.sort();
    found.dedup_by(|a, b| a.0 == b.0 && a.1 .0 == b.1 .0);
    let truncated = found.len() > MAX_FINDINGS;
    found.truncate(MAX_FINDINGS);
    let hidden = free_text(code);
    let findings = found
        .into_iter()
        .map(|(line, (kind, severity, message))| {
            let excerpt = excerpt(code, lines.range(line), &spans, &hidden);
            Finding { path: path.to_string(), line: line + 1, kind, severity, message, fingerprint: fingerprint(path, kind, &excerpt), excerpt }
        })
        .collect();
    Report { findings, truncated }
}

/// Severity and message, or nothing for a value that is hidden but normal in code.
fn describe(kind: Kind, value: &str, line: &str) -> Option<(&'static str, &'static str)> {
    Some(match kind {
        Kind::PrivateKey if is_hex32(value) => return hex32(value, line),
        Kind::PrivateKey => ("critical", "Private key"),
        Kind::SeedPhrase => ("critical", "Wallet seed phrase"),
        Kind::ApiKey => ("critical", "API key"),
        Kind::Password => ("high", "Password written in the source"),
        Kind::Jwt | Kind::Token => ("high", "Access token"),
        Kind::Secret if !secret_like(value) => return None,
        Kind::Secret => ("high", "Value assigned to a secret-looking name"),
        Kind::HighEntropy => ("high", "Random-looking string: a key or token without a known prefix"),
        Kind::Iban => ("high", "Personal data: bank account (IBAN)"),
        Kind::Card => ("high", "Personal data: payment card number"),
        // 1000000000000000 is a constant, not a person
        Kind::IdNumber if value.ends_with("000000") => return None,
        Kind::IdNumber => ("high", "Personal data: national id number"),
        Kind::Account => ("high", "Personal data: bank account number"),
        // documentation addresses (RFC 2606)
        Kind::Email if [".example", "@example.", "@test.", ".test", ".invalid", ".localhost"].iter().any(|d| value.to_ascii_lowercase().contains(d)) => {
            return None
        }
        Kind::Email => ("medium", "Personal data: e-mail address"),
        Kind::Phone => ("medium", "Personal data: phone number"),
        Kind::Custom => ("medium", "A value you asked to keep out"),
        Kind::Wallet | Kind::Amount => return None,
    })
}

/// A value after a secret-looking name that could be a secret. Comments and docs are full of names followed by a
/// placeholder (`…`), a command (`secret put AGENT_API_KEY`), a reference (`payment.token`) or a contract address.
fn secret_like(value: &str) -> bool {
    let v = value.trim_matches(|c: char| !c.is_ascii_alphanumeric());
    let alnum = v.chars().filter(char::is_ascii_alphanumeric).count();
    let address = v.len() == 42 && v.starts_with("0x") && v[2..].bytes().all(|b| b.is_ascii_hexdigit());
    let has_digit = v.bytes().any(|b| b.is_ascii_digit());
    alnum >= 4 && !v.contains(char::is_whitespace) && !address && (has_digit || v.len() >= 20)
}

fn line_text<'a>(code: &'a str, lines: &Lines, at: usize) -> &'a str {
    let (from, to) = lines.range(lines.of(at));
    &code[from..to]
}

fn hex_digits(value: &str) -> &str {
    value.strip_prefix("0x").or_else(|| value.strip_prefix("0X")).unwrap_or(value)
}

fn is_hex32(value: &str) -> bool {
    hex_digits(value).len() == 64
}

/// Keys everyone has: the web3.js documentation key and the first two Hardhat and Anvil accounts.
const PUBLIC_TEST_KEYS: [&str; 3] = [
    "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318",
    "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
];

/// Event topics and storage slots that every EVM project uses: hashes of public names, computed here rather than copied.
fn public_constants() -> Vec<String> {
    use sha3::{Digest as _, Keccak256};
    let keccak = |s: &str| -> [u8; 32] { Keccak256::digest(s.as_bytes()).into() };
    let mut out: Vec<[u8; 32]> = [
        "Transfer(address,address,uint256)",
        "Approval(address,address,uint256)",
        "ApprovalForAll(address,address,bool)",
        "TransferSingle(address,address,address,uint256,uint256)",
        "TransferBatch(address,address,address,uint256[],uint256[])",
        "OwnershipTransferred(address,address)",
        "Upgraded(address)",
        "",
    ]
    .iter()
    .map(|s| keccak(s))
    .collect();
    // EIP-1967 slots are the hash minus one
    for name in ["eip1967.proxy.implementation", "eip1967.proxy.admin", "eip1967.proxy.beacon"] {
        let mut h = keccak(name);
        for b in h.iter_mut().rev() {
            let (v, borrow) = b.overflowing_sub(1);
            *b = v;
            if !borrow {
                break;
            }
        }
        out.push(h);
    }
    out.iter().map(hex::encode).collect()
}

/// The words of a line: `TRANSFER_TOPIC`, `txHash` and `private-key` give transfer, topic, tx, hash, private, key.
fn words(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut word = String::new();
    let mut prev_lower = false;
    for c in line.chars() {
        if c.is_ascii_alphanumeric() {
            if c.is_ascii_uppercase() && prev_lower && !word.is_empty() {
                out.push(std::mem::take(&mut word));
            }
            prev_lower = c.is_ascii_lowercase();
            word.push(c.to_ascii_lowercase());
        } else {
            prev_lower = false;
            if !word.is_empty() {
                out.push(std::mem::take(&mut word));
            }
        }
    }
    if !word.is_empty() {
        out.push(word);
    }
    out
}

const KEY_WORDS: [&str; 12] = ["key", "private", "priv", "privkey", "privatekey", "pk", "secret", "mnemonic", "seed", "signer", "signing", "wallet"];
const HASH_WORDS: [&str; 16] =
    ["hash", "topic", "topics", "slot", "role", "selector", "digest", "root", "merkle", "txid", "tx", "txhash", "commitment", "event", "keccak", "sha256"];

/// A 32-byte hex value in code is either a key or one of the many hashes that look the same; the line's own words say which.
fn hex32(value: &str, line: &str) -> Option<(&'static str, &'static str)> {
    let hex = hex_digits(value).to_ascii_lowercase();
    let mut distinct: Vec<u8> = hex.bytes().collect();
    distinct.sort_unstable();
    distinct.dedup();
    // bytes32(0) and type(uint256).max
    if distinct.len() <= 2 || public_constants().contains(&hex) {
        return None;
    }
    if PUBLIC_TEST_KEYS.contains(&hex.as_str()) {
        return Some(("medium", "A well-known public test key: anyone holds it, so never send funds to its address"));
    }
    let named: Vec<String> = words(&line.replace(value, " "));
    if named.iter().any(|w| KEY_WORDS.contains(&w.as_str())) {
        return Some(("critical", "Private key"));
    }
    if named.iter().any(|w| HASH_WORDS.contains(&w.as_str())) {
        return Some(("medium", "32-byte hex value named as a hash: check that it is not a key"));
    }
    Some(("high", "32-byte hex value: a private key or a hash. Name it so a reader can tell"))
}

struct Lines {
    starts: Vec<usize>,
    len: usize,
}

impl Lines {
    fn new(text: &str) -> Self {
        let starts = std::iter::once(0).chain(text.match_indices('\n').map(|(i, _)| i + 1)).collect();
        Lines { starts, len: text.len() }
    }
    fn of(&self, at: usize) -> usize {
        self.starts.partition_point(|s| *s <= at) - 1
    }
    fn range(&self, line: usize) -> (usize, usize) {
        (self.starts[line], self.starts.get(line + 1).map_or(self.len, |n| n - 1))
    }
}

fn excerpt(text: &str, (from, to): (usize, usize), spans: &[Span], hidden: &[(usize, usize)]) -> String {
    let mut out = String::new();
    let mut at = from;
    let mut span = spans.partition_point(|s| s.end <= from);
    let mut hide = hidden.partition_point(|h| h.1 <= from);
    while at < to {
        while spans.get(span).is_some_and(|s| s.end <= at) {
            span += 1;
        }
        while hidden.get(hide).is_some_and(|h| h.1 <= at) {
            hide += 1;
        }
        let next_span = spans.get(span).map_or(to, |s| s.start);
        let (hide_from, hide_to) = hidden.get(hide).copied().unwrap_or((to, to));
        if next_span <= at {
            out.push('[');
            out.push_str(spans[span].kind.label());
            out.push(']');
            at = spans[span].end;
        } else if hide_from <= at {
            out.push('…');
            at = hide_to.min(next_span);
        } else {
            let end = next_span.min(hide_from).min(to);
            out.push_str(&text[at..end]);
            at = end;
        }
    }
    let out = out.trim();
    if out.chars().count() > EXCERPT_CHARS {
        out.chars().take(EXCERPT_CHARS).chain(['…']).collect()
    } else {
        out.to_string()
    }
}

/// The insides of string literals and comments, in order. When a quote is not closed, too much is hidden, not too little.
fn free_text(code: &str) -> Vec<(usize, usize)> {
    let b = code.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let rest = &code.as_bytes()[i..];
        let line_end = |from: usize| code[from..].find('\n').map_or(b.len(), |n| from + n);
        let (start, end) = if rest.starts_with(b"//") && (i == 0 || b[i - 1] != b':') {
            (i + 2, line_end(i + 2))
        } else if rest.starts_with(b"/*") {
            (i + 2, code[i + 2..].find("*/").map_or(b.len(), |n| i + 2 + n))
        } else if b[i] == b'#' && (i == 0 || b[i - 1].is_ascii_whitespace()) {
            (i + 1, line_end(i + 1))
        } else if rest.starts_with(b"\"\"\"") || rest.starts_with(b"'''") {
            (i + 3, code[i + 3..].find(&code[i..i + 3]).map_or(b.len(), |n| i + 3 + n))
        } else if matches!(b[i], b'"' | b'\'' | b'`') {
            let mut e = i + 1;
            // only a template string may span lines
            while e < b.len() && b[e] != b[i] && (b[e] != b'\n' || b[i] == b'`') {
                e += if b[e] == b'\\' && b.get(e + 1).is_some_and(|c| *c != b'\n' && c.is_ascii()) { 2 } else { 1 };
            }
            (i + 1, e.min(b.len()))
        } else {
            i += 1;
            continue;
        };
        if start < end {
            out.push((start, end));
        }
        // step over the closing mark; a newline or the end of a line comment is stepped over as well
        i = end
            + if rest.starts_with(b"/*") {
                2
            } else if start - i == 3 {
                3
            } else {
                1
            };
    }
    out
}

/// Comments become spaces: same length, same lines. A `//` right after `:` is a URL, not a comment.
fn strip_comments(code: &str) -> String {
    let b = code.as_bytes();
    let mut out = b.to_vec();
    let mut i = 0;
    while i + 1 < b.len() {
        let end = if b[i] == b'/' && b[i + 1] == b'/' && (i == 0 || b[i - 1] != b':') {
            code[i..].find('\n').map_or(b.len(), |n| i + n)
        } else if b[i] == b'/' && b[i + 1] == b'*' {
            code[i + 2..].find("*/").map_or(b.len(), |n| i + 2 + n + 2)
        } else {
            i += 1;
            continue;
        };
        for c in &mut out[i..end] {
            if *c != b'\n' {
                *c = b' ';
            }
        }
        i = end;
    }
    // only whole comments were blanked, and they start and end at ASCII characters
    String::from_utf8(out).unwrap_or_default()
}

type Rule = (&'static str, &'static str, &'static str);

const HARDCODED_RECIPIENT: Rule = ("HARDCODED_RECIPIENT", "high", "Funds are sent to an address written in the code");
const UNBOUNDED_APPROVAL: Rule = ("UNBOUNDED_APPROVAL", "high", "Unlimited token approval; approve the exact amount instead");
const TX_ORIGIN_AUTH: Rule = ("TX_ORIGIN_AUTH", "high", "tx.origin can be abused for phishing; check msg.sender");
const MISSING_ACCESS_CONTROL: Rule = ("MISSING_ACCESS_CONTROL", "high", "Privileged function with no visible caller check");
const ARBITRARY_TRANSFER: Rule = ("ARBITRARY_TRANSFER", "medium", "transferFrom with a caller-supplied source; anyone's allowance could be spent");
const UNCHECKED_CALL: Rule = ("UNCHECKED_CALL", "medium", "The result of a low-level call or send is not checked");
const STATE_AFTER_CALL: Rule = ("STATE_AFTER_CALL", "medium", "State changes after an external call that sends value (reentrancy risk)");

const SENDS: &[&str] =
    &["transfer(", "transferfrom(", "safetransfer(", "safetransferfrom(", "sendtransaction(", "send(", ".call{", "payable(", "sendtoken(", "withdrawto("];

fn finance(code: &str) -> Vec<(usize, Rule)> {
    let low = code.to_ascii_lowercase();
    let mut out = Vec::new();
    for (at, _) in low.match_indices("0x") {
        let hex = low[at + 2..].bytes().take_while(u8::is_ascii_hexdigit).count();
        let zero = low[at + 2..].bytes().take(40).all(|c| c == b'0');
        if hex == 40 && !zero && SENDS.iter().any(|s| low[statement_start(&low, at)..at].contains(s) || recipient_field(&low, at)) {
            out.push((at, HARDCODED_RECIPIENT));
        }
    }
    for name in ["approve(", "increaseallowance(", "safeapprove(", "forceapprove("] {
        for (at, _) in low.match_indices(name) {
            let args = &low[at..call_end(&low, at + name.len() - 1)];
            let max = [
                "type(uint256).max",
                "type(uint).max",
                "maxuint256",
                "max_uint",
                "uint256max",
                "2**256",
                "2 ** 256",
                "uint256(-1)",
                "uint(-1)",
                "constants.maxuint",
            ];
            if max.iter().any(|m| args.contains(m)) || args.contains(&"f".repeat(64)) {
                out.push((at, UNBOUNDED_APPROVAL));
            }
        }
    }
    for (at, _) in low.match_indices("tx.origin") {
        let line_end = low[at..].find('\n').map_or(low.len(), |n| at + n);
        let around = &low[statement_start(&low, at)..line_end];
        if around.contains("==") || around.contains("!=") {
            out.push((at, TX_ORIGIN_AUTH));
        }
    }
    for (at, _) in low.match_indices("function ") {
        solidity_function(&low, at, &mut out);
    }
    out
}

/// `to: "0x…"`, `recipient = 0x…`
fn recipient_field(low: &str, at: usize) -> bool {
    let before = low[..at].trim_end_matches(['"', '\'', '`', ' ']);
    let Some(before) = before.strip_suffix([':', '=']) else { return false };
    let before = before.trim_end_matches(['"', '\'', ' ']);
    ["recipient", "payto", "pay_to", "toaddress", "to_address", "beneficiary", "treasury"].iter().any(|w| before.ends_with(w))
        || (before.ends_with("to") && !before[..before.len() - 2].ends_with(|c: char| c.is_ascii_alphanumeric() || c == '_'))
}

fn statement_start(text: &str, at: usize) -> usize {
    text[..at].rfind([';', '}', '\n']).map_or(0, |i| i + 1)
}

/// The end of the bracket opened at `open`.
fn call_end(text: &str, open: usize) -> usize {
    let mut depth = 0usize;
    for (i, c) in text.bytes().enumerate().skip(open) {
        match c {
            b'(' | b'{' => depth += 1,
            b')' | b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return i;
                }
            }
            _ => {}
        }
    }
    text.len()
}

const PRIVILEGED: &[&str] = &[
    "withdraw",
    "mint",
    "burnfrom",
    "pause",
    "unpause",
    "setowner",
    "transferownership",
    "upgradeto",
    "setfee",
    "settreasury",
    "sweep",
    "rescue",
    "drain",
    "setadmin",
    "grantrole",
    "setprice",
    "setoracle",
    "emergency",
];

fn solidity_function(low: &str, at: usize, out: &mut Vec<(usize, Rule)>) {
    let Some(open) = low[at..].find('{').map(|n| at + n) else { return };
    let head = &low[at..open];
    if head.contains(';') || !(head.contains("public") || head.contains("external")) || head.contains(" view") || head.contains(" pure") {
        return;
    }
    // functions do not nest, so an unclosed one ends at the next; this keeps the scan linear
    let next = low[open..].find("function ").map_or(low.len(), |n| open + n);
    let body = &low[open..call_end(&low[..next], open)];
    let name = head["function ".len()..].split('(').next().unwrap_or("").trim();
    let guarded = ["only", "auth", "requiresrole", "whennotinitialized", "initializer"].iter().any(|w| head[head.find(')').unwrap_or(0)..].contains(w))
        || body.contains("_check")
        || body.contains("hasrole")
        // a check on the caller, or the caller's own balance
        || body.contains("msg.sender ==")
        || body.contains("== msg.sender")
        || body.contains("msg.sender !=")
        || body.contains("!= msg.sender")
        || body.contains("[msg.sender]")
        || body.contains("_msgsender()");
    if !guarded && PRIVILEGED.iter().any(|p| name.starts_with(p)) {
        out.push((at, MISSING_ACCESS_CONTROL));
    }
    for (p, _) in body.match_indices("transferfrom(") {
        let first = body[p + "transferfrom(".len()..].split(',').next().unwrap_or("").trim();
        let params = &head[head.find('(').unwrap_or(0)..head.find(')').unwrap_or(head.len())];
        if !guarded && !first.is_empty() && params.contains(&format!("address {first}")) {
            out.push((open + p, ARBITRARY_TRANSFER));
        }
    }
    for call in [".call{", ".call(", ".send("] {
        for (p, _) in body.match_indices(call) {
            let statement = &body[statement_start(body, p).max(1)..p];
            if !["=", "require", "if", "return", "assert"].iter().any(|w| statement.contains(w)) {
                out.push((open + p, UNCHECKED_CALL));
            }
        }
    }
    if let Some(p) = body.find(".call{value") {
        let after = body[p..].find(';').map_or("", |n| &body[p + n + 1..]);
        if after.contains("] -=") || after.contains("] = 0") || after.contains("] =0") || after.contains("delete ") {
            out.push((open + p, STATE_AFTER_CALL));
        }
    }
}
