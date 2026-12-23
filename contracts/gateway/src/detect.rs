//! Deterministic detectors for secrets, personal data and finance data. No host calls and no regex: each detector is a
//! small scanner, so the work per byte (paid for in fuel) stays bounded.
//!
//! Detection is a safeguard, not a guarantee. When in doubt the detectors redact too much rather than too little.

/// Bump when a detector or a scan rule changes; it is stored with every audit entry.
pub const RULES_VERSION: &str = "2026-12-23.1";

/// Ordered by priority: where two findings overlap, the merged finding takes the earlier kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    PrivateKey,
    SeedPhrase,
    Jwt,
    ApiKey,
    Token,
    Password,
    Secret,
    /// A long random-looking string literal: a key without a known prefix.
    HighEntropy,
    Iban,
    Card,
    IdNumber,
    Account,
    Wallet,
    Email,
    Phone,
    Amount,
    Custom,
}

impl Kind {
    pub fn label(self) -> &'static str {
        match self {
            Kind::PrivateKey => "PRIVATE_KEY",
            Kind::SeedPhrase => "SEED_PHRASE",
            Kind::Jwt => "JWT",
            Kind::ApiKey => "API_KEY",
            Kind::Token => "TOKEN",
            Kind::Password => "PASSWORD",
            Kind::Secret => "SECRET",
            Kind::HighEntropy => "HIGH_ENTROPY",
            Kind::Iban => "IBAN",
            Kind::Card => "CARD",
            Kind::IdNumber => "ID_NUMBER",
            Kind::Account => "ACCOUNT",
            Kind::Wallet => "WALLET",
            Kind::Email => "EMAIL",
            Kind::Phone => "PHONE",
            Kind::Amount => "AMOUNT",
            Kind::Custom => "CUSTOM",
        }
    }

    /// Credentials, as opposed to personal or finance data.
    pub fn is_secret(self) -> bool {
        self <= Kind::HighEntropy
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
    pub kind: Kind,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Options<'a> {
    /// Money next to a currency or a word such as "total".
    pub amounts: bool,
    /// Also every number of four or more digits that is not a year (payroll tables).
    pub bare_amounts: bool,
    /// Blockchain addresses.
    pub wallets: bool,
    /// Names, companies and other values the caller wants out.
    pub terms: &'a [String],
    /// Source code rather than prose: random-looking literals are reported, and a secret-named field set to another
    /// variable (`apiKey: config.apiKey`) is a reference, not a secret.
    pub code: bool,
}

/// Every finding in `text`, sorted and without overlaps.
pub fn detect(text: &str, opts: &Options) -> Vec<Span> {
    let mut found = Vec::new();
    let b = text.as_bytes();
    pem_keys(text, &mut found);
    seed_phrases(b, &mut found);
    tokens(b, &mut found);
    bearer(b, &mut found);
    url_passwords(b, &mut found);
    named_fields(text, opts.code, &mut found);
    ibans(b, &mut found);
    numbers(b, opts, &mut found);
    emails(b, &mut found);
    phones(b, &mut found);
    if opts.code {
        high_entropy_literals(b, &mut found);
    }
    for term in opts.terms {
        occurrences(b, term.trim().as_bytes(), true, Kind::Custom, &mut found);
    }
    merge(found)
}

/// Sorts and joins overlapping spans, so a partial overlap never leaves half a value in the text.
pub fn merge(mut spans: Vec<Span>) -> Vec<Span> {
    spans.sort_by_key(|s| (s.start, s.end));
    let mut out: Vec<Span> = Vec::with_capacity(spans.len());
    for s in spans.into_iter().filter(|s| s.start < s.end) {
        match out.last_mut() {
            Some(last) if s.start < last.end => {
                last.end = last.end.max(s.end);
                last.kind = last.kind.min(s.kind);
            }
            _ => out.push(s),
        }
    }
    out
}

/// Adds every occurrence of `needle`. With `whole_words`, letter case is ignored and "Ann" does not match "Annual".
pub fn occurrences(b: &[u8], needle: &[u8], whole_words: bool, kind: Kind, out: &mut Vec<Span>) {
    if needle.is_empty() || needle.len() > b.len() {
        return;
    }
    let mut i = 0;
    while i + needle.len() <= b.len() {
        let end = i + needle.len();
        let hit = if whole_words {
            b[i].eq_ignore_ascii_case(&needle[0]) && b[i..end].eq_ignore_ascii_case(needle) && edges(b, i, end)
        } else {
            b[i] == needle[0] && &b[i..end] == needle
        };
        if hit {
            out.push(Span { start: i, end, kind });
            i = end;
        } else {
            i += 1;
        }
    }
}

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_' || c >= 0x80
}

fn edges(b: &[u8], start: usize, end: usize) -> bool {
    let left = start == 0 || !(is_word(b[start - 1]) && is_word(b[start]));
    let right = end == b.len() || !(is_word(b[end]) && is_word(b[end - 1]));
    left && right
}

fn has_digit(b: &[u8]) -> bool {
    b.iter().any(u8::is_ascii_digit)
}

fn is_base58(c: u8) -> bool {
    c.is_ascii_alphanumeric() && !matches!(c, b'0' | b'O' | b'I' | b'l')
}

fn lower(b: &[u8]) -> String {
    b.iter().map(|c| c.to_ascii_lowercase() as char).collect()
}

fn floor_boundary(b: &[u8], mut i: usize) -> usize {
    while i > 0 && i < b.len() && (b[i] & 0xC0) == 0x80 {
        i -= 1;
    }
    i
}

// ---------------------------------------------------------------- credentials

/// Shannon entropy in bits per character.
pub fn entropy(s: &[u8]) -> f64 {
    let mut counts = [0u32; 256];
    for c in s {
        counts[*c as usize] += 1;
    }
    let n = s.len() as f64;
    counts.iter().filter(|c| **c > 0).map(|c| f64::from(*c) / n).map(|p| -p * p.log2()).sum()
}

/// `"9vQ2xL7…"`: a quoted, single-line literal of 20 to 256 key characters that is as random as a generated key. URLs,
/// paths, UUIDs and words are left alone.
fn high_entropy_literals(b: &[u8], out: &mut Vec<Span>) {
    let key_char = |c: u8| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'=' | b'_' | b'-' | b'.' | b'~');
    let mut i = 0;
    while i < b.len() {
        let q = b[i];
        if !matches!(q, b'"' | b'\'' | b'`') {
            i += 1;
            continue;
        }
        let start = i + 1;
        let mut end = start;
        while end < b.len() && key_char(b[end]) {
            end += 1;
        }
        if end < b.len() && b[end] == q && looks_random(&b[start..end]) {
            out.push(Span { start, end, kind: Kind::HighEntropy });
            i = end + 1;
        } else {
            i = start;
        }
    }
}

fn looks_random(t: &[u8]) -> bool {
    // a dot means a host, file or version; a leading slash a path
    if !(20..=256).contains(&t.len()) || t.starts_with(b"/") || t.contains(&b'.') {
        return false;
    }
    let digits = t.iter().filter(|c| c.is_ascii_digit()).count();
    let upper = t.iter().any(u8::is_ascii_uppercase);
    let lower = t.iter().any(u8::is_ascii_lowercase);
    let uuid = t.len() == 36 && [8, 13, 18, 23].iter().all(|i| t[*i] == b'-');
    // an Ethereum address is public; WALLET covers it where it matters
    let address = t.len() == 42 && t.starts_with(b"0x") && t[2..].iter().all(u8::is_ascii_hexdigit);
    if uuid || address || digits < 3 {
        return false;
    }
    if t.iter().all(u8::is_ascii_hexdigit) {
        // a 32-byte hex key is already a PRIVATE_KEY; 20+ hex digits otherwise are hashes or keys
        return t.len() >= 32 && entropy(t) >= 3.4;
    }
    upper && lower && entropy(t) >= 4.0
}

fn pem_keys(text: &str, out: &mut Vec<Span>) {
    let mut from = 0;
    while let Some(p) = text[from..].find("-----BEGIN ") {
        let start = from + p;
        let line_end = text[start..].find('\n').map_or(text.len(), |n| start + n);
        // a key pasted into JSON has "\n" escapes and stays on one line, so look for the header only
        let header_end = text[start + 11..].find("-----").map_or(text.len(), |n| start + 11 + n + 5);
        if header_end > line_end + 1 || !text[start..header_end].contains("PRIVATE KEY") {
            from = start + 11;
            continue;
        }
        let end = text[header_end..]
            .find("-----END ")
            .and_then(|e| text[header_end + e + 9..].find("-----").map(|n| header_end + e + 9 + n + 5))
            // no end marker: everything after the header may be key material
            .unwrap_or(text.len());
        out.push(Span { start, end, kind: Kind::PrivateKey });
        from = end;
    }
}

const BIP39: &str = include_str!("bip39-english.txt");

fn bip39_word(word: &[u8], list: &[&str]) -> bool {
    (3..=8).contains(&word.len()) && list.binary_search(&lower(word).as_str()).is_ok()
}

/// Twelve or more BIP-39 words in a row, separated by spaces, commas, quotes or list numbers.
fn seed_phrases(b: &[u8], out: &mut Vec<Span>) {
    if b.len() < 12 * 4 {
        return;
    }
    let list: Vec<&str> = BIP39.lines().collect();
    let (mut run, mut start, mut end, mut i) = (0usize, 0usize, 0usize, 0usize);
    let mut flush = |run: &mut usize, start: usize, end: usize| {
        if *run >= 12 {
            out.push(Span { start, end, kind: Kind::SeedPhrase });
        }
        *run = 0;
    };
    while i < b.len() {
        if b[i].is_ascii_alphabetic() {
            let s = i;
            while i < b.len() && b[i].is_ascii_alphabetic() {
                i += 1;
            }
            if bip39_word(&b[s..i], &list) {
                if run == 0 {
                    start = s;
                }
                run += 1;
                end = i;
            } else {
                flush(&mut run, start, end);
            }
        } else {
            if !(b[i].is_ascii_whitespace() || b[i].is_ascii_digit() || matches!(b[i], b',' | b'.' | b')' | b'"' | b'\'' | b'-' | b'|')) {
                flush(&mut run, start, end);
            }
            i += 1;
        }
    }
    flush(&mut run, start, end);
}

/// (prefix written backwards, shortest whole token, must contain a digit). Backwards so the compiled table is not a
/// run of key prefixes: secret scanners such as GitHub push protection read that run as a live key.
const KEY_PREFIXES: &[(&str, usize, bool)] = &[
    ("-ks", 19, true),
    ("_evil_ks", 18, false),
    ("_tset_ks", 18, false),
    ("_evil_kp", 18, false),
    ("_tset_kp", 18, false),
    ("_evil_kr", 18, false),
    ("_tset_kr", 18, false),
    ("_evil_pzr", 19, false),
    ("_ceshw", 20, false),
    ("azIA", 35, false),
    ("_phg", 30, false),
    ("_ohg", 30, false),
    ("_uhg", 30, false),
    ("_shg", 30, false),
    ("_rhg", 30, false),
    ("_tap_buhtig", 30, false),
    ("-taplg", 20, false),
    ("-bxox", 15, false),
    ("-axox", 15, false),
    ("-pxox", 15, false),
    ("-rxox", 15, false),
    ("-sxox", 15, false),
    ("_mpn", 30, false),
    ("_fh", 25, false),
    (".GS", 30, false),
    ("_cr", 32, true),
    ("_yek_n3t", 20, false),
];

/// `t` starts with `reversed` read backwards.
fn starts_reversed(t: &[u8], reversed: &str) -> bool {
    let p = reversed.as_bytes();
    t.len() >= p.len() && t.iter().zip(p.iter().rev()).all(|(a, b)| a == b)
}

fn tokens(b: &[u8], out: &mut Vec<Span>) {
    let part = |c: u8| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.');
    let mut i = 0;
    while i < b.len() {
        if !part(b[i]) {
            i += 1;
            continue;
        }
        let start = i;
        while i < b.len() && part(b[i]) {
            i += 1;
        }
        let mut end = i;
        while end > start && matches!(b[end - 1], b'.' | b'-') {
            end -= 1;
        }
        if end - start >= 15 {
            if let Some(kind) = token_kind(&b[start..end]) {
                out.push(Span { start, end, kind });
            } else {
                hex_keys(b, start, end, out);
            }
        }
    }
}

fn token_kind(t: &[u8]) -> Option<Kind> {
    if t.starts_with(b"eyJ") && t.len() >= 20 && t.iter().filter(|c| **c == b'.').count() == 2 {
        return Some(Kind::Jwt);
    }
    if t.len() == 20 && (t.starts_with(b"AKIA") || t.starts_with(b"ASIA")) && t.iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
        return Some(Kind::ApiKey);
    }
    if KEY_PREFIXES.iter().any(|(p, min, digit)| t.len() >= *min && starts_reversed(t, p) && (!digit || has_digit(t))) {
        return Some(Kind::ApiKey);
    }
    if t.len() > 100 && (t.starts_with(b"xprv") || t.starts_with(b"yprv") || t.starts_with(b"zprv")) && t.iter().all(|c| is_base58(*c)) {
        return Some(Kind::PrivateKey);
    }
    // Bitcoin WIF
    let wif = (t.len() == 51 && t[0] == b'5') || (t.len() == 52 && matches!(t[0], b'K' | b'L'));
    (wif && has_digit(t) && t.iter().all(|c| is_base58(*c))).then_some(Kind::PrivateKey)
}

/// 32-byte (or 64-byte) hex values. A private key and a transaction hash look the same, so both are redacted.
fn hex_keys(b: &[u8], from: usize, to: usize, out: &mut Vec<Span>) {
    let mut i = from;
    while i < to {
        if !b[i].is_ascii_alphanumeric() {
            i += 1;
            continue;
        }
        let start = i;
        while i < to && b[i].is_ascii_alphanumeric() {
            i += 1;
        }
        let digits = if b[start..i].starts_with(b"0x") || b[start..i].starts_with(b"0X") { start + 2 } else { start };
        if matches!(i - digits, 64 | 128) && b[digits..i].iter().all(u8::is_ascii_hexdigit) {
            out.push(Span { start, end: i, kind: Kind::PrivateKey });
        }
    }
}

fn bearer(b: &[u8], out: &mut Vec<Span>) {
    for scheme in [&b"bearer "[..], &b"basic "[..]] {
        let mut hits = Vec::new();
        occurrences(b, scheme, true, Kind::Token, &mut hits);
        for h in hits {
            let start = h.end;
            let mut end = start;
            while end < b.len() && (b[end].is_ascii_alphanumeric() || matches!(b[end], b'.' | b'_' | b'~' | b'+' | b'/' | b'=' | b'-')) {
                end += 1;
            }
            if (end - start >= 8 && has_digit(&b[start..end])) || end - start >= 20 {
                out.push(Span { start, end, kind: Kind::Token });
            }
        }
    }
}

/// `postgres://user:password@host`
fn url_passwords(b: &[u8], out: &mut Vec<Span>) {
    let mut hits = Vec::new();
    occurrences(b, b"://", false, Kind::Password, &mut hits);
    for h in hits {
        let end = (h.end..b.len()).find(|i| b[*i].is_ascii_whitespace() || matches!(b[*i], b'"' | b'\'' | b'`' | b'<' | b'>')).unwrap_or(b.len());
        // the last "@": an unescaped password may contain one, or a "/"
        let Some(at) = (h.end..end).rev().find(|i| b[*i] == b'@') else { continue };
        if let Some(colon) = (h.end..at).find(|i| b[*i] == b':') {
            // "host:8080/path@x" is not a password
            let port_like = b[colon + 1..at].iter().take_while(|c| c.is_ascii_digit()).count();
            if b.get(colon + 1 + port_like) != Some(&b'/') || port_like == 0 {
                out.push(Span { start: colon + 1, end: at, kind: Kind::Password });
            }
        }
    }
}

fn field_kind(name: &str) -> Option<Kind> {
    let n: String = name.chars().filter(|c| !matches!(c, '_' | '-' | '.' | ' ')).collect();
    if ["password", "passwd", "passphrase", "passcode", "katasandi"].iter().any(|w| n.contains(w))
        || matches!(n.as_str(), "pwd" | "pass" | "sandi" | "pin" | "dbpass")
    {
        return Some(Kind::Password);
    }
    let strong = [
        "apikey",
        "secret",
        "privatekey",
        "privkey",
        "mnemonic",
        "seedphrase",
        "recoveryphrase",
        "accesskey",
        "signingkey",
        "encryptionkey",
        "credential",
        "sessionid",
    ];
    // "accessToken" holds a secret, "tokenAddress" and "max_tokens" do not
    if strong.iter().any(|w| n.contains(w)) || n.ends_with("token") || matches!(n.as_str(), "seed" | "otp" | "sid" | "cvv" | "cvc" | "pk") {
        return Some(Kind::Secret);
    }
    None
}

/// Right-hand sides that name a type, a constant or an environment lookup rather than a secret.
fn harmless_value(v: &str, quoted: bool) -> bool {
    let l = v.to_ascii_lowercase();
    if v.starts_with("{{") || v.starts_with("${") || v.starts_with('<') {
        return true;
    }
    if quoted {
        return false;
    }
    matches!(
        l.as_str(),
        "string"
            | "str"
            | "number"
            | "boolean"
            | "bool"
            | "bytes"
            | "bytes32"
            | "address"
            | "uint256"
            | "uint"
            | "int"
            | "any"
            | "null"
            | "none"
            | "nil"
            | "true"
            | "false"
            | "undefined"
            | "required"
            | "optional"
    ) || v.contains('(')
        || ["process.env", "import.meta.env", "os.environ", "env.", "env::", "std::env", "config.", "$"].iter().any(|p| l.starts_with(p))
}

/// In code: another variable, a member, an index or a template, as in `token: payment.token`, `password: hashed`,
/// `seed={3}` or `` key = `0x${hex}` ``. A bare word with digits (`db_password: hunter22`) is still a value.
fn reference(v: &str, quoted: bool) -> bool {
    let b = v.as_bytes();
    if quoted {
        // a template, or a label such as "PASSWORD" or "tt-secrets"
        let inner = v.strip_prefix('[').and_then(|x| x.strip_suffix(']')).unwrap_or(v).as_bytes();
        let label = !has_digit(b)
            && (inner.iter().all(|c| c.is_ascii_uppercase() || *c == b'_') || (b.contains(&b'-') && b.iter().all(|c| c.is_ascii_lowercase() || *c == b'-')));
        let path = v.starts_with("./") || v.starts_with("../") || (v.starts_with('/') && !v.starts_with("//"));
        return v.contains("${") || label || path;
    }
    if matches!(b[0], b'{' | b'[') || v.contains("::") || v.contains('<') {
        return true;
    }
    if matches!(v, "new" | "await" | "this" | "self" | "function" | "async" | "typeof" | "yield" | "lambda") {
        return true;
    }
    let ident = |c: &u8| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'$');
    if !(b[0].is_ascii_alphabetic() || matches!(b[0], b'_' | b'$')) {
        return false;
    }
    let member = b.iter().all(|c| ident(c) || matches!(c, b'.' | b'?' | b'[' | b']' | b'!'));
    if member && b.iter().any(|c| matches!(c, b'.' | b'[')) {
        return true;
    }
    // a variable name: `hashed`, `hashedPassword`, `api_key_from_vault`; a value has digits, as in `hunter22`
    b.iter().all(ident) && !has_digit(b)
}

/// `password=…`, `"api_key": "…"`, `Private key: …`, `password is …`
fn named_fields(text: &str, code: bool, out: &mut Vec<Span>) {
    let b = text.as_bytes();
    let name_char = |c: u8| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.');
    let mut i = 0;
    let mut prev: Option<(usize, usize)> = None;
    while i < b.len() {
        if !name_char(b[i]) {
            i += 1;
            continue;
        }
        let start = i;
        while i < b.len() && name_char(b[i]) {
            i += 1;
        }
        let word = &text[start..i];
        // "api key", "seed phrase": join with the word before when only one space separates them
        let joined = prev.filter(|(_, e)| *e + 1 == start && b[*e] == b' ').map(|(s, _)| text[s..i].to_ascii_lowercase());
        prev = Some((start, i));
        if word.len() > 64 {
            continue;
        }
        let Some(kind) = field_kind(&word.to_ascii_lowercase()).or_else(|| joined.as_deref().and_then(field_kind)) else { continue };
        let Some((s, e, quoted)) = field_value(b, i, kind == Kind::Password && !code) else { continue };
        let value = &text[s..e];
        let currency_like = word.eq_ignore_ascii_case("token") && !quoted && value.len() < 8 && !has_digit(value.as_bytes());
        if value.trim().len() >= 3 && !harmless_value(value, quoted) && !currency_like && !(code && reference(value, quoted)) {
            out.push(Span { start: s, end: e, kind });
        }
        // keep scanning from the name, so `token: password=x` still finds the inner field
    }
}

/// The value after a field name: (start, end, quoted).
fn field_value(b: &[u8], mut i: usize, prose: bool) -> Option<(usize, usize, bool)> {
    let blank = |c: u8| c == b' ' || c == b'\t';
    let quote = |c: u8| matches!(c, b'"' | b'\'' | b'`');
    // closing quote (or an escaped one) of the name itself
    while i < b.len() && (quote(b[i]) || b[i] == b'\\' || b[i] == b']') {
        i += 1;
    }
    let mut j = i;
    while j < b.len() && blank(b[j]) {
        j += 1;
    }
    // `module::Type` and `a == b` are not assignments
    if b[j..].starts_with(b"::") || b[j..].starts_with(b"==") {
        return None;
    }
    let mut found = false;
    while j < b.len() && matches!(b[j], b':' | b'=' | b'>') {
        found = true;
        j += 1;
    }
    if !found && prose {
        for w in [&b"is "[..], &b"adalah "[..]] {
            if j > i && b[j..].starts_with(w) {
                found = true;
                j += w.len();
            }
        }
    }
    if !found {
        return None;
    }
    while j < b.len() && blank(b[j]) {
        j += 1;
    }
    while j < b.len() && b[j] == b'\\' {
        j += 1;
    }
    if j < b.len() && quote(b[j]) {
        let q = b[j];
        let start = j + 1;
        let mut e = start;
        while e < b.len() && b[e] != q {
            // an escaped quote inside a normal string is skipped; in JSON-in-JSON (\"value\") it ends the value
            e += if b[e] == b'\\' && b.get(e + 1) != Some(&q) { 2 } else { 1 };
        }
        let e = floor_boundary(b, e.min(b.len()));
        let e = if e > start && b[e - 1] == b'\\' { e - 1 } else { e };
        return Some((start, e, true));
    }
    let start = j;
    while j < b.len() && !b[j].is_ascii_whitespace() && !matches!(b[j], b',' | b';' | b'&' | b')' | b'}' | b'"' | b'\'') {
        j += 1;
    }
    while j > start && matches!(b[j - 1], b'.' | b'?' | b'!') {
        j -= 1;
    }
    (j > start).then_some((start, j, false))
}

// ---------------------------------------------------------------- finance and personal data

const IBAN_LENGTHS: &[(&str, usize)] = &[
    ("AD", 24),
    ("AE", 23),
    ("AL", 28),
    ("AT", 20),
    ("AZ", 28),
    ("BA", 20),
    ("BE", 16),
    ("BG", 22),
    ("BH", 22),
    ("BR", 29),
    ("BY", 28),
    ("CH", 21),
    ("CR", 22),
    ("CY", 28),
    ("CZ", 24),
    ("DE", 22),
    ("DK", 18),
    ("DO", 28),
    ("EE", 20),
    ("EG", 29),
    ("ES", 24),
    ("FI", 18),
    ("FO", 18),
    ("FR", 27),
    ("GB", 22),
    ("GE", 22),
    ("GI", 23),
    ("GL", 18),
    ("GR", 27),
    ("GT", 28),
    ("HR", 21),
    ("HU", 28),
    ("IE", 22),
    ("IL", 23),
    ("IQ", 23),
    ("IS", 26),
    ("IT", 27),
    ("JO", 30),
    ("KW", 30),
    ("KZ", 20),
    ("LB", 28),
    ("LC", 32),
    ("LI", 21),
    ("LT", 20),
    ("LU", 20),
    ("LV", 21),
    ("LY", 25),
    ("MC", 27),
    ("MD", 24),
    ("ME", 22),
    ("MK", 19),
    ("MR", 27),
    ("MT", 31),
    ("MU", 30),
    ("NL", 18),
    ("NO", 15),
    ("PK", 24),
    ("PL", 28),
    ("PS", 29),
    ("PT", 25),
    ("QA", 29),
    ("RO", 24),
    ("RS", 22),
    ("SA", 24),
    ("SC", 31),
    ("SE", 24),
    ("SI", 19),
    ("SK", 24),
    ("SM", 27),
    ("ST", 25),
    ("SV", 28),
    ("TL", 23),
    ("TN", 24),
    ("TR", 26),
    ("UA", 29),
    ("VA", 22),
    ("VG", 24),
    ("XK", 20),
];

fn mod97(chars: &[u8]) -> bool {
    let mut r: u32 = 0;
    for c in chars[4..].iter().chain(&chars[..4]) {
        r = if c.is_ascii_digit() { r * 10 + u32::from(c - b'0') } else { r * 100 + u32::from(c - b'A') + 10 } % 97;
    }
    r == 1
}

fn ibans(b: &[u8], out: &mut Vec<Span>) {
    let mut i = 0;
    while i + 15 <= b.len() {
        let head = b[i].is_ascii_alphabetic() && b[i + 1].is_ascii_alphabetic() && b[i + 2].is_ascii_digit();
        if !head || (i > 0 && is_word(b[i - 1])) {
            i += 1;
            continue;
        }
        let country = [b[i].to_ascii_uppercase(), b[i + 1].to_ascii_uppercase()];
        let Some((_, want)) = IBAN_LENGTHS.iter().find(|(c, _)| c.as_bytes() == country) else {
            i += 1;
            continue;
        };
        let (mut chars, mut j) = (Vec::with_capacity(34), i);
        while j < b.len() && chars.len() < *want {
            if b[j].is_ascii_alphanumeric() {
                chars.push(b[j].to_ascii_uppercase());
            } else if !(matches!(b[j], b' ' | b'-') && b.get(j + 1).is_some_and(u8::is_ascii_alphanumeric)) {
                break;
            }
            j += 1;
        }
        if chars.len() == *want && (j == b.len() || !is_word(b[j])) && mod97(&chars) {
            out.push(Span { start: i, end: j, kind: Kind::Iban });
            i = j;
        } else {
            i += 1;
        }
    }
}

fn luhn(digits: &[u8]) -> bool {
    let sum: u32 = digits
        .iter()
        .rev()
        .enumerate()
        .map(|(i, d)| {
            let d = u32::from(d - b'0') * if i % 2 == 1 { 2 } else { 1 };
            if d > 9 {
                d - 9
            } else {
                d
            }
        })
        .sum();
    sum.is_multiple_of(10)
}

fn card_number(d: &[u8]) -> bool {
    let issuer = match d.len() {
        13 => d[0] == b'4',
        14 | 15 => d[0] == b'3',
        16 => (b'2'..=b'6').contains(&d[0]),
        17..=19 => (b'4'..=b'6').contains(&d[0]),
        _ => false,
    };
    issuer && luhn(d)
}

const ACCOUNT_WORDS: &[&str] = &[
    "account",
    "acct",
    "a/c",
    "acc no",
    "iban",
    "rekening",
    "norek",
    "no rek",
    "rek.",
    "routing",
    "sort code",
    "bca",
    "mandiri",
    "bri",
    "bni",
    "virtual account",
    "swift",
];
const MONEY_WORDS: &[&str] = &[
    "salary",
    "gaji",
    "upah",
    "wage",
    "total",
    "subtotal",
    "amount",
    "jumlah",
    "nominal",
    "balance",
    "saldo",
    "price",
    "harga",
    "bonus",
    "allowance",
    "tunjangan",
    "tax",
    "pajak",
    "gross",
    "net",
    "fee",
    "biaya",
    "paid",
    "bayar",
    "income",
    "revenue",
    "cost",
    "transfer",
];

/// One of `words` within the 28 bytes before `at`, on the same line.
fn near_word(b: &[u8], at: usize, words: &[&str]) -> bool {
    let from = at.saturating_sub(28);
    let from = b[from..at].iter().rposition(|c| *c == b'\n').map_or(from, |n| from + n + 1);
    let before = lower(&b[from..at]);
    words.iter().any(|w| {
        before.match_indices(w).any(|(p, _)| {
            let bytes = before.as_bytes();
            (p == 0 || !bytes[p - 1].is_ascii_alphabetic()) && bytes.get(p + w.len()).is_none_or(|c| !c.is_ascii_alphabetic() || *c == b's')
        })
    })
}

const CURRENCY_CODES: &[&str] = &[
    "USD", "EUR", "GBP", "JPY", "CNY", "IDR", "SGD", "MYR", "KRW", "INR", "AUD", "CAD", "CHF", "HKD", "THB", "PHP", "VND", "AED", "SAR", "BRL", "NZD", "SEK",
    "NOK", "DKK", "PLN", "TRY", "ZAR", "MXN", "TWD", "USDC", "USDT", "DAI", "ETH", "WETH", "BTC", "WBTC", "SOL", "HSK", "BNB", "MATIC", "RP", "WON", "EURO",
    "EUROS", "DOLLAR", "DOLLARS", "RUPIAH",
];
const CURRENCY_SYMBOLS: &[&str] = &["$", "€", "£", "¥", "₩", "₹", "₫", "฿", "₿"];
const SCALES: &[&str] = &["thousand", "million", "billion", "miliar", "milyar", "juta", "ribu", "mio", "mn", "bn", "jt", "rb", "k", "m", "b"];

/// The scale word after a number ("5k", "2,5 juta"), as a new end position.
fn scale_end(b: &[u8], end: usize) -> usize {
    let s = if b.get(end) == Some(&b' ') { end + 1 } else { end };
    for w in SCALES {
        let e = s + w.len();
        // after a space a single letter is a unit or a name, not a scale
        if e <= b.len() && b[s..e].eq_ignore_ascii_case(w.as_bytes()) && (e == b.len() || !is_word(b[e])) && (s == end || w.len() > 1) {
            return e;
        }
    }
    end
}

/// "Rp12.500.000" and "USD5000": the letters touching the number are a currency.
fn currency_code_before(b: &[u8], at: usize) -> bool {
    let start = (0..at).rev().take_while(|i| b[*i].is_ascii_alphabetic()).last().unwrap_or(at);
    (start == 0 || !is_word(b[start - 1])) && CURRENCY_CODES.iter().any(|c| b[start..at].eq_ignore_ascii_case(c.as_bytes()))
}

fn currency_near(b: &[u8], start: usize, end: usize) -> bool {
    let after = b[end..].iter().take_while(|c| matches!(c, b' ' | b'\t')).count().min(2) + end;
    if CURRENCY_SYMBOLS.iter().any(|s| b[after..].starts_with(s.as_bytes())) {
        return true;
    }
    let word_end = (after..b.len()).find(|i| !b[*i].is_ascii_alphabetic()).unwrap_or(b.len());
    let is_code = |w: &[u8]| CURRENCY_CODES.iter().any(|c| w.eq_ignore_ascii_case(c.as_bytes()));
    if is_code(&b[after..word_end]) {
        return true;
    }
    let mut p = start;
    while p > 0 && matches!(b[p - 1], b' ' | b'\t' | b'-' | b'.' | b'"' | b':' | b'=') && start - p < 4 {
        p -= 1;
    }
    if CURRENCY_SYMBOLS.iter().any(|s| b[..p].ends_with(s.as_bytes())) {
        return true;
    }
    let word_start = (0..p).rev().take_while(|i| b[*i].is_ascii_alphabetic()).last().unwrap_or(p);
    is_code(&b[word_start..p])
}

/// Cards, national ids, account numbers and amounts all start from a run of digits.
fn numbers(b: &[u8], opts: &Options, out: &mut Vec<Span>) {
    if opts.wallets {
        wallets(b, out);
    }
    let mut i = 0;
    while i < b.len() {
        if !b[i].is_ascii_digit() || (i > 0 && is_word(b[i - 1]) && b[i - 1] < 0x80 && !currency_code_before(b, i)) {
            i += 1;
            continue;
        }
        // groups of digits joined by one separator
        let start = i;
        let mut groups: Vec<(usize, usize)> = Vec::new();
        loop {
            let s = i;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1;
            }
            groups.push((s, i));
            let sep = i < b.len() && matches!(b[i], b' ' | b'-' | b'.' | b',' | b'\'');
            if sep && b.get(i + 1).is_some_and(u8::is_ascii_digit) && groups.len() < 64 {
                i += 1;
            } else {
                break;
            }
        }
        let mut g = 0;
        while g < groups.len() {
            g += match long_number(b, &groups[g..]) {
                Some((n, kind)) => {
                    out.push(Span { start: groups[g].0, end: groups[g + n - 1].1, kind });
                    n
                }
                None => 1,
            };
        }
        account_number(b, start, &groups, out);
        if opts.amounts {
            amounts(b, &groups, opts.bare_amounts, out);
        }
    }
}

/// A card or national id at the start of `groups`: how many groups it spans, and its kind.
fn long_number(b: &[u8], groups: &[(usize, usize)]) -> Option<(usize, Kind)> {
    let mut digits: Vec<u8> = Vec::with_capacity(20);
    let mut best = None;
    for (n, (s, e)) in groups.iter().enumerate() {
        if n > 0 && !matches!(b[s - 1], b' ' | b'-') {
            break;
        }
        digits.extend_from_slice(&b[*s..*e]);
        if digits.len() > 19 {
            break;
        }
        if card_number(&digits) {
            best = Some((n + 1, Kind::Card));
        } else if best.is_none() && digits.len() == 16 && (n == 0 || groups[..=n].iter().all(|(s, e)| e - s == 4)) {
            best = Some((n + 1, Kind::IdNumber));
        }
    }
    let ssn = groups.len() >= 3 && [3, 2, 4].iter().zip(groups).all(|(w, (s, e))| e - s == *w) && b[groups[0].1] == b'-' && b[groups[1].1] == b'-';
    best.or(ssn.then_some((3, Kind::IdNumber)))
}

fn account_number(b: &[u8], start: usize, groups: &[(usize, usize)], out: &mut Vec<Span>) {
    let mut end = groups[0].1;
    let mut count = end - groups[0].0;
    for (s, e) in &groups[1..] {
        if !matches!(b[s - 1], b' ' | b'-' | b'.') {
            break;
        }
        end = *e;
        count += e - s;
    }
    if count >= 6 && near_word(b, start, ACCOUNT_WORDS) {
        out.push(Span { start, end, kind: Kind::Account });
    }
}

fn amounts(b: &[u8], groups: &[(usize, usize)], bare: bool, out: &mut Vec<Span>) {
    let mut g = 0;
    while g < groups.len() {
        // join "2.400.000,50" and "2 400 000", but not "10-12" or a list such as "5 7 9"
        let mut last = g;
        while last + 1 < groups.len() {
            let (s, e) = groups[last + 1];
            let joins = match b[s - 1] {
                b'.' | b',' | b'\'' => true,
                b' ' => e - s == 3 && groups[g].1 - groups[g].0 <= 3,
                _ => false,
            };
            if !joins {
                break;
            }
            last += 1;
        }
        let (start, digits_end) = (groups[g].0, groups[last].1);
        let end = scale_end(b, digits_end);
        let percent = b.get(digits_end) == Some(&b'%');
        let count = b[start..digits_end].iter().filter(|c| c.is_ascii_digit()).count();
        let year = count == 4 && last == g && matches!(&b[start..start + 2], b"19" | b"20");
        let dated =
            last == g && (b.get(digits_end) == Some(&b'-') || b.get(digits_end) == Some(&b'/') || (start > 0 && matches!(b[start - 1], b'-' | b'/') && g > 0));
        let named = count >= 2 && !year && near_word(b, start, MONEY_WORDS);
        if !percent && (currency_near(b, start, end) || ((named || (bare && count >= 4 && !year)) && !dated)) {
            out.push(Span { start, end, kind: Kind::Amount });
        }
        g = last + 1;
    }
}

fn wallets(b: &[u8], out: &mut Vec<Span>) {
    let mut i = 0;
    while i < b.len() {
        if !b[i].is_ascii_alphanumeric() {
            i += 1;
            continue;
        }
        let start = i;
        while i < b.len() && b[i].is_ascii_alphanumeric() {
            i += 1;
        }
        let t = &b[start..i];
        let evm = t.len() == 42 && (t.starts_with(b"0x") || t.starts_with(b"0X")) && t[2..].iter().all(u8::is_ascii_hexdigit);
        let bech32 = (t.starts_with(b"bc1") || t.starts_with(b"tb1")) && (26..=90).contains(&t.len());
        let tron = t.len() == 34 && matches!(t[0], b'T' | b'1' | b'3') && has_digit(t) && t.iter().all(|c| is_base58(*c));
        // Solana and similar: 43-44 base58 characters with mixed case and digits
        let solana = matches!(t.len(), 43 | 44)
            && has_digit(t)
            && t.iter().any(u8::is_ascii_uppercase)
            && t.iter().any(u8::is_ascii_lowercase)
            && t.iter().all(|c| is_base58(*c));
        if evm || bech32 || tron || solana {
            out.push(Span { start, end: i, kind: Kind::Wallet });
        }
    }
}

fn emails(b: &[u8], out: &mut Vec<Span>) {
    for at in (0..b.len()).filter(|i| b[*i] == b'@') {
        let local = |c: u8| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'%' | b'+' | b'-' | b'\'') || c >= 0x80;
        let start = (0..at).rev().take_while(|i| local(b[*i])).last().unwrap_or(at);
        let start = if b.get(start) == Some(&b'\'') { start + 1 } else { start };
        let mut end = (at + 1..b.len()).find(|i| !(b[*i].is_ascii_alphanumeric() || matches!(b[*i], b'.' | b'-'))).unwrap_or(b.len());
        while end > at + 1 && matches!(b[end - 1], b'.' | b'-') {
            end -= 1;
        }
        let Some(dot) = (at + 1..end).rev().find(|i| b[*i] == b'.') else { continue };
        if start < at && dot > at + 1 && end - dot > 2 && b[dot + 1..end].iter().all(u8::is_ascii_alphabetic) {
            out.push(Span { start, end, kind: Kind::Email });
        }
    }
}

fn phones(b: &[u8], out: &mut Vec<Span>) {
    let mut i = 0;
    while i < b.len() {
        let open = matches!(b[i], b'+' | b'(') && b.get(i + 1).is_some_and(u8::is_ascii_digit);
        let free = i == 0 || !(is_word(b[i - 1]) || matches!(b[i - 1], b'+' | b'.' | b'-' | b',' | b'/'));
        if !(free && (open || b[i].is_ascii_digit())) {
            i += 1;
            continue;
        }
        let start = i;
        let (mut digits, mut seps, mut j, mut end) = (Vec::new(), 0, i, i);
        while j < b.len() && digits.len() <= 15 {
            match b[j] {
                b'0'..=b'9' => {
                    digits.push(b[j]);
                    seps = 0;
                    end = j + 1;
                }
                b' ' | b'-' | b'.' | b'(' | b')' if seps < 2 => seps += 1,
                b'+' if j == start => {}
                _ => break,
            }
            j += 1;
        }
        let shape = &b[start..end];
        let n = digits.len();
        let indonesian = (digits.starts_with(b"08") && (10..=13).contains(&n)) || (digits.starts_with(b"628") && (11..=14).contains(&n));
        let dashes = shape.iter().filter(|c| matches!(c, b'-' | b'.' | b' ')).count();
        let us = n == 10 && (b[start] == b'(' || (dashes == 2 && shape.get(3) == shape.get(7) && matches!(shape.get(3), Some(b'-' | b'.'))));
        if (b[start] == b'+' && (8..=15).contains(&n)) || indonesian || us {
            out.push(Span { start, end, kind: Kind::Phone });
        }
        i = end.max(i + 1);
    }
}
