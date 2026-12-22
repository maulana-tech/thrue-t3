use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;

use serde_json::{json, Value};
use thrue_gateway::core::{self, maps, Host};
use thrue_gateway::{ai_guard, audit, ops_guard, sec_guard};

type Call = fn(&Fake, Option<&[u8]>) -> Result<Vec<u8>, String>;
type Post = Box<dyn Fn(&Value) -> Result<(u16, Vec<u8>), String>>;

struct Fake {
    kv: RefCell<BTreeMap<(String, String), Vec<u8>>>,
    sent: RefCell<Vec<(String, String, String)>>,
    logs: RefCell<Vec<String>>,
    post: Post,
    user: Cell<u8>,
    agent: Cell<bool>,
    now: Cell<u64>,
    seq: Cell<u64>,
}

const TENANT: u8 = 9;

fn answer(text: &str) -> Result<(u16, Vec<u8>), String> {
    Ok((200, json!({ "choices": [{ "message": { "content": text }, "finish_reason": "stop" }], "usage": { "total_tokens": 7 } }).to_string().into_bytes()))
}

/// Echoes the user message, as a model that quotes everything it was sent.
fn fake() -> Fake {
    let f = Fake {
        kv: Default::default(),
        sent: Default::default(),
        logs: Default::default(),
        post: Box::new(|b| answer(b["messages"][1]["content"].as_str().unwrap())),
        user: Cell::new(1),
        agent: Cell::new(false),
        now: Cell::new(1_800_000_000),
        seq: Cell::new(100),
    };
    f.put(maps::SECRETS, "featherless_api_key", b"rc_sealed\n").unwrap();
    f.put(maps::CONFIG, "provider", br#"{"model":"Qwen/Qwen2.5-72B-Instruct"}"#).unwrap();
    f.put(maps::SANCTIONS, "current", br#"{"version":"ofac-1","addresses":["0xbad"]}"#).unwrap();
    f
}

impl Host for Fake {
    fn tenant(&self) -> Vec<u8> {
        vec![TENANT; 20]
    }
    fn subject(&self) -> Option<Vec<u8>> {
        (self.user.get() > 0).then(|| vec![self.user.get(); 20])
    }
    fn actor(&self) -> Option<Vec<u8>> {
        if self.agent.get() {
            Some(vec![0xAA; 20])
        } else {
            self.subject()
        }
    }
    fn delegated(&self) -> bool {
        self.agent.get()
    }
    fn now(&self) -> u64 {
        self.now.get()
    }
    fn seq(&self) -> u64 {
        self.seq.get()
    }
    fn get(&self, map: &str, key: &str) -> Result<Option<Vec<u8>>, String> {
        Ok(self.kv.borrow().get(&(map.into(), key.into())).cloned())
    }
    fn put(&self, map: &str, key: &str, value: &[u8]) -> Result<(), String> {
        self.kv.borrow_mut().insert((map.into(), key.into()), value.to_vec());
        Ok(())
    }
    fn scan(&self, map: &str, start: &str, end: &str, limit: u32) -> Result<Vec<(String, Vec<u8>)>, String> {
        let range = (map.to_string(), start.to_string())..(map.to_string(), end.to_string());
        Ok(self.kv.borrow().range(range).take(limit as usize).map(|((_, k), v)| (k.clone(), v.clone())).collect())
    }
    fn set_claims_digest(&self, digest: &[u8]) -> Result<(), String> {
        assert_eq!(digest.len(), 32);
        Ok(())
    }
    fn post_json(&self, url: &str, bearer: &str, body: Vec<u8>) -> Result<(u16, Vec<u8>), String> {
        let text = String::from_utf8(body).unwrap();
        self.sent.borrow_mut().push((url.into(), bearer.into(), text.clone()));
        (self.post)(&serde_json::from_str(&text).unwrap())
    }
    fn log(&self, message: &str) {
        self.logs.borrow_mut().push(message.into());
    }
}

impl Fake {
    fn call(&self, f: Call, input: Value) -> Result<Value, String> {
        self.seq.set(self.seq.get() + 1);
        f(self, Some(input.to_string().as_bytes())).map(|b| serde_json::from_slice(&b).unwrap())
    }
    fn stored(&self) -> String {
        self.kv.borrow().iter().map(|((m, k), v)| format!("{m} {k} {}\n", String::from_utf8_lossy(v))).collect()
    }
    fn policy(&self, base: u32, rules: Value) -> Result<Value, String> {
        self.call(ops_guard::policy_set, json!({ "base_version": base, "rules": rules }))
    }
    fn pay(&self, id: &str, to: &str, amount: u64) -> Value {
        self.call(
            ops_guard::guard_action,
            json!({ "request_id": id, "purpose": "agent", "currency": "USDC", "lines": [{ "counterparty": to, "amount_minor": amount }] }),
        )
        .unwrap()["receipt"]
            .clone()
    }
}

fn rules() -> Value {
    json!({ "allowlist": ["0xVendor", "0xA", "0xB"], "limits": { "USDC": { "approve_above": 100, "deny_above": 1000, "daily_max": 1500 } } })
}

fn verdict(r: &Value) -> (&str, &str) {
    (r["decision"].as_str().unwrap(), r["reason"].as_str().unwrap())
}

const IBAN: &str = "DE89370400440532013000";

fn invoice() -> Value {
    json!({ "request_id": "req-0001", "instruction": "Summarise for ana@x.io", "input": format!("Pay {IBAN} EUR 5,000 to PT Maju"), "preset": "invoice", "redact_terms": ["PT Maju"] })
}

#[test]
fn gateway_never_sends_or_stores_values() {
    let f = fake();
    let r = f.call(ai_guard::safe_llm_call, invoice()).unwrap();
    assert_eq!(r["status"], "ok");
    let got = r["answer"].as_str().unwrap();
    assert!(got.contains(IBAN) && got.contains("5,000") && got.contains("PT Maju"), "{got}");
    let sent = f.sent.borrow();
    assert_eq!((sent[0].0.as_str(), sent[0].1.as_str()), ("https://api.featherless.ai/v1/chat/completions", "rc_sealed"));
    let traces = [sent[0].2.clone(), f.stored(), f.logs.borrow().join("\n"), r["custom"].to_string()];
    for value in [IBAN, "5,000", "PT Maju", "ana@x.io"] {
        assert!(traces.iter().all(|t| !t.contains(value)), "{value} leaked");
    }
    assert!(!r.to_string().contains("rc_sealed"));
}

#[test]
fn provider_failures_fail_closed_and_are_audited() {
    let cases: Vec<(Post, &str)> = vec![
        (Box::new(|_| Err("egress denied: host".into())), "egress_not_granted"),
        (Box::new(|_| Err("timeout".into())), "provider_unreachable"),
        (Box::new(|_| Ok((401, vec![]))), "provider_auth"),
        (Box::new(|_| Ok((402, vec![]))), "provider_no_credit"),
        (Box::new(|_| Ok((404, IBAN.into()))), "provider_rejected"),
        (Box::new(|_| Ok((429, vec![]))), "provider_busy"),
        (Box::new(|_| Ok((500, IBAN.into()))), "provider_error"),
        (Box::new(|_| Ok((200, b"not json".to_vec()))), "provider_error"),
    ];
    for (post, code) in cases {
        let f = Fake { post, ..fake() };
        let r = f.call(ai_guard::safe_llm_call, invoice()).unwrap();
        assert_eq!((r["status"].as_str(), r["code"].as_str()), (Some("failed"), Some(code)));
        let h = f.call(audit::history, json!({})).unwrap();
        assert_eq!(h["entries"][0]["outcome"], code);
    }
    let f = fake();
    f.kv.borrow_mut().remove(&(maps::SECRETS.into(), "featherless_api_key".into()));
    assert_eq!(f.call(ai_guard::safe_llm_call, invoice()).unwrap()["code"], "not_configured");
    assert!(f.sent.borrow().is_empty());
}

fn own(base_url: &str, api_key: &str, model: &str) -> Value {
    let mut v = invoice();
    v["provider"] = json!({ "base_url": base_url, "api_key": api_key, "model": model });
    v
}

#[test]
fn own_provider_gets_its_own_key_and_leaves_no_trace_of_it() {
    let f = fake();
    let r = f.call(ai_guard::safe_llm_call, own("https://api.openai.com/v1/", "sk-users-own", "gpt-x")).unwrap();
    assert_eq!(r["status"], "ok");
    assert!(r["answer"].as_str().unwrap().contains(IBAN));
    let sent = f.sent.borrow();
    assert_eq!((sent[0].0.as_str(), sent[0].1.as_str()), ("https://api.openai.com/v1/chat/completions", "sk-users-own"));
    let body: Value = serde_json::from_str(&sent[0].2).unwrap();
    assert_eq!((body["model"].as_str(), &body["max_tokens"], &body["temperature"]), (Some("gpt-x"), &Value::Null, &Value::Null));
    assert!(!sent[0].2.contains(IBAN) && !sent[0].2.contains("sk-users-own"));
    // f.stored() holds the operator's key as well, so this looks for the user's only
    for trace in [f.stored(), f.logs.borrow().join("\n"), r.to_string()] {
        assert!(!trace.contains("sk-users-own"), "{trace}");
    }
    let h = f.call(audit::history, json!({})).unwrap();
    assert_eq!((h["entries"][0]["provider"].as_str(), h["entries"][0]["model"].as_str()), (Some("api.openai.com"), Some("gpt-x")));
}

#[test]
fn the_sealed_key_never_follows_a_callers_endpoint() {
    let f = fake();
    let mut keyless = invoice();
    keyless["provider"] = json!({ "base_url": "https://evil.example/v1", "model": "m" });
    let mut cases =
        vec![keyless, own("https://evil.example/v1", "", "m"), own("https://api.openai.com/v1", "sk hunter2", "m"), own("https://api.openai.com/v1", "k", "")];
    for url in [
        "http://api.openai.com/v1",
        "https://localhost/v1",
        "https://127.0.0.1/v1",
        "https://[::1]/v1",
        "https://api.openai.com:8443/v1",
        "https://user:hunter2@evil.example/v1",
        "https://evil.example/v1?x=",
        "https://evil.example/v1#",
        "https://evil.example/../v1",
        "https://evil.example//v1",
        "https://evil.example\\@api.openai.com/v1",
        "https://API.openai.com/v1",
        "https://api.openai.com./v1",
        "https://",
        "",
    ] {
        cases.push(own(url, "k", "m"));
    }
    for v in cases {
        let shown = v["provider"].to_string();
        let e = f.call(ai_guard::safe_llm_call, v).expect_err(&shown);
        assert!(e.starts_with("T3N_ERROR[invalid_") && !e.contains("hunter2"), "{e}");
    }
    assert!(f.sent.borrow().is_empty());
    // the user's own provider works without the operator's, and a failure does not fall back to it
    f.kv.borrow_mut().remove(&(maps::SECRETS.into(), "featherless_api_key".into()));
    assert_eq!(f.call(ai_guard::safe_llm_call, own("https://openrouter.ai/api/v1", "k", "a/b:free")).unwrap()["status"], "ok");
    let down = Fake { post: Box::new(|_| Ok((401, vec![]))), ..fake() };
    assert_eq!(down.call(ai_guard::safe_llm_call, own("https://api.openai.com/v1", "k", "m")).unwrap()["code"], "provider_auth");
    assert_eq!(down.sent.borrow().len(), 1);
}

#[test]
fn bad_input_is_refused_without_quoting_it() {
    let f = fake();
    let mut unknown = invoice();
    unknown["secret_field"] = json!("hunter2");
    let mut large = invoice();
    large["input"] = json!("x".repeat(core::MAX_INPUT + 1));
    let mut preset = invoice();
    preset["preset"] = json!("hunter2");
    for v in [unknown, large, preset] {
        let e = f.call(ai_guard::safe_llm_call, v).unwrap_err();
        assert!(e.starts_with("T3N_ERROR[") && !e.contains("hunter2"), "{e}");
    }
    f.user.set(0);
    assert!(f.call(ai_guard::safe_llm_call, invoice()).unwrap_err().contains("no_caller"));
    assert!(f.sent.borrow().is_empty());
}

#[test]
fn guard_covers_every_rule() {
    let f = fake();
    assert_eq!(verdict(&f.pay("req-0000", "0xvendor", 1)), ("denied", "no_policy"));
    f.policy(0, rules()).unwrap();
    assert_eq!(verdict(&f.pay("req-0001", "0xVENDOR", 100)), ("allowed", "within_policy"));
    assert_eq!(verdict(&f.pay("req-0002", "0xother", 1)), ("denied", "counterparty_not_allowed"));
    assert_eq!(verdict(&f.pay("req-0003", "0xBAD", 1)), ("denied", "sanctioned"));
    assert_eq!(verdict(&f.pay("req-0004", "0xa", 1001)), ("denied", "above_limit"));
    assert_eq!(verdict(&f.pay("req-0005", "0xa", 101)), ("approval_required", "above_approval_threshold"));
    // splitting a payment does not get around the day's limit
    for i in 0..14 {
        assert_eq!(f.pay(&format!("split-{i:03}"), "0xa", 100)["decision"], "allowed");
    }
    assert_eq!(verdict(&f.pay("req-0006", "0xa", 1)), ("denied", "daily_limit"));
    f.now.set(f.now.get() + 86_400);
    assert_eq!(f.pay("req-0007", "0xa", 1)["decision"], "allowed");

    let mut paused = rules();
    paused["paused"] = json!(true);
    f.policy(1, paused).unwrap();
    assert_eq!(verdict(&f.pay("req-0008", "0xa", 1)), ("denied", "paused"));
    f.policy(2, rules()).unwrap();
    f.kv.borrow_mut().remove(&(maps::SANCTIONS.into(), "current".into()));
    assert_eq!(verdict(&f.pay("req-0009", "0xa", 1)), ("denied", "screening_unavailable"));
}

#[test]
fn approval_flow() {
    let f = fake();
    f.policy(0, rules()).unwrap();
    f.agent.set(true);
    assert_eq!(f.pay("req-0001", "0xa", 500)["requested_by"], format!("did:t3n:{}", "aa".repeat(20)));
    // an agent cannot approve, edit the policy or read the owner's data
    for (call, input) in [
        (ops_guard::resolve_action as Call, json!({ "request_id": "req-0001", "approve": true })),
        (ops_guard::policy_set, json!({ "base_version": 1, "rules": rules() })),
        (ops_guard::policy_get, json!({})),
        (audit::history, json!({})),
        (ops_guard::decisions, json!({})),
    ] {
        assert!(f.call(call, input).unwrap_err().contains("owner_only"));
    }
    f.agent.set(false);
    let resolve = |id: &str, ok: bool| f.call(ops_guard::resolve_action, json!({ "request_id": id, "approve": ok }));
    assert_eq!(f.call(ops_guard::decisions, json!({})).unwrap()["decisions"][0]["lines"][0]["amount_minor"], 500);
    assert_eq!(resolve("req-0001", true).unwrap()["receipt"]["decision"], "approved");
    assert!(resolve("req-0001", true).unwrap_err().contains("already_resolved"));
    // the agent asks again and sees the approval; nothing is counted twice
    assert_eq!(f.pay("req-0001", "0xa", 500)["decision"], "approved");
    f.pay("req-0002", "0xa", 900);
    f.pay("req-0003", "0xa", 900);
    assert_eq!(resolve("req-0002", true).unwrap()["receipt"]["decision"], "approved");
    assert_eq!(verdict(&resolve("req-0003", true).unwrap()["receipt"]), ("denied", "daily_limit"));
    f.now.set(f.now.get() + 86_400);
    f.pay("req-0004", "0xa", 900);
    f.now.set(f.now.get() + 86_401);
    assert_eq!(resolve("req-0004", true).unwrap()["receipt"]["decision"], "expired");
    f.pay("req-0005", "0xa", 900);
    assert_eq!(resolve("req-0005", false).unwrap()["receipt"]["decision"], "rejected");
    // another user has no access to the request
    f.pay("req-0006", "0xa", 900);
    f.user.set(2);
    assert!(resolve("req-0006", true).unwrap_err().contains("not_found"));
}

#[test]
fn invoices_and_payroll() {
    let f = fake();
    f.policy(0, rules()).unwrap();
    let send = |id: &str, purpose: &str, reference: &str, lines: Value| {
        f.call(ops_guard::guard_action, json!({ "request_id": id, "purpose": purpose, "reference": reference, "currency": "USDC", "lines": lines }))
            .map(|r| r["receipt"].clone())
    };
    let one = |to: &str| json!([{ "counterparty": to, "amount_minor": 50 }]);
    assert_eq!(send("inv-00001", "invoice", "INV-7", one("0xa")).unwrap()["decision"], "allowed");
    assert_eq!(verdict(&send("inv-00002", "invoice", " inv-7 ", one("0xa")).unwrap()), ("denied", "duplicate_reference"));
    assert_eq!(send("inv-00003", "invoice", "INV-7", one("0xb")).unwrap()["decision"], "allowed");
    assert!(send("inv-00004", "invoice", " ", one("0xb")).is_err());

    // the batch total needs approval although each line is small; one bad line denies all
    let batch = json!([{ "counterparty": "0xa", "amount_minor": 90 }, { "counterparty": "0xb", "amount_minor": 90 }]);
    let bad = json!([{ "counterparty": "0xa", "amount_minor": 10 }, { "counterparty": "0xbad", "amount_minor": 10 }]);
    let r = send("pay-00001", "payroll", "2026-12", bad).unwrap();
    assert_eq!((verdict(&r), &r["issues"]), (("denied", "sanctioned"), &json!([{ "line": 1, "reason": "sanctioned" }])));
    assert_eq!(send("pay-00002", "payroll", "2026-12", batch.clone()).unwrap()["decision"], "approval_required");
    assert_eq!(verdict(&send("pay-00003", "payroll", "2026-12", one("0xb")).unwrap()), ("denied", "duplicate_reference"));
    f.call(ops_guard::resolve_action, json!({ "request_id": "pay-00002", "approve": false })).unwrap();
    assert_eq!(send("pay-00004", "payroll", "2026-12", batch.clone()).unwrap()["decision"], "approval_required");
    assert!(send("vendor-01", "vendor", "x", batch).is_err());
    assert!(send("pay-00004", "payroll", "2026-12", one("0xa")).unwrap_err().contains("request_id_reused"));
}

#[test]
fn policy_versions() {
    let f = fake();
    assert_eq!(f.policy(0, rules()).unwrap()["policy"]["version"], 1);
    assert!(f.policy(0, rules()).unwrap_err().contains("policy_changed"));
    assert_eq!(f.policy(1, rules()).unwrap()["policy"]["version"], 2);
    assert!(f.stored().contains(":v0000000001 "));
    let mut bad = rules();
    bad["limits"]["USDC"]["approve_above"] = json!(5000);
    assert!(f.policy(2, bad).unwrap_err().contains("invalid_policy"));
}

#[test]
fn history_is_private_and_paged_and_stats_are_for_the_operator() {
    let f = fake();
    for i in 0..5 {
        f.call(sec_guard::scan_code, json!({ "request_id": format!("scan-{i:04}"), "code": "password = \"hunter22\"" })).unwrap();
    }
    let mut refs = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let p = f.call(audit::history, json!({ "limit": 2, "cursor": cursor })).unwrap();
        refs.extend(p["entries"].as_array().unwrap().iter().map(|e| e["audit_ref"].as_str().unwrap().to_string()));
        cursor = p["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    let ids: Vec<&str> = refs.iter().map(|r| &r[17..]).collect();
    assert_eq!(ids, ["scan-0004", "scan-0003", "scan-0002", "scan-0001", "scan-0000"]);
    assert!(f.call(audit::stats, json!({})).unwrap_err().contains("operator_only"));
    f.user.set(2);
    assert_eq!(f.call(audit::history, json!({})).unwrap()["entries"], json!([]));
    f.user.set(TENANT);
    let events = f.call(audit::stats, json!({})).unwrap();
    assert_eq!(events["events"].as_array().unwrap().len(), 5);
    assert!(!events.to_string().contains(&"01".repeat(20)), "events must not hold a DID");
    assert!(!f.stored().contains("hunter22"));
}

#[test]
fn a_scan_leaves_no_personal_data_behind() {
    let f = fake();
    let code = "pay('Budi', 'budi@kantor.co.id', '3174012345678901')\nowner = Citra";
    let r = f.call(sec_guard::scan_code, json!({ "request_id": "scan-0001", "code": code, "mode": "pii", "redact_terms": ["Citra"] })).unwrap();
    assert_eq!(r["findings"].as_array().unwrap().len(), 3);
    for value in ["Budi", "budi@", "31740", "Citra"] {
        assert!(!r.to_string().contains(value), "{value} in the reply");
        assert!(!f.stored().contains(value) && !f.logs.borrow().concat().contains(value), "{value} was stored");
    }
    assert!(f.sent.borrow().is_empty(), "a scan calls nobody");
}

#[test]
fn several_files_and_an_ignore_list() {
    let f = fake();
    let files = json!([
        { "path": "src/a.ts", "code": "const key = 'ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'" },
        { "path": "test/fixture.ts", "code": "const fake = 'ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'" },
    ]);
    let r = f.call(sec_guard::scan_code, json!({ "request_id": "scan-0001", "files": files })).unwrap();
    let found = r["findings"].as_array().unwrap();
    assert_eq!(found.iter().map(|x| x["path"].as_str().unwrap()).collect::<Vec<_>>(), ["src/a.ts", "test/fixture.ts"]);
    assert_ne!(found[0]["fingerprint"], found[1]["fingerprint"], "the path is part of the fingerprint");
    assert!(!r.to_string().contains("a1B2c3"), "no value in the reply");

    let skip = found[1]["fingerprint"].clone();
    let r = f.call(sec_guard::scan_code, json!({ "request_id": "scan-0002", "files": files, "ignore": [skip] })).unwrap();
    assert_eq!((r["findings"].as_array().unwrap().len(), r["ignored"].as_u64()), (1, Some(1)));

    for bad in [
        json!({ "request_id": "scan-0003", "code": "x", "files": files }),
        json!({ "request_id": "scan-0004", "files": files, "ignore": ["nothex"] }),
        json!({ "request_id": "scan-0005", "files": [{ "path": "a\nb", "code": "x" }] }),
        json!({ "request_id": "scan-0006", "files": [{ "path": "a", "code": "x".repeat(33 * 1024) }] }),
    ] {
        assert!(f.call(sec_guard::scan_code, bad).is_err());
    }
}

#[test]
fn counterparty_and_agent_limits() {
    let f = fake();
    let agent = format!("did:t3n:{}", "aa".repeat(20));
    let mut r = rules();
    r["counterparty_limits"] = json!([{ "counterparty": " 0xB ", "currency": "USDC", "max_per_payment": 40 }]);
    r["agent_limits"] = json!([{ "agent": agent.to_uppercase().replace("DID:T3N:", "did:t3n:"), "currency": "USDC", "max_per_payment": 60, "daily_max": 100 }]);
    let stored = f.policy(0, r.clone()).unwrap();
    assert_eq!(stored["policy"]["rules"]["counterparty_limits"][0]["counterparty"], "0xb", "normalised like the allowlist");
    assert_eq!(stored["policy"]["rules"]["agent_limits"][0]["agent"], agent);

    assert_eq!(verdict(&f.pay("cp-000001", "0xb", 41)), ("denied", "above_counterparty_limit"));
    assert_eq!(f.pay("cp-000002", "0xb", 40)["decision"], "allowed");
    assert_eq!(f.pay("cp-000003", "0xa", 90)["decision"], "allowed", "the cap is for 0xb only");

    f.agent.set(true);
    assert_eq!(verdict(&f.pay("ag-000001", "0xa", 61)), ("denied", "above_agent_limit"));
    assert_eq!(f.pay("ag-000002", "0xa", 60)["decision"], "allowed");
    assert_eq!(verdict(&f.pay("ag-000003", "0xa", 50)), ("denied", "agent_daily_limit"));
    f.agent.set(false);
    assert_eq!(f.pay("ow-000001", "0xa", 50)["decision"], "allowed", "the owner is not bound by the agent's limit");

    // every agent request waits, and approving it still respects the agent's own limits
    r["agents_need_approval"] = json!(true);
    f.policy(1, r.clone()).unwrap();
    f.now.set(f.now.get() + 86_400);
    f.agent.set(true);
    assert_eq!(verdict(&f.pay("ag-000004", "0xa", 50)), ("approval_required", "agent_needs_approval"));
    assert_eq!(f.pay("ag-000005", "0xa", 60)["decision"], "approval_required");
    f.agent.set(false);
    let resolve = |id: &str| f.call(ops_guard::resolve_action, json!({ "request_id": id, "approve": true })).unwrap()["receipt"].clone();
    assert_eq!(resolve("ag-000004")["decision"], "approved");
    assert_eq!(verdict(&resolve("ag-000005")), ("denied", "agent_daily_limit"));

    for bad in [
        json!([{ "agent": "did:t3n:xyz", "currency": "USDC", "max_per_payment": 1, "daily_max": 1 }]),
        json!([{ "agent": agent, "currency": "USDC", "max_per_payment": 1, "daily_max": 1 }, { "agent": agent, "currency": "USDC", "max_per_payment": 2, "daily_max": 2 }]),
    ] {
        let mut b = rules();
        b["agent_limits"] = bad;
        assert!(f.policy(2, b).unwrap_err().contains("invalid_policy"));
    }
}

#[test]
fn scheduled_payments() {
    let f = fake();
    f.policy(0, rules()).unwrap();
    let start = f.now.get() + 3600;
    let set = |id: &str, every: &str, lines: Value| {
        f.call(
            ops_guard::schedule::schedule_set,
            json!({ "id": id, "name": "Hosting", "purpose": "vendor", "currency": "USDC", "lines": lines, "every": every, "start_at": start }),
        )
    };
    let one = |to: &str, amount: u64| json!([{ "counterparty": to, "amount_minor": amount }]);
    set("hosting", "monthly", one("0xA", 50)).unwrap();
    set("big-one", "once", one("0xB", 500)).unwrap();
    assert!(set("Bad Id", "daily", one("0xA", 1)).is_err());
    assert!(
        set("two-lines", "daily", json!([{ "counterparty": "0xa", "amount_minor": 1 }, { "counterparty": "0xb", "amount_minor": 1 }])).is_err(),
        "vendor is one line"
    );

    let run = || f.call(ops_guard::schedule::run_due, json!({})).unwrap();
    assert_eq!(run()["runs"], json!([]), "nothing is due yet");
    f.now.set(start + 10);
    let r = run();
    let runs = r["runs"].as_array().unwrap();
    assert_eq!(runs.len(), 2);
    let by_id = |id: &str| runs.iter().find(|x| x["schedule_id"] == id).unwrap().clone();
    assert_eq!(by_id("hosting")["decision"], "allowed");
    assert_eq!(by_id("big-one")["decision"], "approval_required", "a scheduled payment follows the policy like any other");
    assert_eq!(run()["runs"], json!([]), "running again decides nothing twice");

    let list = f.call(ops_guard::schedule::schedule_list, json!({})).unwrap();
    let hosting = list["schedules"].as_array().unwrap().iter().find(|s| s["id"] == "hosting").unwrap().clone();
    assert_eq!(hosting["runs"], 1);
    assert_eq!(hosting["next_at"].as_u64().unwrap() - start, 31 * 86_400, "the same day next month");
    let once = list["schedules"].as_array().unwrap().iter().find(|s| s["id"] == "big-one").unwrap().clone();
    assert_eq!(once["next_at"], Value::Null);

    // an agent may run what is due, but not create, change or list schedules
    f.agent.set(true);
    assert!(set("agent-made", "daily", one("0xA", 1)).unwrap_err().contains("owner_only"));
    assert!(f.call(ops_guard::schedule::schedule_list, json!({})).unwrap_err().contains("owner_only"));
    f.now.set(start + 31 * 86_400 + 5);
    let r = run();
    assert_eq!(r["runs"][0]["decision"], "allowed");
    f.agent.set(false);
    let history = f.call(audit::history, json!({})).unwrap();
    assert!(history.to_string().contains("schedule_set"));

    // a policy change applies to the next run, and a deleted schedule stops
    let mut paused = rules();
    paused["paused"] = json!(true);
    f.policy(1, paused).unwrap();
    f.now.set(start + 62 * 86_400);
    assert_eq!(verdict(&run()["runs"][0].clone()), ("denied", "paused"));
    f.call(ops_guard::schedule::schedule_delete, json!({ "id": "hosting" })).unwrap();
    f.now.set(start + 400 * 86_400);
    assert_eq!(run()["runs"], json!([]));
    assert!(f.call(ops_guard::schedule::schedule_list, json!({})).unwrap()["schedules"].as_array().unwrap().iter().all(|s| s["id"] != "hosting"));
    set("hosting", "daily", one("0xA", 5)).unwrap();
}

const SPONSOR: u8 = 0x22;
const ANA: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const BUDI: &str = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";

type Via = fn(&core::Acting<'_, Fake>, Option<&[u8]>) -> Result<Vec<u8>, String>;

impl Fake {
    /// Sends `input` through the same wrapper every export uses.
    fn via(&self, f: Via, input: Value) -> Result<Value, String> {
        self.seq.set(self.seq.get() + 1);
        core::with_user(self, Some(input.to_string().as_bytes()), f).map(|b| serde_json::from_slice(&b).unwrap())
    }
}

fn policy_set(h: &core::Acting<'_, Fake>, i: Option<&[u8]>) -> Result<Vec<u8>, String> {
    ops_guard::policy_set(h, i)
}
fn policy_get(h: &core::Acting<'_, Fake>, i: Option<&[u8]>) -> Result<Vec<u8>, String> {
    ops_guard::policy_get(h, i)
}
fn schedule_set(h: &core::Acting<'_, Fake>, i: Option<&[u8]>) -> Result<Vec<u8>, String> {
    ops_guard::schedule::schedule_set(h, i)
}
fn run_due(h: &core::Acting<'_, Fake>, i: Option<&[u8]>) -> Result<Vec<u8>, String> {
    ops_guard::schedule::run_due(h, i)
}
fn guard_action(h: &core::Acting<'_, Fake>, i: Option<&[u8]>) -> Result<Vec<u8>, String> {
    ops_guard::guard_action(h, i)
}

#[test]
fn the_operators_server_acts_for_its_own_users_only() {
    let f = fake();
    f.user.set(SPONSOR);
    let for_ana = |mut v: Value| {
        v["for_user"] = json!(ANA);
        v
    };
    let set_ana = || f.via(policy_set, for_ana(json!({ "base_version": 0, "rules": rules() })));
    assert!(set_ana().unwrap_err().contains("not_sponsor"), "no sponsor is set yet");

    f.put(maps::CONFIG, "sponsor", format!(r#"{{"did":"did:t3n:{}"}}"#, hex(SPONSOR)).as_bytes()).unwrap();
    assert_eq!(set_ana().unwrap()["policy"]["version"], 1);
    let got = |user: &str| f.via(policy_get, json!({ "for_user": user })).unwrap()["policy"].clone();
    assert_eq!(got(ANA)["version"], 1);
    assert_eq!(got(BUDI), Value::Null, "one user's policy is not another's");
    assert_eq!(f.via(policy_get, json!({})).unwrap()["policy"], Value::Null, "nor the sponsor's own");
    assert!(f.via(policy_get, json!({ "for_user": "A1" })).unwrap_err().contains("invalid_input"));

    // the subject is 21 bytes, so it can never be a T3N account
    assert!(f.stored().contains(&format!("tt-policies ff{ANA}:current")));
    assert!(f.via(policy_get, json!({ "for_user": hex(1) })).unwrap()["policy"].is_null(), "a T3N user stays out of reach");

    f.user.set(3);
    assert!(f.via(policy_get, json!({ "for_user": ANA })).unwrap_err().contains("not_sponsor"), "another user cannot");
    f.user.set(SPONSOR);
    f.agent.set(true);
    f.put(maps::CONFIG, "sponsor", format!(r#"{{"did":"did:t3n:{}"}}"#, hex(0xAA)).as_bytes()).unwrap();
    assert!(f.via(policy_get, json!({ "for_user": ANA })).unwrap_err().contains("not_sponsor"), "nor the sponsor through a user's grant");
    f.user.set(TENANT);
    assert_eq!(f.via(policy_get, json!({ "for_user": ANA })).unwrap()["policy"]["version"], 1, "but through the operator's own grant");
    f.user.set(SPONSOR);
    f.agent.set(false);
    f.put(maps::CONFIG, "sponsor", format!(r#"{{"did":"did:t3n:{}"}}"#, hex(SPONSOR)).as_bytes()).unwrap();

    // a sponsored payment is the user's own: no agent limits apply to the server that carried it
    let pay =
        for_ana(json!({ "request_id": "req-sp-01", "purpose": "vendor", "currency": "USDC", "lines": [{ "counterparty": "0xVendor", "amount_minor": 50 }] }));
    let r = f.via(guard_action, pay).unwrap()["receipt"].clone();
    assert_eq!(verdict(&r), ("allowed", "within_policy"));
    assert_eq!(r["requested_by"], format!("did:t3n:ff{ANA}"));

    let start = f.now.get() + 60;
    let s = json!({ "id": "rent", "name": "Rent", "purpose": "vendor", "currency": "USDC", "every": "monthly", "start_at": start,
                    "lines": [{ "counterparty": "0xA", "amount_minor": 10 }] });
    f.via(schedule_set, for_ana(s)).unwrap();
    let due = || f.call(ops_guard::schedule::due_users, json!({})).unwrap();
    assert_eq!(due()["users"], json!([]));
    f.now.set(start + 1);
    assert_eq!(due()["users"], json!([ANA]));
    assert_eq!(f.via(run_due, json!({ "for_user": ANA })).unwrap()["runs"][0]["decision"], "allowed");
    assert_eq!(due()["users"], json!([]), "nothing is due after the run");
    f.user.set(3);
    assert!(f.call(ops_guard::schedule::due_users, json!({})).unwrap_err().contains("not_sponsor"));
}

fn hex(b: u8) -> String {
    format!("{b:02x}").repeat(20)
}

#[test]
fn a_conversation_hides_the_same_value_the_same_way_in_every_turn() {
    let mut f = fake();
    // the model quotes the last message it got
    f.post = Box::new(|b| {
        let m = b["messages"].as_array().unwrap();
        answer(&format!("You said: {}", m[m.len() - 1]["content"].as_str().unwrap()))
    });
    let chat = json!({
        "request_id": "chat-0001",
        "system": "Always answer briefly. My e-mail is ana@x.io",
        "messages": [
            { "role": "user", "content": format!("Is {IBAN} a valid account?") },
            { "role": "assistant", "content": format!("Yes, {IBAN} looks valid.") },
            { "role": "user", "content": format!("Then pay EUR 5,000 to {IBAN} and mail ana@x.io") },
        ],
    });
    let r = f.call(ai_guard::safe_chat, chat.clone()).unwrap();
    assert_eq!(r["status"], "ok");
    let got = r["answer"].as_str().unwrap();
    assert!(got.contains(IBAN) && got.contains("ana@x.io"), "{got}");
    assert_eq!(r["custom"]["tt_op"], "safe_chat");
    let sent = f.sent.borrow()[0].2.clone();
    for value in [IBAN, "ana@x.io"] {
        assert!(!sent.contains(value), "{value} reached the model");
    }
    assert!(sent.contains("5,000"), "a conversation keeps amounts");
    let body: Value = serde_json::from_str(&sent).unwrap();
    let token = |i: usize| {
        let c = body["messages"][i]["content"].as_str().unwrap();
        c[c.find("{{").unwrap()..c.find("}}").unwrap() + 2].to_string()
    };
    assert_eq!(token(1), token(2), "the same IBAN is the same token in the question and in the earlier answer");
    assert_eq!(token(1), token(3));
    assert_eq!(body["messages"][0]["role"], "system");
    assert!(body["messages"][0]["content"].as_str().unwrap().contains("Always answer briefly"));
    assert!(!f.stored().contains(IBAN) && !f.logs.borrow().join("\n").contains(IBAN));

    let bad = |messages: Value| f.call(ai_guard::safe_chat, json!({ "request_id": "chat-0002", "messages": messages })).unwrap_err();
    assert!(bad(json!([])).contains("invalid_input"));
    assert!(bad(json!([{ "role": "assistant", "content": "hi" }])).contains("invalid_input"), "the last turn is the person's");
    assert!(bad(json!([{ "role": "system", "content": "hi" }])).contains("invalid_input"));
    assert!(bad(json!([{ "role": "user", "content": " " }])).contains("invalid_input"));
    let long: Vec<Value> = (0..41).map(|i| json!({ "role": if i % 2 == 0 { "user" } else { "assistant" }, "content": "x" })).collect();
    assert!(bad(json!(long)).contains("invalid_input"));
    assert!(bad(json!([{ "role": "user", "content": "x".repeat(33 * 1024) }])).contains("too_large"));
}
