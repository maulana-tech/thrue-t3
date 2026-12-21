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
