use thrue_gateway::sec_guard::scan::{scan, Mode, MAX_FINDINGS};

fn found(code: &str, mode: Mode) -> Vec<(usize, &'static str)> {
    scan(code, mode, &[]).findings.into_iter().map(|f| (f.line, f.kind)).collect()
}

#[test]
fn secrets_by_line_without_the_value() {
    let code = "a = 1\nkey = 'ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'\nmail = 'ana@x.io'\ndb_password: hunter22";
    let r = scan(code, Mode::All, &[]);
    assert_eq!(r.findings.iter().map(|f| (f.line, f.kind)).collect::<Vec<_>>(), [(2, "API_KEY"), (3, "EMAIL"), (4, "PASSWORD")]);
    assert_eq!(r.findings[0].excerpt, "key = '[API_KEY]'");
    assert_eq!(found(code, Mode::Finance), []);
}

#[test]
fn risky_solidity() {
    let code = "contract V {
  function withdraw(uint a) external {
    payable(0x52908400098527886E0F7030069857D2E4169EE7).transfer(a);
  }
  function pull(address from, uint a) public { token.transferFrom(from, address(this), a); }
  function go() external { token.approve(spender, type(uint256).max); }
  function auth() external { require(tx.origin == owner); }
  function exit(uint a) external {
    msg.sender.call{value: a}(\"\");
    balances[msg.sender] -= a;
  }
}";
    let got = found(code, Mode::Finance);
    for want in [
        (2, "MISSING_ACCESS_CONTROL"),
        (3, "HARDCODED_RECIPIENT"),
        (5, "ARBITRARY_TRANSFER"),
        (6, "UNBOUNDED_APPROVAL"),
        (7, "TX_ORIGIN_AUTH"),
        (9, "UNCHECKED_CALL"),
        (9, "STATE_AFTER_CALL"),
    ] {
        assert!(got.contains(&want), "{want:?} not in {got:?}");
    }
}

#[test]
fn safe_solidity_is_clean() {
    let code = "contract V {
  // token.approve(x, type(uint256).max) is what we avoid
  address constant ZERO = 0x0000000000000000000000000000000000000000;
  function withdraw(uint a) external onlyOwner { token.safeTransfer(msg.sender, a); }
  function take(uint a) external {
    balances[msg.sender] -= a;
    (bool ok, ) = msg.sender.call{value: a}(\"\");
    require(ok);
  }
  function minted() external view returns (uint) { return n; }
}";
    assert_eq!(found(code, Mode::All), []);
}

#[test]
fn output_is_bounded_and_odd_input_is_safe() {
    let r = scan(&"password = 'hunter22'\n".repeat(MAX_FINDINGS + 5), Mode::All, &[]);
    assert_eq!((r.findings.len(), r.truncated), (MAX_FINDINGS, true));
    for t in [
        "",
        "function",
        "function (",
        "function a() public {",
        "/* é",
        "// é\n/*",
        "approve(",
        "to: 0x",
        "é function f(é) public { é }",
        "'é",
        "\"\"\"é",
        "`é\né",
        "'\\",
        "'\\é",
        "# é",
        "/*/",
        "'''",
    ] {
        scan(t, Mode::All, &[]);
    }
}

#[test]
fn personal_data_is_reported_but_never_shown() {
    let code = r#"const user = { name: "Budi Santoso", mail: "budi@kantor.co.id" } // Budi's test account
const nik = '3174012345678901', tel = "+62 812-3456-7890"
const iban = "DE89 3704 0044 0532 0130 00"; const card = 4111111111111111
norek = 1234567890 # milik Siti Aminah
const rekening = `Rekening BCA 9876543210
  a.n. Siti Aminah`; const password = "hunter22"
let approver = Budi_Santoso; const wei = 1000000000000000
"""
Siti Aminah
""" ; secret = "abc123xyz"
"#;
    let terms = ["Budi_Santoso".to_string()];
    let r = scan(code, Mode::All, &terms);
    let got: Vec<_> = r.findings.iter().map(|f| (f.line, f.kind)).collect();
    for want in
        [(1, "EMAIL"), (2, "ID_NUMBER"), (2, "PHONE"), (3, "CARD"), (3, "IBAN"), (4, "ACCOUNT"), (5, "ACCOUNT"), (6, "PASSWORD"), (7, "CUSTOM"), (10, "SECRET")]
    {
        assert!(got.contains(&want), "{want:?} not in {got:?}");
    }
    assert!(!got.contains(&(7, "ID_NUMBER")), "a round constant is not an id: {got:?}");
    let shown = r.findings.iter().map(|f| f.excerpt.as_str()).collect::<Vec<_>>().join("\n");
    for value in ["Budi", "Santoso", "Siti", "Aminah", "kantor", "31740", "812-", "DE89", "4111", "1234567890", "9876543210", "hunter22", "abc123xyz"] {
        assert!(!shown.contains(value), "{value} is shown:\n{shown}");
    }
    assert_eq!(r.findings[0].excerpt, r#"const user = { name: "…", mail: "[EMAIL]" } //…"#);

    assert!(scan(code, Mode::Pii, &terms).findings.iter().all(|f| !matches!(f.kind, "PASSWORD" | "SECRET")));
    assert!(scan(code, Mode::Secrets, &terms).findings.iter().all(|f| matches!(f.kind, "PASSWORD" | "SECRET")));
}

#[test]
fn random_literals_are_keys_and_ordinary_strings_are_not() {
    for key in ["'9vQ2xL7mTz4RkP0bWs8NdY3h'", "\"Zx8kq2LmT9vB4nRw7Pd1sYc6Fh3J\"", "`8f14e45fceea167a5a36dedd4bea2543a9e1b2c3`"] {
        assert_eq!(found(&format!("const v1 = {key}"), Mode::Secrets), [(1, "HIGH_ENTROPY")], "{key}");
    }
    for plain in [
        "'550e8400-e29b-41d4-a716-446655440000'",
        "'https://api.example.com/v1/items'",
        "'/usr/local/lib/node_modules/thing'",
        "'ThisIsMyCamelCaseIdentifier1'",
        "'release-2026-12-22-build'",
        "'package.json.lock.backup12345'",
        "'abcdefghijklmnopqrstuvwxyz'",
    ] {
        assert_eq!(found(&format!("x = {plain}"), Mode::All), [], "{plain}");
    }
}

#[test]
fn references_in_code_are_not_secrets() {
    for code in [
        "const provider = { ...model, apiKey: model.apiKey }",
        "await pay({ token: payment.token })",
        "data: { password: hashedPassword }",
        "<PixelBand seed={3} />",
        "const privateKey = `0x${hex}`",
        "impl exports::z::credential_prover::Guest for Component {}",
        "if (token == expected) {}",
        "USDT: '0x55d398326f99059fF775485246999027B3197955',",
        "\"./secrets\": \"./src/secrets.ts\",",
        "Kind::Password => \"PASSWORD\",",
        "secrets: 'tt-secrets',",
        "private toToken = new Map<string, string>()",
        "export const SECRET_PLACEHOLDER: Record<SecretKind, string> = {",
        "\"secrets\" => Mode::Secrets,",
        "// the password is hashed before it is stored",
        "error: 'Current password is incorrect'",
        "placeholder=\"you@example.com\"",
        "password: hashed,",
        "token: '[TOKEN]',",
    ] {
        assert_eq!(found(code, Mode::Secrets), [], "{code}");
    }
    for (code, kind) in [("db_password: hunter22", "PASSWORD"), ("const apiKey = 'sk_9fQ2mL7xT4vR8kP1'", "SECRET"), ("token = 'a1b2c3d4e5'", "SECRET")] {
        assert_eq!(found(code, Mode::Secrets), [(1, kind)], "{code}");
    }
}

fn severities(code: &str) -> Vec<(usize, &'static str)> {
    scan(code, Mode::Secrets, &[]).findings.into_iter().map(|f| (f.line, f.severity)).collect()
}

#[test]
fn a_32_byte_hex_value_is_judged_by_its_name() {
    let key = "0x8f2a559490bfc5d9d9b6d2a1a0cd9ffa0f2c6d9e9f52b8b2a8d4c3e1f0a9b7c6";
    let code = format!(
        "const PRIVATE_KEY = '{key}'\nconst signer = new Wallet('{key}')\nconst txHash = '{key}'\nbytes32 constant ROLE = {key};\nconst value = '{key}'"
    );
    assert_eq!(severities(&code), [(1, "critical"), (2, "critical"), (3, "medium"), (4, "medium"), (5, "high")]);
}

#[test]
fn public_evm_constants_are_not_keys() {
    let code = "const TRANSFER = \"0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef\";
bytes32 constant IMPL = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
bytes32 constant ZERO = 0x0000000000000000000000000000000000000000000000000000000000000000;
uint256 constant MAX = 0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff;
const EMPTY = '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'";
    assert_eq!(severities(code), []);
}

#[test]
fn well_known_test_keys_are_reported_as_public() {
    use k256::ecdsa::SigningKey;
    use sha3::{Digest, Keccak256};
    // the keys are what their known addresses say they are
    let address = |hex_key: &str| {
        let key = SigningKey::from_slice(&hex::decode(hex_key).unwrap()).unwrap();
        let point = key.verifying_key().to_encoded_point(false);
        hex::encode(&Keccak256::digest(&point.as_bytes()[1..])[12..])
    };
    assert_eq!(address("ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"), "f39fd6e51aad88f6f4ce6ab8827279cfffb92266");
    assert_eq!(address("59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"), "70997970c51812dc3a010c7d01b50e0d17dc79c8");
    assert_eq!(address("4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318"), "2c7536e3605d9c16a7a3d7b1898e529396a65c23");
    let code = "const PRIVATE_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'";
    assert_eq!(severities(code), [(1, "medium")]);
}

#[test]
fn placeholders_commands_references_and_addresses_after_a_secret_name_are_not_secrets() {
    // the one real-looking secret is put together here, so the repository holds no literal that looks like one
    let secret: String = ["q8Zr", "2LmX", "9pKw", "4Tn7"].concat();
    let code = format!(
        "// T3N_API_KEY=… node run.ts
# Secrets: `npx wrangler@4 secret put AGENT_API_KEY`
/// as in `token: payment.token`
// headers: X-Api-Key: …, X-Auth-Token: …
token: \"0x036cbd53842c5426634e7929541ec2318f3dcf7e\",
api_secret = '{secret}'"
    );
    assert_eq!(found(&code, Mode::Secrets), [(6, "SECRET")]);
}
