# CONTEXT.md — T3 Build+Scale Agent Micro Grant

Working reference for planning and building. Written from the grant brief, public research, and learnings from `thia-term` (previous T3 project). Items marked **[UNVERIFIED]** have not been confirmed against the T3 docs or SDK.

---

## 1. The grant in one paragraph

Terminal 3 Build+Scale Agent Micro Grant (hosted on DoraHacks). Terminal 3 wants trusted agents that solve a real problem and already show early, real adoption. Builders use the T3 Developer Platform (Agent Developer Kit, "ADK") so AI can work with sensitive and private information without exposing it. This is a **traction grant, not a normal hackathon**: users matter more than the idea.

Timeline is intentionally left out of this file.

### What builders get
- Top 2 builders share a US$1,800 cash micro-grant pool.
- T3 credits consumed during the period are covered by Terminal 3, with more credits for projects that scale afterward.
- Top teams may be referred to Google Cloud for a possible $100,000+ GCP credits startup program.
- Listing in T3's Agent Directory, plus exclusive events with institutions and enterprises.
- Dedicated T3 support for technical and co-marketing help.

### Scoring
| Weight | Criterion | How it is measured |
|---|---|---|
| 80% | **Traction** | Credits consumed across unique DIDs, plus a submitted user dashboard / analytics or other proof |
| 20% | **Visibility** | Following T3 on X, being active in the T3 developer Telegram group, impressions and engagement of content about the solution (tag @terminal3io) |

### FAQ answers that shape the build
- Building with AI is allowed, but do not just submit AI-generated code without real execution for user adoption.
- Existing projects are allowed. Success depends on how well the T3 SDK is integrated for the existing user base.
- Meant for people building real products, ideally to scale into a company.
- Not for bounty hunters or spam projects built with AI.

### Submission requirements
- GitHub / GitLab / Bitbucket link (required)
- Demo video (required)
- Tags: ai, governance, trust, security, privacy, enterprise, agent, agentic
- Platform technology listed: Rust, WASM, JavaScript

---

## 2. What T3 is and how it works

**Problem it answers:** agents need access to sensitive things (keys, personal data), but you cannot trust the server operator not to look. T3 uses hardware-enforced confidentiality (Intel TDX TEE) instead of policy promises.

### Building blocks
1. **TEE contract**: logic written in Rust, compiled to WASM (`wasm32-wasip2`), registered on the T3N network, runs inside the enclave.
2. **Host interfaces** (a contract only gets what it imports in `world.wit`): `kv-store` (get, put, delete, scan), `http` (call), `logging`, `tenant-context`. Others seen in public projects: `agent-auth`, `user-profile`, `did-registry`, `agent-registry`, `signing`, `vp` (SD-JWT/OID4VP), `http-with-placeholders`.
3. **Sealed KV maps**: a map can be private so only the contract reads it. Secrets such as API keys are written through the control plane and can only be read from inside the enclave.
4. **Scoped agent grants (agent-auth)**: the data owner signs a grant that lets the agent run only specific functions and call only specific hosts. The host enforces it; out-of-scope calls fail (for example `host/agent-auth.unauthorized_function`, `host/http.egress_denied`).
5. **DIDs**: identity for both humans and agents (`did:t3n:...`).
6. **Selective disclosure / placeholders**: the enclave can disclose only a minimal answer, and `http-with-placeholders` can inject PII host-side so raw PII never enters WASM memory.
7. **Audit logs**: entries can be stored in the enclave KV store / ledger.
8. **Credits**: usage consumes credits; test credits are claimed self-serve (no approval) via the T3 claim page.

### Typical flow
Client SDK (`@terminal3/t3n-sdk`) opens an encrypted session to a T3N node, calls a contract function, the contract may call an external API using a sealed secret, and returns a result. Example pattern (weather agent): `setEnvironment("testnet")` → `T3nClient` handshake/auth → register WASM contract → create private `secrets` map → seed key via `map-entry-set` (control plane) → set `agent-auth-update` grant (functions + allowedHosts) → `executeAndDecode`.

### Known constraints / lessons
- T3N HTTP host sends **JSON bodies only** and sets `content-type: application/json`; form-encoded endpoints (for example Stripe) cannot receive a body (Glovebox finding).
- Measured testnet cost signal (Glovebox): ~150 credits/call that goes out, ~80 refused, ~110 list; a session call needs 10,000 credits available. **[UNVERIFIED for our workload]**.
- Per-tenant vault is required for secret-holding designs: a tenant owner can read their own private maps via control plane; shared-vault designs are unsafe (Glovebox finding).
- Enclave limits on compute, memory, input size: **[UNVERIFIED]**.
- Whether a Rust parser (for example for Solidity or JS) compiles and runs under `wasm32-wasip2` in the enclave: **[UNVERIFIED]**.
- Setup: `npm install @terminal3/t3n-sdk tsx`, `setEnvironment("testnet")`, `T3N_API_KEY` exported in the shell (do not write it to a file).

---

## 3. Existing projects to avoid duplicating

| Project | What it does |
|---|---|
| Glovebox | MCP server that seals API keys in a T3N enclave, binds each to one host; Claude Code, Cursor, Codex call APIs through one tool without holding the key. **The "key vault for agents" idea is taken.** |
| Proofly | Verifies compliance (age, KYC, jurisdiction) in the enclave and discloses only a signed yes/no |
| TrialMatch | Confidential patient-to-clinical-trial matching |
| Trade escrow agent | Trade rules and payment resolution inside the TEE |
| Weather agent (DEV post) | Tutorial: API key never leaves the enclave |
| Thia-Term (our prior project) | Payment infra (invoice/payroll/agent payments) with T3N TEE contracts, DID auth, compliance checks, cross-tenant verify. Web-first (Next.js). Reuse its SDK wiring patterns, not its product scope. |

---

## 4. Direction chosen

**Thrue-Term — a finance-secure AI gateway / security layer (TEE-enforced), adapted from thia-term's finance+T3 DNA.** Traction is 80% of the score, so the plan is **one focused wedge first**, then grow into a fuller layer.

### Product concept (one line)
A T3-enforced gateway that sits between a user/agent and LLM/AI APIs, so sensitive finance data and secrets are protected, risky actions can be policy-checked, and everything is auditable.

### Combined modules (one product, phased)
1. **Finance-secure layer (adapt thia-term)** — finance data/action protection: rules for account/IBAN/card numbers, amounts/salary, counterparties, limits/allowlists; sealed secrets; DID-based identity; audit log; later payment/action guard.
2. **LLM / AI model API gateway** — prompt/input goes to enclave → detect & redact sensitive fields (placeholders) → enclave calls LLM API via host `http` (JSON, fits provider APIs) → restore real values in response → return + audit. LLM API key sealed in enclave. Value is *content protection*, not only key storage.
3. **Security code (pre-check)** — lightweight scan of code/snippets before they go to an LLM/commit: detect leaked secrets (API/private keys, seeds, tokens) and basic risky patterns in payment/smart-contract code (finance-focused). SAST/secrets/deps fit enclave; DAST deferred.

### MVP scope (start here for traction)
**MVP = module 2 + module 3-lite in one flow** (finance LLM gateway with secret/redaction pre-check):
- Input: finance text or code snippet.
- Enclave: detect/redact finance PII + secrets → call LLM (JSON) → restore placeholders → return answer + redaction summary + audit entry.
- Policies/rules (first pass, deterministic): IBAN/account/card numbers, amounts, emails/phones, obvious secrets/tokens/private-key markers; finance-aware presets.
- Output: safe answer + what was redacted + auditable record.
- Phase 2: module 1 action/payment guard (reuse thia-term rule/approval flow) for risky agent actions that touch funds.

### Out of scope (initially)
- "100% secure" / perfect PII detection claims (position as a safeguard, not a guarantee).
- All document types/domains and full enterprise DLP/compliance certification.
- DAST / probing third-party sites (if ever added, require domain ownership verification).
- Duplicating Glovebox (generic key vault). The differentiator is content redaction + policy + audit for finance/LLM/code flows.

### Implementation / distribution (low-friction for traction)
- **Core enforcement in T3**: Rust/WASM contract in enclave (redact/restore, policy, grants, audit, sealed KV). TEE is the security boundary; prompts/skills do not enforce security.
- **Delivery**:
  - **Web app** (Next.js, reuse thia-term SDK wiring patterns) for paste/upload flow, onboarding, and public traction/usage dashboard (unique DIDs, calls/credits).
  - **MCP server / CLI via `npx`** for dev/agent users (`safe_llm_call` / scan tool) so it plugs into Claude Code/Cursor/Codex workflows.
  - SDK/API later for fintech app integration (higher friction).
- **Not a "skill" as the product**: a skill is only instructions; it can be a companion, not the enforcement layer.

### Shortlisted wedge ideas (kept for reference)
- **Idea B — Private code security scanner (SAST + secrets)**: enclave redacts secrets, rule-based checks (+ optional LLM), findings mapped to lines. Parser/WASM support **[UNVERIFIED]**.
- **Idea C — Agent action approval guard**: risky actions need rules/approval, enclave signs/rejects, logged, revocable.
- **Idea D — Privacy LLM gateway**: redact before LLM, restore after; reverse mode redacts tool/API responses before LLM.
- **Idea E — Finance security angle**: apply B/C/D to finance code, wallets, and documents; start on testnet.

### Honest limits of the layer
- Only traffic routed through the enclave is protected. App code outside it can still have bugs.
- Once data leaves the enclave to an LLM provider, enclave protection ends. Redaction must happen first, and only what is detected gets redacted.
- Trust moves to the TEE hardware and the T3 network; it does not disappear.

---

## 5. Strategy for the scoring

- **Traction (80%)**: choose the wedge for which real users can be brought in within days. Track unique DIDs and credit usage from day one, and build a simple public dashboard as proof.
- **Visibility (20%)**: follow @terminal3io on X, stay active in the developer Telegram group (@terminal3developer, https://t.me/terminal3developer), post build-in-public content and tag @terminal3io.
- Avoid ideas that many entrants will pick by default; execution and audience matter more than novelty.

---

## 6. Open questions to resolve before building

1. Does the enclave support a code parser / needed libs under `wasm32-wasip2`, and what are its size and compute limits?
2. Can the enclave handle typical prompt + finance document/code snippet sizes for the gateway?
3. Which entry channel gets real users fastest: web paste/upload UI vs MCP/npx for dev agents?
4. Is an LLM gateway / response-side redaction already built by another entrant?
5. How are credits per call priced for our flow, and how many unique DIDs are realistic?
6. Which LLM provider/API to call first (JSON-compatible) and how to seal its key per-tenant safely?

---

## 7. Sources

- Grant page: https://dorahacks.io/hackathon/t3-build-scale-grant
- T3 docs index (llms.txt): https://raw.githubusercontent.com/api-evangelist/terminal-3/refs/heads/main/llms/terminal-3-llms.txt
- Confidential agent walkthrough: https://dev.to/harishkotra/building-a-confidential-ai-agent-on-terminal-3-weather-agent-inside-a-tdx-enclave-2llk
- Proofly: https://github.com/edycutjong/proofly
- TrialMatch: https://github.com/AlphaTechini/Patient-Matching
- Glovebox: https://lobehub.com/mcp/codeswithroh-glovebox
- Sandbox and claim info: https://raw.githubusercontent.com/api-evangelist/terminal-3/refs/heads/main/sandbox/terminal-3-sandbox.yml
- Thia-Term (local reference): `/Users/em/Downloads/thia-term-main.zip`
