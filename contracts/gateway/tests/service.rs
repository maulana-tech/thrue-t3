use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;

use serde_json::{json, Value};
use thrue_gateway::core::{self, maps, Host};
use thrue_gateway::{ai_guard, audit, cards, docs, id, ops_guard, pay, sec_guard};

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

const PAYER: &str = "0xfa880963d04b2415e069e09983008c2eaeb55611";
const SHOP: &str = "0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f";
const TX: &str = "0xadbc460cb3df1a721233fc19657e72d5eeb184158d672951febd7741d74328a0";
const BLOCK_TIME: u64 = 1_797_949_375;

/// The chain, answering with a real Base Sepolia USDC transfer whose amount is `amount` (in token units).
fn chain_with(amount: Option<u128>) -> Post {
    Box::new(move |b| {
        let result = match b["method"].as_str().unwrap() {
            "eth_getTransactionReceipt" => {
                let mut r: Value = serde_json::from_str(include_str!("fixtures/usdc-receipt.json")).unwrap();
                if let Some(a) = amount {
                    r["logs"][1]["data"] = json!(format!("0x{a:064x}"));
                }
                r
            }
            "eth_getBlockByNumber" => json!({ "timestamp": format!("0x{BLOCK_TIME:x}") }),
            m => panic!("unexpected {m}"),
        };
        Ok((200, json!({ "jsonrpc": "2.0", "id": 1, "result": result }).to_string().into_bytes()))
    })
}

#[test]
fn a_payment_link_is_paid_only_when_the_chain_shows_the_transfer() {
    let mut f = fake();
    f.post = chain_with(Some(25_000_000)); // 25 USDC
    f.now.set(BLOCK_TIME - 600);
    let link = |v: Value| f.call(pay::link_create, v);
    let made = link(json!({ "title": "Website design", "recipient": SHOP.to_uppercase().replace("0X", "0x"), "amount_minor": 2500 })).unwrap();
    let code = made["link"]["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 10);
    assert_eq!(made["link"]["recipient"], SHOP);
    assert!(link(json!({ "title": "x", "recipient": SHOP, "amount_minor": 1, "code": code })).unwrap_err().contains("code_taken"));
    assert!(link(json!({ "title": "x", "recipient": "0x12", "amount_minor": 1 })).unwrap_err().contains("invalid_input"));
    assert!(link(json!({ "title": "x", "recipient": SHOP, "amount_minor": 1, "min_minor": 1 })).unwrap_err().contains("invalid_input"));
    assert!(link(json!({ "title": "x", "recipient": SHOP, "min_minor": 9, "max_minor": 1 })).unwrap_err().contains("invalid_input"));
    assert!(link(json!({ "title": " ", "recipient": SHOP, "amount_minor": 1 })).unwrap_err().contains("invalid_input"));
    f.agent.set(true);
    assert!(link(json!({ "title": "x", "recipient": SHOP, "amount_minor": 1 })).unwrap_err().contains("owner_only"));
    f.agent.set(false);

    // anyone sees what to pay, not who is paid or how much came in
    f.now.set(BLOCK_TIME + 60);
    f.user.set(0);
    let seen = f.call(pay::link_get, json!({ "code": code })).unwrap();
    assert_eq!(seen["link"]["state"], "open");
    assert_eq!(seen["link"]["amount_minor"], 2500);
    assert_eq!(seen["link"]["decimals"], 6);
    assert!(seen["link"].get("paid_minor").is_none());
    assert!(f.call(pay::link_get, json!({ "code": "nope-nope" })).unwrap_err().contains("not_found"));

    let paid = f.call(pay::link_pay, json!({ "code": code, "tx": TX.to_uppercase().replace("0X", "0x") })).unwrap();
    assert_eq!(paid["payment"]["status"], "paid", "{paid}");
    assert_eq!(paid["payment"]["payer"], PAYER);
    assert_eq!(paid["payment"]["amount_minor"], 2500);
    assert_eq!(paid["payment"]["at"], BLOCK_TIME);
    assert!(paid["explorer"].as_str().unwrap().ends_with(TX));
    let sent = f.sent.borrow().iter().map(|s| s.0.clone()).collect::<Vec<_>>();
    assert_eq!(sent, ["https://sepolia.base.org", "https://sepolia.base.org"], "the enclave asks the chain itself");
    assert!(f.call(pay::link_pay, json!({ "code": code, "tx": TX })).unwrap_err().contains("tx_already_used"), "once");

    f.user.set(1);
    let list = f.call(pay::link_list, json!({})).unwrap();
    assert_eq!((list["links"][0]["paid_count"].as_u64(), list["links"][0]["paid_minor"].as_u64()), (Some(1), Some(2500)));
    let pays = f.call(pay::link_payments, json!({ "code": code })).unwrap();
    assert_eq!(pays["payments"][0]["tx"], TX);
    let history = f.call(audit::history, json!({})).unwrap();
    assert!(history.to_string().contains("link_payment"), "{history}");
    f.user.set(2);
    assert!(f.call(pay::link_payments, json!({ "code": code })).unwrap_err().contains("not_found"), "only the owner sees payments");
}

#[test]
fn a_transfer_outside_the_links_terms_is_recorded_but_not_counted() {
    let outcome = |amount: Option<u128>, created: u64, setup: &dyn Fn(&Fake, &str)| {
        let mut f = fake();
        f.post = chain_with(amount);
        f.now.set(created);
        let made = f.call(pay::link_create, json!({ "title": "Order", "recipient": SHOP, "min_minor": 100, "max_minor": 5000 })).unwrap();
        let code = made["link"]["code"].as_str().unwrap().to_string();
        f.now.set(BLOCK_TIME + 60);
        setup(&f, &code);
        let r = f.call(pay::link_pay, json!({ "code": code, "tx": TX })).unwrap();
        let list = f.call(pay::link_list, json!({})).unwrap();
        (r["payment"]["reason"].as_str().unwrap_or("-").to_string(), list["links"][0]["paid_count"].as_u64().unwrap())
    };
    let none = |_: &Fake, _: &str| {};
    assert_eq!(outcome(Some(1_000_000), BLOCK_TIME - 60, &none), ("-".into(), 1));
    // the real transfer moved 0.001 USDC: below a cent
    assert_eq!(outcome(None, BLOCK_TIME - 60, &none), ("wrong_amount".into(), 0));
    assert_eq!(outcome(Some(90_000_000), BLOCK_TIME - 60, &none), ("wrong_amount".into(), 0));
    assert_eq!(outcome(Some(1_000_000), BLOCK_TIME + 1, &none), ("before_link".into(), 0), "an older transfer to the same wallet is not this payment");
    let close_first = |f: &Fake, code: &str| {
        f.now.set(BLOCK_TIME - 1);
        f.call(pay::link_close, json!({ "code": code })).unwrap();
        f.now.set(BLOCK_TIME + 60);
    };
    assert_eq!(outcome(Some(1_000_000), BLOCK_TIME - 60, &close_first), ("closed".into(), 0));
    let sanction = |f: &Fake, _: &str| {
        f.put(maps::SANCTIONS, "current", format!(r#"{{"version":"ofac-2","addresses":["0xbad","{PAYER}"]}}"#).as_bytes()).unwrap();
    };
    assert_eq!(outcome(Some(1_000_000), BLOCK_TIME - 60, &sanction), ("sanctioned_payer".into(), 0));
}

#[test]
fn a_transfer_the_chain_does_not_show_is_not_recorded() {
    let mut f = fake();
    f.now.set(BLOCK_TIME - 60);
    let code =
        f.call(pay::link_create, json!({ "title": "Order", "recipient": SHOP, "amount_minor": 10 })).unwrap()["link"]["code"].as_str().unwrap().to_string();
    let pay_once = |f: &Fake| f.call(pay::link_pay, json!({ "code": code, "tx": TX })).unwrap()["code"].clone();
    f.post = Box::new(|_| Ok((200, br#"{"jsonrpc":"2.0","id":1,"result":null}"#.to_vec())));
    assert_eq!(pay_once(&f), "tx_not_found");
    f.post = Box::new(|_| Err("egress denied: host not in allowlist".into()));
    assert_eq!(pay_once(&f), "egress_not_granted");
    // paid to someone else
    let mut other = fake();
    other.now.set(BLOCK_TIME - 60);
    other.post = chain_with(Some(100_000));
    let code2 = other.call(pay::link_create, json!({ "title": "Order", "recipient": PAYER, "amount_minor": 10 })).unwrap()["link"]["code"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(other.call(pay::link_pay, json!({ "code": code2, "tx": TX })).unwrap()["code"], "no_transfer_to_recipient");
    // nothing was claimed, so the right report still works
    f.post = chain_with(Some(100_000));
    assert_eq!(f.call(pay::link_pay, json!({ "code": code, "tx": TX })).unwrap()["payment"]["status"], "paid");
    assert!(f.call(pay::link_pay, json!({ "code": code, "tx": "0x12" })).unwrap_err().contains("invalid_input"));
}

#[test]
fn a_cleared_payroll_line_is_paid_only_when_the_chain_shows_it() {
    let mut f = fake();
    f.post = chain_with(Some(25_000_000));
    f.now.set(BLOCK_TIME - 60);
    f.policy(0, json!({ "allowlist": [SHOP, PAYER], "limits": { "USDC": { "approve_above": 1_000_000, "deny_above": 2_000_000, "daily_max": 5_000_000 } } }))
        .unwrap();
    let batch = |id: &str, lines: Value| {
        f.call(ops_guard::guard_action, json!({ "request_id": id, "purpose": "payroll", "reference": id, "currency": "USDC", "lines": lines })).unwrap()
            ["receipt"]
            .clone()
    };
    let r = batch("payroll-2026-12", json!([{ "counterparty": SHOP, "amount_minor": 2500 }, { "counterparty": PAYER, "amount_minor": 100 }]));
    assert_eq!(r["decision"], "allowed", "{r}");
    // the history tells a payroll run from a single payment
    let history = f.call(audit::history, json!({})).unwrap();
    let decision = history["entries"].as_array().unwrap().iter().find(|e| e["action"] == "guard_action").unwrap().clone();
    assert_eq!(decision["purpose"], "payroll", "{history}");
    f.now.set(BLOCK_TIME + 60);
    let confirm = |line: usize| f.call(pay::payout_confirm, json!({ "request_id": "payroll-2026-12", "line": line, "tx": TX }));
    let paid = confirm(0).unwrap();
    assert_eq!(paid["payout"]["from"], PAYER, "{paid}");
    assert_eq!(paid["payout"]["amount_minor"], 2500);
    assert!(confirm(0).unwrap_err().contains("already_paid"));
    assert!(confirm(1).unwrap_err().contains("tx_already_used"), "one transaction pays one line");
    assert!(confirm(2).unwrap_err().contains("invalid_input"));
    let list = f.call(pay::payouts, json!({ "request_id": "payroll-2026-12" })).unwrap();
    assert_eq!((list["payouts"].as_array().unwrap().len(), list["paid_minor"].as_u64(), list["lines"].as_u64()), (1, Some(2500), Some(2)));

    // a batch the policy did not clear cannot be paid out
    f.now.set(BLOCK_TIME - 60);
    let denied = batch("payroll-2026-11", json!([{ "counterparty": "0x0000000000000000000000000000000000000001", "amount_minor": 2500 }]));
    assert_eq!(denied["decision"], "denied");
    assert!(f.call(pay::payout_confirm, json!({ "request_id": "payroll-2026-11", "line": 0, "tx": TX })).unwrap_err().contains("not_cleared"));
    // a line paid to a name is not on chain
    f.policy(1, json!({ "allowlist": ["ana"], "limits": { "USDC": { "approve_above": 1_000_000, "deny_above": 2_000_000, "daily_max": 5_000_000 } } }))
        .unwrap();
    batch("payroll-names", json!([{ "counterparty": "Ana", "amount_minor": 2500 }]));
    assert!(f.call(pay::payout_confirm, json!({ "request_id": "payroll-names", "line": 0, "tx": TX })).unwrap_err().contains("not_on_chain"));
    // another user cannot see or pay it
    f.user.set(2);
    assert!(f.call(pay::payouts, json!({ "request_id": "payroll-2026-12" })).unwrap_err().contains("not_found"));
}

#[test]
fn a_transfer_that_does_not_pay_the_line_is_not_recorded() {
    let mut f = fake();
    f.policy(0, json!({ "allowlist": [SHOP], "limits": { "USDC": { "approve_above": 1_000_000, "deny_above": 2_000_000, "daily_max": 5_000_000 } } })).unwrap();
    f.now.set(BLOCK_TIME + 30);
    f.call(ops_guard::guard_action, json!({ "request_id": "payroll-late-1", "purpose": "payroll", "reference": "late", "currency": "USDC", "lines": [{ "counterparty": SHOP, "amount_minor": 2500 }] })).unwrap();
    f.post = chain_with(Some(25_000_000));
    let confirm = |f: &Fake| f.call(pay::payout_confirm, json!({ "request_id": "payroll-late-1", "line": 0, "tx": TX })).unwrap()["code"].clone();
    assert_eq!(confirm(&f), "before_decision", "an older transfer is not this payout");
    f.now.set(BLOCK_TIME - 30);
    f.call(ops_guard::guard_action, json!({ "request_id": "payroll-ok-01", "purpose": "payroll", "reference": "ok", "currency": "USDC", "lines": [{ "counterparty": SHOP, "amount_minor": 2400 }] })).unwrap();
    assert_eq!(f.call(pay::payout_confirm, json!({ "request_id": "payroll-ok-01", "line": 0, "tx": TX })).unwrap()["code"], "wrong_amount");
    assert!(!f.stored().contains("tt-payouts"), "nothing paid");
}

#[test]
fn saved_words_are_hidden_in_every_ask_and_chat_and_only_the_person_reads_them() {
    let f = fake();
    let set = |base: u32, terms: Value| f.call(ai_guard::terms_set, json!({ "base_version": base, "terms": terms }));
    let s = set(0, json!(["PT Contoh  Maju", "rina", "Rina", "Proyek Garuda"])).unwrap();
    assert_eq!(s["version"], 1);
    assert_eq!(s["terms"], json!(["Proyek Garuda", "PT Contoh Maju", "rina"]), "trimmed, once each, sorted");
    assert!(set(0, json!(["x2"])).unwrap_err().contains("terms_changed"), "an old tab cannot overwrite");
    assert!(set(1, json!(["x"])).unwrap_err().contains("invalid_input"));
    assert!(set(1, json!((0..201).map(|i| format!("name {i}")).collect::<Vec<_>>())).unwrap_err().contains("too_many_terms"));

    let chat = json!({ "request_id": "chat-terms-1", "messages": [{ "role": "user", "content": "Ask Rina about Proyek Garuda at PT Contoh Maju" }] });
    let r = f.call(ai_guard::safe_chat, chat.clone()).unwrap();
    assert!(r["answer"].as_str().unwrap().contains("Rina"), "restored");
    let sent = f.sent.borrow().last().unwrap().2.clone();
    for word in ["Rina", "Garuda", "Contoh"] {
        assert!(!sent.contains(word), "{word} reached the model");
    }
    let ask = f.call(ai_guard::safe_llm_call, json!({ "request_id": "ask-terms-1", "preset": "general", "instruction": "Reply", "input": "Hi rina" })).unwrap();
    assert_eq!(ask["status"], "ok");
    assert!(!f.sent.borrow().last().unwrap().2.contains("rina"));

    // an agent's call hides them too, but the agent cannot read the list
    f.agent.set(true);
    f.call(ai_guard::safe_chat, json!({ "request_id": "chat-terms-2", "messages": [{ "role": "user", "content": "Rina" }] })).unwrap();
    assert!(!f.sent.borrow().last().unwrap().2.contains("Rina"));
    assert!(f.call(ai_guard::terms_get, json!({})).unwrap_err().contains("owner_only"));
    assert!(set(1, json!([])).unwrap_err().contains("owner_only"));
    f.agent.set(false);

    assert!(!f.stored().replace(r#""terms":["Proyek Garuda","PT Contoh Maju","rina"]"#, "").contains("Garuda"), "only in the list itself");
    assert!(!f.logs.borrow().join("\n").contains("Garuda"));
    f.user.set(2);
    assert_eq!(f.call(ai_guard::terms_get, json!({})).unwrap()["terms"], json!([]));
}

#[test]
fn an_invoice_is_its_items_total_and_is_paid_once() {
    let mut f = fake();
    f.post = chain_with(Some(25_000_000)); // 25 USDC
    f.now.set(BLOCK_TIME - 600);
    let invoice = |items: Value| {
        json!({ "title": "Invoice INV-7", "recipient": SHOP, "invoice": {
            "number": " INV-7 ", "issuer": "Studio Rina", "bill_to": "PT Contoh Maju", "items": items,
            "due_at": BLOCK_TIME + 86_400, "notes": "Thank you" } })
    };
    let made = f
        .call(
            pay::link_create,
            invoice(json!([{ "description": "Design", "quantity": 2, "unit_minor": 1000 }, { "description": "Hosting", "quantity": 1, "unit_minor": 500 }])),
        )
        .unwrap();
    assert_eq!(made["link"]["amount_minor"], 2500, "the total of its items");
    assert_eq!(made["link"]["invoice"]["number"], "INV-7");
    let code = made["link"]["code"].as_str().unwrap().to_string();

    let refused = |v: Value| f.call(pay::link_create, v).unwrap_err();
    assert!(refused(invoice(json!([]))).contains("invalid_input"));
    assert!(refused(invoice(json!([{ "description": "x", "quantity": 0, "unit_minor": 1 }]))).contains("invalid_input"));
    assert!(refused(invoice(json!([{ "description": "x", "quantity": 10000, "unit_minor": u64::MAX / 2 }]))).contains("invalid_input"), "no overflow");
    let mut with_amount = invoice(json!([{ "description": "x", "quantity": 1, "unit_minor": 1 }]));
    with_amount["amount_minor"] = json!(1);
    assert!(refused(with_amount).contains("invalid_input"), "the items decide the amount");
    let mut late = invoice(json!([{ "description": "x", "quantity": 1, "unit_minor": 1 }]));
    late["invoice"]["due_at"] = json!(1);
    assert!(refused(late).contains("invalid_input"));

    f.now.set(BLOCK_TIME + 60);
    f.user.set(0);
    let seen = f.call(pay::link_get, json!({ "code": code })).unwrap();
    assert_eq!(seen["link"]["invoice"]["items"][1]["description"], "Hosting");
    assert_eq!(seen["link"]["state"], "open");
    assert_eq!(f.call(pay::link_pay, json!({ "code": code, "tx": TX })).unwrap()["payment"]["status"], "paid");
    assert_eq!(f.call(pay::link_get, json!({ "code": code })).unwrap()["link"]["state"], "paid");
    // a second transfer is recorded, so the owner sees it and can refund, but it pays nothing
    let again = f.call(pay::link_pay, json!({ "code": code, "tx": format!("{}1", &TX[..TX.len() - 1]) })).unwrap();
    assert_eq!((again["payment"]["status"].as_str(), again["payment"]["reason"].as_str()), (Some("outside_terms"), Some("already_paid")));
    f.user.set(1);
    assert_eq!(f.call(pay::link_list, json!({})).unwrap()["links"][0]["paid_count"], 1);
}

/// A wallet's `personal_sign` of `message`, with the key the test chooses.
fn sign_as(key_byte: u8, message: &str) -> (String, String) {
    use k256::ecdsa::SigningKey;
    use sha3::{Digest, Keccak256};
    let key = SigningKey::from_slice(&[key_byte; 32]).unwrap();
    let point = key.verifying_key().to_encoded_point(false);
    let address = format!("0x{}", hex::encode(&Keccak256::digest(&point.as_bytes()[1..])[12..]));
    let mut prefixed = format!("\x19Ethereum Signed Message:\n{}", message.len()).into_bytes();
    prefixed.extend_from_slice(message.as_bytes());
    let (sig, rec) = key.sign_prehash_recoverable(&Keccak256::digest(&prefixed)).unwrap();
    let mut raw = sig.to_bytes().to_vec();
    raw.push(rec.to_byte() + 27);
    (address, format!("0x{}", hex::encode(raw)))
}

fn prove_wallet(f: &Fake, key_byte: u8) -> Result<Value, String> {
    let subject = hex::encode([f.user.get(); 20]);
    let at = f.now.get();
    let (address, _) = sign_as(key_byte, "");
    let (_, signature) = sign_as(key_byte, &id::wallet_message(&address, &subject, at));
    f.call(id::id_wallet_add, json!({ "address": address, "issued_at": at, "signature": signature }))
}

#[test]
fn a_wallet_is_proven_only_by_its_own_signature_for_this_account() {
    let f = fake();
    f.now.set(1_800_000_000);
    let (address, _) = sign_as(7, "");
    let added = prove_wallet(&f, 7).unwrap();
    assert_eq!(added["identity"]["wallets"][0]["address"], address);

    // a signature made for another account, or by another key, or long ago
    let at = f.now.get();
    let (_, for_other) = sign_as(7, &id::wallet_message(&address, &hex::encode([9u8; 20]), at));
    let try_add = |sig: &str, at: u64| f.call(id::id_wallet_add, json!({ "address": address, "issued_at": at, "signature": sig }));
    assert!(try_add(&for_other, at).unwrap_err().contains("bad_signature"));
    let (_, by_other_key) = sign_as(8, &id::wallet_message(&address, &hex::encode([1u8; 20]), at));
    assert!(try_add(&by_other_key, at).unwrap_err().contains("bad_signature"));
    assert!(try_add("0x00", at).unwrap_err().contains("bad_signature"));
    assert!(try_add(&for_other, at - 2 * 86_400).unwrap_err().contains("signature_expired"));

    // the wallet belongs to one account at a time
    f.user.set(2);
    assert!(prove_wallet(&f, 7).unwrap_err().contains("wallet_taken"));
    f.user.set(1);
    f.call(id::id_wallet_remove, json!({ "address": address })).unwrap();
    f.user.set(2);
    assert!(prove_wallet(&f, 7).is_ok(), "free again once removed");
    f.agent.set(true);
    assert!(prove_wallet(&f, 8).unwrap_err().contains("owner_only"));
}

#[test]
fn a_proof_says_only_what_holds_and_anyone_with_its_id_can_check_it() {
    let f = fake();
    f.now.set(1_800_000_000);
    f.put(maps::SANCTIONS, "current", br#"{"version":"ofac-3","addresses":["0xbad"]}"#).unwrap();
    let prove = |claims: Value| f.call(id::id_prove, json!({ "claims": claims, "note": "for Acme onboarding" }));
    assert!(prove(json!([{ "type": "registered" }])).unwrap_err().contains("no_profile"));
    let profile = json!({ "kind": "business", "legal_name": "  PT  Contoh Maju ", "country": "id", "registration_number": "NIB-123", "tax_id": "01.234" });
    let set = f.call(id::id_set, json!({ "base_version": 0, "profile": profile })).unwrap();
    assert_eq!(set["identity"]["profile"]["legal_name"], "PT Contoh Maju");
    assert_eq!(set["identity"]["profile"]["country"], "ID");
    assert!(f.call(id::id_set, json!({ "base_version": 0, "profile": profile })).unwrap_err().contains("id_changed"));
    prove_wallet(&f, 7).unwrap();
    let (address, _) = sign_as(7, "");

    assert!(prove(json!([{ "type": "country", "in": ["SG"] }])).unwrap_err().contains("claim_does_not_hold"), "a false claim is refused");
    assert!(prove(json!([{ "type": "known_for_days", "at_least": 30 }])).unwrap_err().contains("claim_does_not_hold"));
    let made = prove(json!([
        { "type": "kind", "is": "business" },
        { "type": "country", "in": ["ID", "SG"] },
        { "type": "registered" },
        { "type": "legal_name", "is": "pt contoh maju" },
        { "type": "controls_wallet", "address": address },
        { "type": "not_sanctioned" }
    ]))
    .unwrap();
    let proof = &made["proof"];
    let id = proof["id"].as_str().unwrap().to_string();
    let bases: Vec<&str> = proof["claims"].as_array().unwrap().iter().map(|c| c["basis"].as_str().unwrap()).collect();
    assert_eq!(bases, ["declared", "declared", "declared", "declared", "checked", "checked"]);
    assert_eq!(proof["screening_version"], "ofac-3");
    let text = proof.to_string();
    assert!(!text.contains("NIB-123") && !text.contains("01.234"), "a proof never holds the profile: {text}");

    // anyone, signed in or not
    f.user.set(0);
    let seen = f.call(id::id_verify, json!({ "id": id })).unwrap();
    assert_eq!(seen["state"], "valid");
    assert_eq!(seen["proof"]["did"], format!("did:t3n:{}", hex::encode([1u8; 20])));
    assert!(f.call(id::id_verify, json!({ "id": "0000000000000000" })).unwrap_err().contains("not_found"));
    f.user.set(1);
    f.call(id::id_revoke, json!({ "id": id })).unwrap();
    f.user.set(0);
    assert_eq!(f.call(id::id_verify, json!({ "id": id })).unwrap()["state"], "revoked");
    f.user.set(2);
    assert!(f.call(id::id_get, json!({})).unwrap()["identity"]["profile"].is_null(), "only the owner reads the profile");
}

#[test]
fn a_policy_can_pay_only_proven_wallets() {
    let f = fake();
    f.now.set(1_800_000_000);
    f.put(maps::SANCTIONS, "current", br#"{"version":"ofac-3","addresses":[]}"#).unwrap();
    // a vendor proves its wallet in its own account
    f.user.set(2);
    prove_wallet(&f, 7).unwrap();
    let (proven, _) = sign_as(7, "");
    let (unproven, _) = sign_as(8, "");
    f.user.set(1);
    let mut rules = json!({ "allowlist": [proven, unproven, "acme"], "limits": { "USDC": { "approve_above": 1000, "deny_above": 5000, "daily_max": 9000 } }, "verified_wallets_only": true });
    f.policy(0, rules.clone()).unwrap();
    assert_eq!(verdict(&f.pay("id-pay-1", &proven, 10)), ("allowed", "within_policy"));
    assert_eq!(verdict(&f.pay("id-pay-2", &unproven, 10)), ("denied", "unverified_counterparty"));
    assert_eq!(verdict(&f.pay("id-pay-3", "acme", 10)), ("denied", "unverified_counterparty"), "a name cannot be proven");
    rules["verified_wallets_only"] = json!(false);
    f.policy(1, rules).unwrap();
    assert_eq!(verdict(&f.pay("id-pay-4", &unproven, 10)), ("allowed", "within_policy"));
}

#[test]
fn documents_are_kept_sealed_for_their_owner_only() {
    let f = fake();
    let put = |v: Value| f.call(docs::doc_put, v);
    let text = "Kontrak kerja Rina Kusuma, gaji 12.000.000";
    let d = put(json!({ "name": "  Kontrak   Rina ", "source": "pdf", "text": text })).unwrap()["doc"].clone();
    assert_eq!(d["name"], "Kontrak Rina");
    assert_eq!(d["version"], 1);
    let id = d["id"].as_str().unwrap().to_string();
    assert_eq!(f.call(docs::doc_get, json!({ "id": id })).unwrap()["text"], text);
    let list = f.call(docs::doc_list, json!({})).unwrap();
    assert_eq!(list["docs"].as_array().unwrap().len(), 1);
    assert!(list["docs"][0].get("text").is_none(), "the list has no texts");

    // an edit needs the version it was read at
    assert!(put(json!({ "id": id, "base_version": 0, "name": "x", "source": "paste", "text": "new" })).unwrap_err().contains("doc_changed"));
    let e = put(json!({ "id": id, "base_version": 1, "name": "Kontrak", "source": "paste", "text": "baru" })).unwrap();
    assert_eq!(e["doc"]["version"], 2);
    assert_eq!(e["doc"]["created_at"], d["created_at"]);

    assert!(put(json!({ "name": "x", "source": "exe", "text": "a" })).unwrap_err().contains("invalid_input"));
    assert!(put(json!({ "name": "x", "source": "text", "text": "  " })).unwrap_err().contains("invalid_input"));
    assert!(put(json!({ "name": "x", "source": "text", "text": "a".repeat(32 * 1024 + 1) })).unwrap_err().contains("too_large"));
    assert!(put(json!({ "name": "big", "source": "text", "text": "a".repeat(32 * 1024) })).is_ok(), "exactly 32 KiB fits");

    // an agent and another person get nothing
    f.agent.set(true);
    assert!(f.call(docs::doc_list, json!({})).unwrap_err().contains("owner_only"));
    assert!(f.call(docs::doc_get, json!({ "id": id })).unwrap_err().contains("owner_only"));
    f.agent.set(false);
    f.user.set(2);
    assert!(f.call(docs::doc_get, json!({ "id": id })).unwrap_err().contains("not_found"));
    assert_eq!(f.call(docs::doc_list, json!({})).unwrap()["docs"], json!([]));
    f.user.set(1);

    assert!(!f.logs.borrow().join("\n").contains("Rina"), "never in a log");
    assert_eq!(f.call(docs::doc_delete, json!({ "id": id })).unwrap()["deleted"], id);
    assert!(f.call(docs::doc_get, json!({ "id": id })).unwrap_err().contains("not_found"));
    assert!(!f.stored().contains("baru"), "the text is gone");
    assert!(f.call(docs::doc_delete, json!({ "id": id })).unwrap_err().contains("not_found"));

    for i in 0..49 {
        put(json!({ "name": format!("d{i}"), "source": "text", "text": "x" })).unwrap();
    }
    assert!(put(json!({ "name": "one more", "source": "text", "text": "x" })).unwrap_err().contains("too_many_docs"));
}

#[test]
fn each_trial_user_gets_an_agent_of_their_own_that_reaches_only_them() {
    let f = fake();
    let (a1, a2) = (hex(0x31), hex(0x32));
    f.user.set(SPONSOR);
    let give = |user: &str| f.call(core::user_agent, json!({ "user": user }));
    assert!(give(ANA).unwrap_err().contains("not_sponsor"), "no sponsor is set yet");
    f.put(maps::CONFIG, "sponsor", format!(r#"{{"did":"did:t3n:{}"}}"#, hex(SPONSOR)).as_bytes()).unwrap();
    assert_eq!(give(ANA).unwrap()["agent"], Value::Null, "no pool yet");
    f.put(maps::CONFIG, "agent-pool", format!(r#"{{"dids":["did:t3n:{a1}","did:t3n:{a2}"]}}"#).as_bytes()).unwrap();

    let ana = give(ANA).unwrap()["agent"].as_str().unwrap().to_string();
    assert_eq!(give(ANA).unwrap()["agent"], ana.as_str(), "the same agent every time");
    let budi = give(BUDI).unwrap()["agent"].as_str().unwrap().to_string();
    assert_ne!(ana, budi, "one agent, one user");
    assert_eq!(give("c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3").unwrap()["agent"], Value::Null, "the pool is used up");
    assert!(give("A1").unwrap_err().contains("invalid_input"));

    // Ana's agent acts for Ana, as itself, and for no one else
    let byte = |did: &str| u8::from_str_radix(&did[did.len() - 2..], 16).unwrap();
    f.user.set(byte(&ana));
    let set = |user: &str| f.via(policy_set, json!({ "for_user": user, "base_version": 0, "rules": rules() }));
    assert_eq!(set(ANA).unwrap()["policy"]["version"], 1);
    assert!(set(BUDI).unwrap_err().contains("not_sponsor"), "not for another user");
    assert!(f.call(core::user_agent, json!({ "user": ANA })).unwrap_err().contains("not_sponsor"), "and it hands out no agents");
    f.agent.set(true);
    assert!(f.via(policy_get, json!({ "for_user": ANA })).unwrap_err().contains("not_sponsor"), "nor through someone's grant");
    f.agent.set(false);

    // the data is the same user's whichever key carried the call
    f.user.set(SPONSOR);
    assert_eq!(f.via(policy_get, json!({ "for_user": ANA })).unwrap()["policy"]["version"], 1);
}

const TREASURY: &str = "0x2222222222222222222222222222222222222222";
const BOSS: &str = "0x3333333333333333333333333333333333333333";
const TX2: &str = "0x00000000000000000000000000000000000000000000000000000000000000b2";
const TX3: &str = "0x00000000000000000000000000000000000000000000000000000000000000b3";
const TX4: &str = "0x00000000000000000000000000000000000000000000000000000000000000b4";

/// The chain, answering every transaction with one USDC transfer: `tx` hash -> (from, to, amount in token units).
fn chain_of(txs: Vec<(&'static str, &'static str, &'static str, u128)>) -> Post {
    let word = |a: &str| format!("0x{:0>64}", &a[2..]);
    Box::new(move |b| {
        let result = match b["method"].as_str().unwrap() {
            "eth_getTransactionReceipt" => {
                let hash = b["params"][0].as_str().unwrap();
                match txs.iter().find(|t| t.0 == hash) {
                    None => Value::Null,
                    Some((_, from, to, amount)) => {
                        let mut r: Value = serde_json::from_str(include_str!("fixtures/usdc-receipt.json")).unwrap();
                        r["logs"][1]["topics"][1] = json!(word(from));
                        r["logs"][1]["topics"][2] = json!(word(to));
                        r["logs"][1]["data"] = json!(format!("0x{amount:064x}"));
                        r
                    }
                }
            }
            "eth_getBlockByNumber" => json!({ "timestamp": format!("0x{BLOCK_TIME:x}") }),
            m => panic!("unexpected {m}"),
        };
        Ok((200, json!({ "jsonrpc": "2.0", "id": 1, "result": result }).to_string().into_bytes()))
    })
}

#[test]
fn a_card_spends_within_its_rules_and_is_paid_only_when_the_chain_shows_it() {
    let mut f = fake();
    f.post = chain_of(vec![
        (TX, PAYER, TREASURY, 1_000_000_000), // 1000 USDC in
        (TX2, TREASURY, SHOP, 120_000_000),   // 120 USDC to the shop
        (TX3, TREASURY, BOSS, 100_000_000),   // 100 USDC back out
        (TX4, PAYER, SHOP, 30_000_000),       // someone else pays the shop
    ]);
    f.now.set(BLOCK_TIME - 600);
    let card = |v: Value| f.call(cards::card_set, v);
    assert!(card(json!({ "name": "Ads", "budget_minor": 1 })).unwrap_err().contains("no_card_account"));
    assert!(f.call(cards::card_program_set, json!({ "treasury": "0x12" })).unwrap_err().contains("invalid_input"));
    f.call(cards::card_program_set, json!({ "treasury": TREASURY })).unwrap();
    assert!(card(json!({ "name": "Ads", "budget_minor": 50_000 })).unwrap_err().contains("over_unallocated"), "only money that is there");

    // money in, as the chain shows it, once
    let confirm = |v: Value| f.call(cards::card_confirm, v);
    assert_eq!(confirm(json!({ "kind": "deposit", "tx": TX2 })).unwrap()["code"], "no_transfer_to_recipient");
    let dep = confirm(json!({ "kind": "deposit", "tx": TX })).unwrap();
    assert_eq!(dep["movement"]["status"], "counted", "{dep}");
    assert_eq!(dep["program"]["balance_minor"], 100_000);
    assert!(confirm(json!({ "kind": "deposit", "tx": TX })).unwrap_err().contains("tx_already_used"));

    let shop = json!([{ "address": SHOP.to_uppercase().replace("0X", "0x"), "name": "Ad network" }]);
    let ads = card(json!({ "name": "Ads", "holder": "Rina", "budget_minor": 60_000, "merchants": shop, "categories": ["ads"],
        "limits": { "per_spend_max": 20_000, "daily_max": 30_000, "approve_above": 15_000 } }))
    .unwrap();
    let id = ads["card"]["id"].as_str().unwrap().to_string();
    assert_eq!(ads["program"]["unallocated_minor"], 40_000);
    assert!(card(json!({ "name": "Big", "budget_minor": 50_000 })).unwrap_err().contains("over_unallocated"));

    let spend = |rid: &str, to: &str, amount: u64, cat: &str| {
        f.call(cards::card_spend, json!({ "request_id": rid, "card": id, "merchant": to, "amount_minor": amount, "category": cat })).unwrap()["spend"].clone()
    };
    assert_eq!(spend("spend-0001", BOSS, 100, "ads")["reason"], "merchant_not_allowed");
    assert_eq!(spend("spend-0002", SHOP, 100, "travel")["reason"], "category_not_allowed");
    assert_eq!(spend("spend-0003", SHOP, 25_000, "ads")["reason"], "over_per_spend");
    let held = spend("spend-0004", SHOP, 11_000, "ads");
    assert_eq!((held["status"].as_str(), held["merchant_name"].as_str()), (Some("authorized"), Some("Ad network")));
    let big = spend("spend-0005", SHOP, 16_000, "ads");
    assert_eq!(big["status"], "pending_approval");
    assert_eq!(spend("spend-0006", SHOP, 5_000, "ads")["reason"], "over_daily", "11000 + 16000 held today");
    assert_eq!(spend("spend-0004", SHOP, 11_000, "ads")["status"], "authorized", "the same request again");

    // the owner declines the big one, which frees the day's limit
    let resolve = |sp: &str, action: &str| f.call(cards::card_resolve, json!({ "spend": sp, "action": action }));
    assert_eq!(resolve("spend-0005", "decline").unwrap()["spend"]["status"], "declined");
    assert!(resolve("spend-0005", "approve").unwrap_err().contains("not_open"));

    // paid only by the card account, for the exact amount
    let settle = |tx: &str| confirm(json!({ "kind": "settle", "spend": "spend-0004", "tx": tx })).unwrap();
    assert_eq!(settle(TX4)["code"], "not_from_card_account");
    assert_eq!(settle(TX2)["code"], "wrong_amount", "120 USDC paid for a 110 USDC spend is not it");
    f.call(cards::card_resolve, json!({ "spend": "spend-0004", "action": "void" })).unwrap();
    let exact = spend("spend-0007", SHOP, 12_000, "ads");
    assert_eq!(exact["status"], "authorized");
    let paid = confirm(json!({ "kind": "settle", "spend": "spend-0007", "tx": TX2 })).unwrap();
    assert_eq!(paid["spend"]["status"], "settled", "{paid}");
    assert_eq!(paid["spend"]["settlement"]["from"], TREASURY);
    assert_eq!(paid["program"]["balance_minor"], 88_000);
    assert!(confirm(json!({ "kind": "settle", "spend": "spend-0007", "tx": TX2 })).unwrap_err().contains("tx_already_used"));

    // the expense gets its notes
    let noted = f.call(cards::card_resolve, json!({ "spend": "spend-0007", "action": "note", "memo": "Launch campaign", "receipt_doc": "doc-1" })).unwrap();
    assert_eq!(noted["spend"]["memo"], "Launch campaign");

    // money out, from the card account only
    assert!(confirm(json!({ "kind": "withdrawal", "tx": TX3 })).unwrap_err().contains("invalid_input"), "needs where it went");
    let out = confirm(json!({ "kind": "withdrawal", "tx": TX3, "to": BOSS })).unwrap();
    assert_eq!(out["program"]["balance_minor"], 78_000, "{out}");
    assert_eq!(out["program"]["unallocated_minor"], 30_000);

    // a card's budget cannot go below what it used, and closing gives the rest back
    assert!(card(json!({ "id": id, "name": "Ads", "budget_minor": 5_000 })).unwrap_err().contains("below_used"));
    let closed = card(json!({ "id": id, "name": "Ads", "budget_minor": 60_000, "status": "closed" })).unwrap();
    assert_eq!(closed["card"]["budget_minor"], 12_000);
    assert_eq!(closed["program"]["unallocated_minor"], 100_000 - 10_000 - 12_000);
    assert!(card(json!({ "id": id, "name": "Ads", "budget_minor": 1 })).unwrap_err().contains("card_closed"));

    let list = f.call(cards::card_spends, json!({})).unwrap();
    assert_eq!(list["spends"].as_array().unwrap().len(), 7);
    assert_eq!(list["spends"][0]["id"], "spend-0007", "newest first");
    assert_eq!(list["movements"].as_array().unwrap().len(), 2);
    let history = f.call(audit::history, json!({ "limit": 50 })).unwrap();
    let actions: Vec<&str> = history["entries"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    for a in ["card_program", "card_deposit", "card_set", "card_spend", "card_resolve", "card_settle", "card_withdrawal"] {
        assert!(actions.contains(&a), "{a} is in the history");
    }
}

#[test]
fn an_agent_spends_only_on_its_own_card_and_cannot_pay_or_change_it() {
    let mut f = fake();
    f.post = chain_of(vec![(TX, PAYER, TREASURY, 500_000_000)]);
    f.now.set(BLOCK_TIME - 600);
    f.call(cards::card_program_set, json!({ "treasury": TREASURY })).unwrap();
    f.call(cards::card_confirm, json!({ "kind": "deposit", "tx": TX })).unwrap();
    let agent = format!("did:t3n:{}", "aa".repeat(20));
    let bot = f.call(cards::card_set, json!({ "name": "Bot", "agent": agent, "budget_minor": 10_000, "limits": { "approve_above": 5_000 } })).unwrap();
    let other = f.call(cards::card_set, json!({ "name": "Team", "budget_minor": 10_000 })).unwrap();
    let (bot, other) = (bot["card"]["id"].as_str().unwrap().to_string(), other["card"]["id"].as_str().unwrap().to_string());

    f.agent.set(true);
    let seen = f.call(cards::card_get, json!({})).unwrap();
    assert_eq!(seen["cards"].as_array().unwrap().len(), 1, "only its own card");
    assert!(seen.get("program").is_none());
    let ask =
        |card: &str, rid: &str, amount: u64| f.call(cards::card_spend, json!({ "request_id": rid, "card": card, "merchant": SHOP, "amount_minor": amount }));
    assert!(ask(&other, "agent-0001", 100).unwrap_err().contains("not_your_card"));
    assert_eq!(ask(&bot, "agent-0002", 4_000).unwrap()["spend"]["status"], "authorized");
    let waits = ask(&bot, "agent-0003", 6_000).unwrap();
    assert_eq!(waits["spend"]["status"], "pending_approval");
    assert_eq!(waits["spend"]["agent"], agent);
    assert_eq!(ask(&bot, "agent-0004", 1_000).unwrap()["spend"]["reason"], "over_budget");
    assert!(f.call(cards::card_resolve, json!({ "spend": "agent-0003", "action": "approve" })).unwrap_err().contains("owner_only"));
    assert!(f.call(cards::card_confirm, json!({ "kind": "settle", "spend": "agent-0002", "tx": TX })).unwrap_err().contains("owner_only"));
    assert!(f.call(cards::card_set, json!({ "id": bot, "name": "Bot", "budget_minor": 99_000 })).unwrap_err().contains("owner_only"));
    let mine = f.call(cards::card_spends, json!({})).unwrap();
    assert_eq!(mine["spends"].as_array().unwrap().len(), 3);
    assert_eq!(mine["movements"].as_array().unwrap().len(), 0);

    f.agent.set(false);
    // a frozen card declines, and the owner sees it
    f.call(cards::card_set, json!({ "id": bot, "name": "Bot", "agent": agent, "budget_minor": 10_000, "status": "frozen" })).unwrap();
    f.agent.set(true);
    assert_eq!(ask(&bot, "agent-0005", 100).unwrap()["spend"]["reason"], "card_frozen");
    f.agent.set(false);
    assert_eq!(f.call(cards::card_spends, json!({ "status": "declined" })).unwrap()["spends"].as_array().unwrap().len(), 2);
    // a card with held spends cannot close
    assert!(f.call(cards::card_set, json!({ "id": bot, "name": "Bot", "budget_minor": 10_000, "status": "closed" })).unwrap_err().contains("card_in_use"));
    // nor can the card account move while it holds money
    assert!(f.call(cards::card_program_set, json!({ "treasury": BOSS })).unwrap_err().contains("account_in_use"));
}

#[test]
fn a_sanctioned_merchant_is_declined_and_a_deposit_from_the_card_account_does_not_count() {
    let mut f = fake();
    f.put(maps::SANCTIONS, "current", format!(r#"{{"version":"ofac-2","addresses":["{SHOP}"]}}"#).as_bytes()).unwrap();
    f.post = chain_of(vec![(TX, PAYER, TREASURY, 100_000_000), (TX2, TREASURY, TREASURY, 50_000_000)]);
    f.now.set(BLOCK_TIME - 600);
    f.call(cards::card_program_set, json!({ "treasury": TREASURY })).unwrap();
    let own = f.call(cards::card_confirm, json!({ "kind": "deposit", "tx": TX2 })).unwrap();
    assert_eq!((own["movement"]["status"].as_str(), own["movement"]["reason"].as_str()), (Some("outside_terms"), Some("from_card_account")));
    assert_eq!(own["program"]["balance_minor"], 0);
    f.call(cards::card_confirm, json!({ "kind": "deposit", "tx": TX })).unwrap();
    let id = f.call(cards::card_set, json!({ "name": "Any", "budget_minor": 5_000 })).unwrap()["card"]["id"].as_str().unwrap().to_string();
    let sp = f.call(cards::card_spend, json!({ "request_id": "sanction-01", "card": id, "merchant": SHOP, "amount_minor": 100 })).unwrap();
    assert_eq!(sp["spend"]["reason"], "sanctioned_merchant");
    assert_eq!(sp["spend"]["screening_version"], "ofac-2");
}
