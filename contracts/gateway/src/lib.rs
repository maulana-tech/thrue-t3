//! `z:<tenant>:thrue-gateway`: redacts finance data and secrets inside the enclave before a model sees them, scans code
//! for leaked secrets, and decides on proposed payments. See `docs/system-design.md`.

pub mod ai_guard;
pub mod audit;
pub mod cards;
pub mod core;
pub mod detect;
pub mod docs;
pub mod id;
pub mod ops_guard;
pub mod pay;
pub mod sec_guard;

#[cfg(all(target_arch = "wasm32", feature = "component"))]
mod guest {
    use crate::core::Host;
    use crate::{ai_guard, audit, cards, core, docs, id, ops_guard, pay, sec_guard};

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
            core::with_user(&Node, req.input.as_deref(), |h, i| ai_guard::safe_llm_call(h, i))
        }
        fn safe_chat(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ai_guard::safe_chat(h, i))
        }
        fn terms_get(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ai_guard::terms_get(h, i))
        }
        fn terms_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ai_guard::terms_set(h, i))
        }
        fn doc_list(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| docs::doc_list(h, i))
        }
        fn doc_get(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| docs::doc_get(h, i))
        }
        fn doc_put(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| docs::doc_put(h, i))
        }
        fn doc_delete(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| docs::doc_delete(h, i))
        }
        fn scan(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| sec_guard::scan_code(h, i))
        }
        fn policy_get(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::policy_get(h, i))
        }
        fn policy_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::policy_set(h, i))
        }
        fn guard_action(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::guard_action(h, i))
        }
        fn resolve_action(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::resolve_action(h, i))
        }
        fn decisions(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::decisions(h, i))
        }
        fn schedule_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::schedule::schedule_set(h, i))
        }
        fn schedule_list(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::schedule::schedule_list(h, i))
        }
        fn schedule_delete(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::schedule::schedule_delete(h, i))
        }
        fn run_due(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| ops_guard::schedule::run_due(h, i))
        }
        fn link_create(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::link_create(h, i))
        }
        fn link_list(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::link_list(h, i))
        }
        fn link_close(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::link_close(h, i))
        }
        fn link_payments(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::link_payments(h, i))
        }
        fn payout_confirm(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::payout_confirm(h, i))
        }
        fn payouts(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| pay::payouts(h, i))
        }
        fn id_get(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_get(h, i))
        }
        fn id_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_set(h, i))
        }
        fn id_wallet_add(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_wallet_add(h, i))
        }
        fn id_wallet_remove(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_wallet_remove(h, i))
        }
        fn id_prove(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_prove(h, i))
        }
        fn id_proofs(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_proofs(h, i))
        }
        fn id_revoke(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| id::id_revoke(h, i))
        }
        // public: the proof id is what its owner shares
        fn id_verify(req: GenericInput) -> Result<Vec<u8>, String> {
            id::id_verify(&Node, req.input.as_deref())
        }
        // public: the code is what the owner shares, and the chain decides what was paid
        fn link_get(req: GenericInput) -> Result<Vec<u8>, String> {
            pay::link_get(&Node, req.input.as_deref())
        }
        fn link_pay(req: GenericInput) -> Result<Vec<u8>, String> {
            pay::link_pay(&Node, req.input.as_deref())
        }
        fn due_users(req: GenericInput) -> Result<Vec<u8>, String> {
            ops_guard::schedule::due_users(&Node, req.input.as_deref())
        }
        fn card_get(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_get(h, i))
        }
        fn card_program_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_program_set(h, i))
        }
        fn card_set(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_set(h, i))
        }
        fn card_spend(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_spend(h, i))
        }
        fn card_resolve(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_resolve(h, i))
        }
        fn card_confirm(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_confirm(h, i))
        }
        fn card_spends(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| cards::card_spends(h, i))
        }
        fn history(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| audit::history(h, i))
        }
        fn user_agent(req: GenericInput) -> Result<Vec<u8>, String> {
            core::user_agent(&Node, req.input.as_deref())
        }
        fn stats(req: GenericInput) -> Result<Vec<u8>, String> {
            core::with_user(&Node, req.input.as_deref(), |h, i| audit::stats(h, i))
        }
    }

    export!(Component);
}
