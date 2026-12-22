//! `z:<tenant>:thrue-gateway`: redacts finance data and secrets inside the enclave before a model sees them, scans code
//! for leaked secrets, and decides on proposed payments. See `docs/system-design.md`.

pub mod ai_guard;
pub mod audit;
pub mod core;
pub mod detect;
pub mod ops_guard;
pub mod sec_guard;

#[cfg(all(target_arch = "wasm32", feature = "component"))]
mod guest {
    use crate::core::Host;
    use crate::{ai_guard, audit, ops_guard, sec_guard};

    wit_bindgen::generate!({
        world: "thrue-gateway",
        path: "wit",
        generate_all,
    });

    use exports::z::thrue_gateway::contracts::{GenericInput, Guest};
    use host::interfaces::{http, kv_store, logging};
    use host::tenant::tenant_context;

    struct Node;

    fn full_name(map: &str) -> String {
        format!("z:{}:{map}", hex::encode(tenant_context::tenant_did()))
    }

    impl Host for Node {
        fn tenant(&self) -> Vec<u8> {
            tenant_context::tenant_did()
        }
        fn subject(&self) -> Option<Vec<u8>> {
            tenant_context::calling_user_did()
        }
        fn actor(&self) -> Option<Vec<u8>> {
            tenant_context::authenticated_did()
        }
        fn delegated(&self) -> bool {
            tenant_context::is_delegated()
        }
        fn now(&self) -> u64 {
            tenant_context::cluster_timestamp_secs()
        }
        fn seq(&self) -> u64 {
            tenant_context::seq_no()
        }
        fn get(&self, map: &str, key: &str) -> Result<Option<Vec<u8>>, String> {
            kv_store::get(&full_name(map), key.as_bytes())
        }
        fn put(&self, map: &str, key: &str, value: &[u8]) -> Result<(), String> {
            kv_store::put(&full_name(map), key.as_bytes(), value)
        }
        fn scan(&self, map: &str, start: &str, end: &str, limit: u32) -> Result<Vec<(String, Vec<u8>)>, String> {
            let rows = kv_store::scan(&full_name(map), start.as_bytes(), end.as_bytes(), limit)?;
            rows.into_iter().map(|(k, v)| Ok((String::from_utf8(k).map_err(|_| "key is not text")?, v))).collect()
        }
        fn set_claims_digest(&self, digest: &[u8]) -> Result<(), String> {
            kv_store::set_claims_digest(digest)
        }
        fn post_json(&self, url: &str, bearer: &str, body: Vec<u8>) -> Result<(u16, Vec<u8>), String> {
            let request = http::Request {
                method: http::Verb::Post,
                url: url.to_string(),
                headers: Some(vec![("content-type".to_string(), "application/json".to_string()), ("authorization".to_string(), format!("Bearer {bearer}"))]),
                payload: Some(body),
            };
            http::call(&request).map(|r| (r.code, r.payload))
        }
        fn log(&self, message: &str) {
            let _ = logging::info(message);
        }
    }

    struct Component;

    impl Guest for Component {
        fn safe_llm_call(req: GenericInput) -> Result<Vec<u8>, String> {
            ai_guard::safe_llm_call(&Node, req.input.as_deref())
        }
        fn scan(req: GenericInput) -> Result<Vec<u8>, String> {
            sec_guard::scan_code(&Node, req.input.as_deref())
        }
        fn policy_get(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::policy_get(&Node, req.input.as_deref())
        }
        fn policy_set(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::policy_set(&Node, req.input.as_deref())
        }
        fn guard_action(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::guard_action(&Node, req.input.as_deref())
        }
        fn resolve_action(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::resolve_action(&Node, req.input.as_deref())
        }
        fn decisions(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::decisions(&Node, req.input.as_deref())
        }
        fn schedule_set(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::schedule::schedule_set(&Node, req.input.as_deref())
        }
        fn schedule_list(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::schedule::schedule_list(&Node, req.input.as_deref())
        }
        fn schedule_delete(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::schedule::schedule_delete(&Node, req.input.as_deref())
        }
        fn run_due(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::schedule::run_due(&Node, req.input.as_deref())
        }
        fn history(req: GenericInput) -> Result<Vec<u8>, String> {
            audit::history(&Node, req.input.as_deref())
        }
        fn stats(req: GenericInput) -> Result<Vec<u8>, String> {
            audit::stats(&Node, req.input.as_deref())
        }
    }

    export!(Component);
}
