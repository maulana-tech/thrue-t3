# Thrue-Term — Product Requirements Document (PRD)

| Field | Value |
|---|---|
| Product | **Thrue-Term** — TEE-enforced finance-secure AI gateway & security layer |
| Version | 0.1 (Draft) |
| Date | 2026-12-20 |
| Status | Draft for build planning |
| Source of truth | `idea.md` (grant brief + direction), `thia-term-main/` (pattern reference) |
| Platform | Rust/WASM contracts on T3N, Next.js web, `@terminal3/t3n-sdk` |
| Environment | `testnet` first |

---

## 1. Summary (one paragraph)

Thrue-Term is a confidential gateway that sits between a user/agent and an LLM or AI API. Sensitive finance data and secrets are detected and redacted **inside a T3 TEE enclave** before any outbound call, risky finance actions are policy-checked and auditable, and code/snippets are pre-scanned for leaked secrets and risky patterns. The product is backed by a Rust/WASM contract as the enforcement boundary — never by prompts or client-side code. **All three scopes — Finance & Ops, LLM Gateway, and Security System — are committed deliverables of the same product, implemented in this grant window. They stack as: Finance & Ops (base, inherited from thia-term) → LLM Gateway (confidential bridge between our data and the model) → Security System (encryption + audit wrapper over the whole route).**

One-line positioning: *"Send finance text or code to an LLM without sending the sensitive parts."*

---

## 2. Context & hard constraints (from the grant)

These constraints shape the entire PRD and are non-negotiable:

| Constraint | Implication for product |
|---|---|
| **Traction = 80%** of score (credits across unique DIDs + proof dashboard) | Track unique DIDs and credits from day 1; public usage dashboard is a first-class feature, not an afterthought. |
| **Visibility = 20%** (X, Telegram, tagged content) | Build-in-public artifacts and demo video are part of deliverables. |
| Top 2 share US$1,800; T3 credits covered; possible GCP $100k+ referral | Optimize for real usage volume, not novelty. |
| AI-generated code alone is explicitly discouraged | Real execution + real users must be demonstrable. |
| Existing projects allowed; scoring depends on T3 SDK integration into an existing user base | Reuse thia-term's SDK/wiring patterns rather than inventing new ones. |
| Submission: repo link, demo video, tags (`ai, governance, trust, security, privacy, enterprise, agent, agentic`), platform `Rust, WASM, JavaScript` | Repo structure and demo path must be planned from the start. |

**Trust boundary:** Intel TDX TEE on T3N. The enclave is trusted; the client, the host, and the LLM provider are not. Only traffic routed through the enclave is protected.

---

## 3. Problem statement

Users and agents increasingly paste finance content — emails, invoices, payroll data, wallet addresses, code with embedded keys — into LLM tools. Two things go wrong:

1. **Content leaves the user's control.** Raw PII/secrets enter the model provider's prompt and logs. Key-vault-only products (e.g. Glovebox) protect *credentials*, not *content*.
2. **Finance actions are taken without enforceable policy.** Agents can initiate payments or vendor actions outside allowlists or limits, with weak audit trails.
3. **Secrets leak through code** before it ever reaches a model or a repository; naive scanning lives client-side and can be bypassed.

Existing entrants cover pieces (Proofly = compliance disclosure, TrialMatch = patient matching, Glovebox = key vault). The open wedge is **content-level redaction + finance policy + audit for LLM/code flows, enforced in hardware**.

---

## 4. Goals, success metrics, non-goals

### 4.1 Goals
- **G1** — Implement all three scopes as working features, not options: the Finance & Ops base, the LLM Gateway bridge, and the Security System wrapper.
- **G2** — Enforce protection in a T3 WASM contract; no security decision depends on prompt text or client code.
- **G3** — Make unique-DID usage and credit consumption visible via a public dashboard.
- **G4** — Reuse thia-term's proven T3 patterns (per-tenant KV, sealed secrets, scoped grants, audit KV).
- **G5** — Run all three scopes on the same core (tenant KV, policy engine, audit log) with one trust model.

### 4.2 Success metrics (tied to scoring)
| Metric | Target (MVP window) | Why |
|---|---|---|
| Unique DIDs using the flow | Growing week-over-week | Direct 80% input |
| Credits consumed | Increasing, with headroom ≥ 10,000 per session | Direct 80% input |
| Calls with ≥ 1 redaction | Tracked, demonstrates real value | Proof of protection |
| Redaction accuracy on preset rules | Deterministic, 100% on detected patterns | Trust in safeguard |
| Dashboard visitors / impressions | Tracked | 20% visibility proof |

### 4.3 Non-goals / honest limits
- **NG1** — No claim of "100% secure" or perfect PII detection. Positioned as a *safeguard*, not a guarantee.
- **NG2** — Only detected patterns are redacted; undetected sensitive data can still leave the enclave.
- **NG3** — Once data leaves the enclave toward the LLM provider, TEE protection ends. Redaction must happen first.
- **NG4** — No full enterprise DLP/compliance certification in this phase.
- **NG5** — No DAST / probing third-party sites (would require domain ownership verification).
- **NG6** — Not a generic key vault (Glovebox already covers that). Differentiator is content redaction + policy + audit.
- **NG7** — A "skill" is not the product; instructions cannot enforce security. It may only be a companion.

---

## 5. Users & jobs-to-be-done

| Persona | Job | Primary scope |
|---|---|---|
| Finance / ops user | "Let me ask an LLM about this invoice/payroll text without exposing IBANs, amounts and counterparties." | B (Gateway), A (Ops) |
| Developer / agent builder | "Review my code with an LLM, but strip keys and flag risky payment patterns first." | C (Security), B (Gateway) |
| Agent operator | "Let my agent request a payment, but block anything outside my allowlist/limit and give me a signed receipt." | A (Finance & Ops) |
| Grant evaluator / public | "Show me real, attributable usage." | Dashboard (cross-cutting) |

---

## 6. Scope map — three pillars

```
   Scope C: Security System — encryption + audit wrapper (committed)
   ├─ logs / audit / stored code encrypted at rest, decrypted only in enclave
   ├─ secret + risky-code detection, line-mapped findings
   └─ "no gaps" applies only to the enclave-routed path (see NG1/NG3)
                                 │ wraps
   Scope B: LLM Gateway — confidential bridge (committed)
   ├─ finance data → redact → model → restore → answer
   ├─ sealed LLM key + per-tenant policies + usage metering
   └─ bridges data to the model; does NOT store model weights
                                 │ carries
   Scope A: Finance & Ops — base layer (committed)
   ├─ same finance features as thia-term: data rules, allowlists, limits
   ├─ action/payment guard + approval flow
   └─ DID identity + cross-tenant verify
                                 │
   T3 TEE core: z:{tid}:secrets / policies / audit / allowlist
```

**All three scopes are committed deliverables.** Finance & Ops is the data/action base inherited from thia-term. The LLM Gateway is the confidential bridge that carries that data to a model and back. The Security System wraps the route with detection, encryption and audit. All tenant data is encrypted at rest; **model weights are not stored in Thrue-Term** — the model stays at the provider and only sanitized data crosses the bridge.

---

## 7. Scope A — Finance & Ops *(committed deliverable)*

### A.1 Purpose
**Role in the stack: base layer.** This is the same finance capability as thia-term — finance data, rules, counterparties and action/payment logic — adapted into Thrue-Term's core. Protect finance data and gate finance actions with enforceable, auditable rules, reusing thia-term's finance+T3 DNA. This layer produces the data and decisions that the LLM Gateway carries and the Security System logs and encrypts.

### A.2 Capabilities
1. **Finance data classification** — rules for account/IBAN numbers, card numbers (Luhn check), amounts/salary, counterparties.
2. **Allowlists & limits** — per-tenant counterparty allowlist, per-action thresholds, required approval above limit.
3. **Sealed secrets & DID identity** — tenant-owned private maps; DID-based identity for humans and agents.
4. **Action/payment guard** — risky agent action → evaluate rules → `allow / deny / require-approval` → sign decision → write receipt.
5. **Cross-tenant verify** — counterparty compliance status proof (pattern from thia-term `vendor-verify` / `credential-prover`).
6. **Ops view** — rule configuration, decision history, audit trail.

### A.3 Requirements
| ID | Requirement | Priority |
|---|---|---|
| A-FO-01 | Rules are evaluated **inside the enclave**; client cannot override the decision. | P0 |
| A-FO-02 | Every decision writes an entry to `z:{tid}:audit` with DID, action, decision, rule version, timestamp. | P0 |
| A-FO-03 | Secrets are read only from sealed `z:{tid}:secrets`; never returned to client. | P0 |
| A-FO-04 | Actions above configured limit require an explicit approval grant before signing. | P0 |
| A-FO-05 | Agent grants are scoped via `agent-auth`: specific functions and allowed hosts only; out-of-scope calls fail. | P0 |
| A-FO-06 | Counterparty proof exposes only `status` + DID signature, not raw counterparty documents. | P1 |
| A-FO-07 | Rule sets are versioned in `z:{tid}:policies` so decisions are reproducible. | P0 |

### A.4 User stories
- As a finance ops user, I define a counterparty allowlist so agent payments outside it are denied automatically.
- As a treasury user, payments above amount X require my approval before the agent can sign.
- As an agent, I request a payment and receive a signed decision receipt I can show my operator.

### A.5 Acceptance criteria
- [ ] A denied action produces no signature and no outbound transaction.
- [ ] An approved action produces a signed receipt + audit entry retrievable by `z:{tid}:audit:<ref>`.
- [ ] Rule changes create a new version; old decisions still resolve to their original rule version.
- [ ] Secrets are never present in any API response.

---

## 8. Scope B — LLM Gateway *(integrated core flow)*

### B.1 Purpose
**Role in the stack: confidential bridge.** This is the bridge between our finance data and an external LLM: finance input from Scope A is sanitized inside the enclave, carried to the model, and the answer is restored back to the user. It is also the traction wedge.

It is **not a model store**: Thrue-Term does not hold model weights or swap models. It holds the sealed provider key, per-tenant policies, placeholder state and audit entries — and only sanitized data crosses the bridge.

#### Core idea — a confidential bridge, not a model
The LLM lives outside the enclave; Thrue-Term owns the **path** to it, not the model. The bridge has one job: carry a question from the user to the provider and an answer back, while guaranteeing that no detected sensitive value crosses the boundary in either direction. Everything the bridge needs to do that — detector rules, placeholder map, provider key, audit record — lives in enclave memory or sealed per-tenant KV. Model weights, provider-side logs, and the provider's retention policy remain outside our control.

#### Concepts
| Concept | What it is | Where it lives |
|---|---|---|
| `Sanitizer` | Deterministic detectors + finance presets that find sensitive spans | Enclave memory; rules version in `z:{tid}:policies` |
| `Placeholder` | Token `{{T3_REDACT_<TYPE>_<n>}}` replacing a detected value | In-call map in enclave memory; never persisted in plaintext |
| `KeyBroker` | Reads the sealed provider API key and injects it into the outbound header | `z:{tid}:secrets` → enclave memory → header; never in response/logs |
| `ProviderAdapter` | Builds the JSON body for the chosen provider and calls `http::call` | Enclave; one adapter per provider, JSON-only |
| `Restorer` | Swaps placeholders back to original values in the model answer | Enclave memory; originals read from the in-call map after egress |
| `AuditSink` | Writes a redacted summary of the call | `z:{tid}:audit` (encrypted at rest, see C-SS-08) |

#### Lifecycle of one value
1. User sends `DE89370400440532013000` as part of the input.
2. Sanitizer classifies it as IBAN and emits `{{T3_REDACT_IBAN_1}}`; the real value is held only in the enclave's in-call map.
3. ProviderAdapter sends the redacted text. The provider sees the placeholder, not the IBAN.
4. If the answer mentions `{{T3_REDACT_IBAN_1}}`, Restorer substitutes the original value into the answer **after** the outbound call is complete, before the response is returned to the client.
5. AuditSink records `{type: IBAN, count: 1}` — type and count only, never the value.

This is why the enclave must see the raw input. Unlike `http-with-placeholders` in thia-term (PII injected host-side so WASM never sees it), the Gateway's purpose is to sanitize **before egress**.

#### Two directions
- **Request-side (MVP):** sanitize user input before it reaches the model.
- **Response-side (stretch):** sanitize tool/API output before it is fed back into the model — prevents a tool response from injecting secrets into a later prompt.

#### Failure behaviour (fail closed)
- Sanitizer or rules fail → **no outbound call**; return an error, never send raw text as fallback.
- Provider call fails → no restore, no partial answer; error + audit entry.
- Placeholder unresolved in the answer → surface it in `unresolvedPlaceholders`; never silently drop or guess.
- Sealed key missing → error; never fall back to a client-supplied key.

#### Invariants (every call)
- No raw detected value in the outbound HTTP body or headers.
- No provider key in any response, log, or audit entry.
- Placeholder map is per-call and discarded after restore — no cross-call leakage.
- Every successful **and** failed call has an audit entry.
- Redaction summary exposes type/count only.

### B.2 Flow (single contract call)
```
Client (web / SDK)
   │  POST /api/safe-llm-call  { input, preset?, provider? }
   ▼
Next.js route: auth → Zod validate → helper SDK
   ▼
T3N enclave (WASM contract `redact-gateway`)
   1. parse JSON input
   2. detect sensitive spans (Scope C engine)
   3. replace with placeholders  {{T3_REDACT_<TYPE>_<n>}}
   4. read sealed LLM API key from  z:{tid}:secrets
   5. http::call  JSON POST to LLM (redacted text only)
   6. restore placeholders in LLM response
   7. write audit entry to  z:{tid}:audit
   ▼
Response: { answer, redactions:[{type,index}], auditRef, credits? }
```

### B.3 Requirements
| ID | Requirement | Priority |
|---|---|---|
| B-LG-01 | Input accepts finance text and code snippets as JSON bytes via `GenericInput`. | P0 |
| B-LG-02 | Deterministic first-pass detectors: IBAN/account, card (Luhn), email, phone, amount, secret/token/private-key markers. | P0 |
| B-LG-03 | Finance-aware presets selectable per call (e.g. `invoice`, `payroll`, `code-review`). | P0 |
| B-LG-04 | Placeholder map is held only inside the enclave; outbound payload contains **no raw detected value**. | P0 |
| B-LG-05 | LLM API key read from sealed per-tenant KV; injected into request header inside enclave; never returned. | P0 |
| B-LG-06 | Outbound call uses `http::call` with `content-type: application/json` (T3N host sends JSON bodies only). | P0 |
| B-LG-07 | Response restores placeholders deterministically; unresolved placeholders are surfaced, not silently dropped. | P0 |
| B-LG-08 | Response includes a redaction summary **by type and count only** — never the raw values. | P0 |
| B-LG-09 | Every call writes an audit entry: DID, timestamp, provider, redaction count, preset, credits estimate. | P0 |
| B-LG-10 | Usage endpoint `GET /api/t3n-usage` exposes `getUsage()` for the traction dashboard. | P0 |
| B-LG-11 | Response-side redaction mode (sanitize tool/API output before it reaches the LLM) is a later enhancement. | P2 |
| B-LG-12 | Gateway stores only tenant config, policies, placeholder state and audit — never model weights; the LLM remains at the provider. | P0 |

### B.4 API contract (proposed)
```ts
// Request
POST /api/safe-llm-call
{
  "input": "Transfer 5000 EUR to DE89370400440532013000, key sk-abc123...",
  "preset": "invoice",         // optional
  "provider": "openai-compatible" // optional, default first provider
}

// Response
{
  "success": true,
  "data": {
    "answer": "The transfer is for 5000 EUR to [IBAN_1]. Never include [SECRET_1] in email.",
    "redactions": [
      { "type": "IBAN", "count": 1 },
      { "type": "SECRET", "count": 1 }
    ],
    "unresolvedPlaceholders": 0,
    "auditRef": "z:{tid}:audit:<id>",
    "creditsEstimate": 0 // filled when measured
  }
}
```

### B.5 User stories
- As a finance user, I paste an email containing my IBAN and ask for a summary; the IBAN never reaches the provider.
- As a developer, I send code containing an API key and get a review without leaking the key.
- As an operator, I see what was redacted and can retrieve the audit record.

### B.6 Acceptance criteria
- [ ] Mocked outbound HTTP payload contains **zero** raw values from the detected set.
- [ ] Restored answer matches the original meaning for all non-redacted text.
- [ ] Redaction summary lists types/counts only.
- [ ] Sealed key is absent from every client-visible field and log.
- [ ] Audit entry is queryable through the dashboard.

---

## 9. Scope C — Security System *(committed deliverable)*

### C.1 Purpose
**Role in the stack: encryption + audit wrapper.** This layer sits over the whole routed path: it pre-checks code/snippets for leaked secrets and finance-risky patterns, then encrypts and records the logs, audit entries and stored code so the route has no unprotected step. "No gaps" means **no gap in traffic routed through the enclave** — not an absolute guarantee for data that never enters it (see NG1/NG3).

#### Core idea — a wrapper over the routed path
The Security System is not a separate scanner that runs on a laptop. It is the layer that makes every hop of the Thrue-Term route auditable and encrypted: the same detector engine runs inside the Gateway before egress, and standalone via `/api/scan` for code about to be committed or pasted elsewhere. Every artifact it produces — finding, audit entry, stored snippet — is encrypted in per-tenant KV and readable only from inside the enclave.

#### Concepts
| Concept | What it is | Where it lives |
|---|---|---|
| `Rule` | Deterministic pattern: regex / marker / lightweight finance check | Versioned in `z:{tid}:policies` |
| `Ruleset` | Named set of rules (`secrets`, `finance`, `all`) + version | `z:{tid}:policies:v1` |
| `Finding` | `{line, type, severity, redactedExcerpt}` | Encrypted record referenced by `auditRef` |
| `redactedExcerpt` | Source line with the matched secret masked | Only this leaves the enclave; raw line never does |
| `EncryptedRecord` | Scan/audit record sealed with a per-tenant key | `z:{tid}:audit`, `z:{tid}:scans` |
| `ScanResult` | Findings + ruleset version + `auditRef` returned to caller | Response |

#### Lifecycle of a scan
1. Caller submits code (embedded from Gateway or standalone `/api/scan`).
2. Enclave splits input into lines, applies the selected ruleset, records matches.
3. For each match it builds a `Finding` with a masked excerpt — the raw secret exists only in enclave memory and is discarded when the call ends.
4. Findings + metadata are sealed into an encrypted record in per-tenant KV.
5. Caller receives findings, `scannedRulesVersion`, and `auditRef` — enough to review and reproduce the result without ever receiving the raw secret.

#### Detection strategy (why deterministic first)
- Regex/marker rules are small, auditable and cheap in WASM — important because enclave compute/memory limits and parser support under `wasm32-wasip2` are still UNVERIFIED.
- Heavy AST/parser-based SAST is deferred; risky finance patterns are approximated with lightweight checks: hardcoded recipient literal, `approve(max)`, missing access-control marker.
- LLM-assisted classification is allowed only **after** redaction — a raw secret is never sent to a model to be classified.

#### What "no gaps" means here
Every message routed through the Gateway is scanned before egress; every scan/action produces an encrypted audit entry; no raw secret appears in responses or logs. The guarantee is scoped to the **enclave-routed path** — code pasted directly into an external tool, undetected patterns, and provider-side retention after egress remain outside it (NG1–NG3).

#### Boundary vs Gateway
- Gateway protects **content going out** (finance text → model).
- Security System protects **artifacts and the trail** (code/secrets before they leak; encrypted logs/audit after any action).
- They share one detector engine and audit store: embedded mode is the default; standalone mode is the same engine exposed on its own endpoint.

### C.2 Capabilities
1. **Secrets detection** — API keys (`sk-…`), private keys (`0x…`, PEM headers), seeds/mnemonics, common cloud tokens.
2. **Risky finance code patterns** — hardcoded addresses, unbounded token approvals, missing access-control markers, arbitrary `transfer`, unsafe tx ordering. Finance-focused, not generic SAST.
3. **Line-mapped findings** — each finding has line number, type, severity, and a redacted excerpt.
4. **Embedded mode** — automatically runs as the detector step of Scope B.
5. **Standalone mode** — a scan endpoint/tool for code before commit or LLM submission.
6. **Optional LLM-assisted classification later** — only after redaction; never send raw secrets to classify them.
7. **Encrypted at rest** — audit entries, scan results and any stored code are encrypted in per-tenant KV; plaintext exists only inside the enclave.

### C.3 Requirements
| ID | Requirement | Priority |
|---|---|---|
| C-SS-01 | Detectors are deterministic rules inside the enclave, versioned in `z:{tid}:policies`. | P0 |
| C-SS-02 | Detect common secret markers: `sk-`, `0x` private keys, `BEGIN … PRIVATE KEY`, AWS-style keys, seed phrases. | P0 |
| C-SS-03 | Findings include `line`, `type`, `severity`, `redactedExcerpt`; no raw secret in response. | P0 |
| C-SS-04 | Basic risky finance patterns flagged (hardcoded recipient, unbounded approval, missing auth check). | P0 |
| C-SS-05 | No heavy parser dependency until `wasm32-wasip2` parser support/size is verified. | P0 |
| C-SS-06 | Standalone scan endpoint returns findings without making any LLM call. | P0 |
| C-SS-07 | DAST / external probing explicitly excluded. | P0 |
| C-SS-08 | Audit entries, scan results and stored code encrypted at rest with per-tenant keys; decrypted only inside the enclave. | P0 |

### C.4 API contract (proposed)
```ts
POST /api/scan
{
  "code": "...",
  "mode": "secrets|finance|all"   // default all
}
→ {
  "findings": [
    { "line": 12, "type": "PRIVATE_KEY", "severity": "critical",
      "redactedExcerpt": "const key = \"0x••••••••\"" }
  ],
  "scannedRulesVersion": "v1",
  "auditRef": "z:{tid}:audit:<id>"
}
```

### C.5 User stories
- As a developer, I paste code and see leaked keys with line numbers before sending it to an LLM.
- As a reviewer, I get risky payment patterns flagged in a snippet.
- As a gateway user, the same scan runs automatically before my LLM call.

### C.6 Acceptance criteria
- [ ] A fixture with 5 known secret markers yields 5 findings, none containing the raw value.
- [ ] Risky-pattern fixtures are flagged with correct line numbers.
- [ ] Standalone scan performs zero outbound LLM calls.
- [ ] Rules version is reported for reproducibility.

---

## 10. Cross-cutting architecture & data model

### 10.1 Contract shape (mirrors thia-term)
- Rust, `wit-bindgen 0.49`, `crate-type = ["cdylib", "lib"]`, `wasm32-wasip2`.
- WIT imports: `host:tenant/tenant-context`, `host:interfaces/logging`, `host:interfaces/kv-store`, `host:interfaces/http`, `host:interfaces/signing`.
- Export: `contracts` with `safe-llm-call`, `scan`, and Phase-2 `guard-action`, all taking `GenericInput { input, user-profile, context }` and returning `Result<Vec<u8>, String>`.
- Release profile: `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `strip = true` (enclave size matters).

### 10.2 Tenant isolation & KV namespace
```
z:{hex(tenant_did)}:secrets     → LLM keys, agent keys (sealed, per tenant)
z:{hex(tenant_did)}:policies    → detector + rule sets (versioned)
z:{hex(tenant_did)}:audit       → action/event audit entries
z:{hex(tenant_did)}:scans       → encrypted scan results (Scope C)
z:{hex(tenant_did)}:allowlist   → counterparties (Scope A)
```
A tenant owner can read their own private maps via the control plane; **shared-vault designs are unsafe** and are prohibited. Private maps are sealed/encrypted at rest with per-tenant keys; plaintext exists only inside the enclave (see C-SS-08).

### 10.3 Audit entry schema
```json
{
  "action": "safe_llm_call | scan | guard_action",
  "did": "did:t3n:...",
  "timestamp": "<real clock>",
  "preset": "invoice",
  "provider": "openai-compatible",
  "redactionCount": 2,
  "decision": "allowed | denied | approval_required",
  "ruleVersion": "v1",
  "ref": "<kv key>"
}
```
No hardcoded timestamps — thia-term used a stub value; production must use a real clock source.

### 10.4 Secrets & grants
- LLM key written via control plane `map-entry-set` into the tenant's private secrets map.
- `agent-auth` grants scope which functions an agent may call and which hosts it may reach; out-of-scope calls fail (`host/agent-auth.unauthorized_function`, `host/http.egress_denied`).
- Host JSON-only constraint: all provider calls must be JSON bodies.

### 10.5 Web app
- Next.js (reuse thia-term route patterns): `getServerSession` → Zod validation → `t3nDid` check → helper SDK call → `logAudit` → JSON response.
- Pages: landing/paste flow, dashboard (usage + redaction stats), audit view, rule config (Scope A).
- SDK setup pattern: `npm i @terminal3/t3n-sdk tsx`, `setEnvironment("testnet")`, `T3N_API_KEY` exported in shell (never written to a file), handshake/auth, register WASM, create private maps, seed secrets, set grants, `executeAndDecode`.

### 10.6 Distribution (later)
- MCP server / CLI via `npx` exposing `safe_llm_call` and `scan` for Claude Code / Cursor / Codex — **after** web traction is measurable.
- SDK/API for fintech integration is last (higher friction).

---

## 11. Phasing & release plan

All three scopes are committed. The waves below are sequencing, not a decision about whether to build a scope.

| Wave | Contents | Exit criterion |
|---|---|---|
| **1 — Finance & Ops base** | Shared contract skeleton, tenant KV/audit KV, finance data rules, allowlists/limits, DID identity, action/payment guard + approval flow (reuse thia-term), ops view. | Finance rules enforced in enclave; decisions signed + audited. |
| **2 — LLM Gateway bridge** | Scope B end-to-end on top of the finance layer: redact → call → restore, sealed LLM key, presets, web paste flow, `GET /api/t3n-usage` dashboard. | Gateway redacts + restores + audits; real users with unique DIDs; credits consumed. |
| **3 — Security System wrapper** | Scope C embedded detection already used by Gateway, now standalone `/api/scan`, full finance-risky patterns, rule versioning, line-mapped findings, encryption of logs/audit/code, build-in-public posts. | Scan usable before commit/LLM submission; logs encrypted; visibility artifacts published. |
| **Stretch (beyond the 3 scopes)** | Response-side redaction, SDK/fintech API, MCP/CLI channel, richer compliance presets. | Only after the three committed scopes ship. |

*Note: the wave order follows the product stack described above (Finance base → Gateway bridge → Security wrapper). If traction data demands an earlier public demo, the Gateway flow can be shown in Wave 2 without dropping any scope.*

---

## 12. Metrics & analytics (traction dashboard)

**Primary (scoring):** unique DIDs, credits consumed, calls per DID.
**Secondary (product):** redactions by type, presets used, scan findings, denied actions (Scope A), unresolved placeholders.
**Dashboard must show:** total unique DIDs, total credits, calls over time, redaction breakdown, recent audit entries (redacted).
**Visibility tracking:** X impressions/engagement on posts tagging `@terminal3io`, Telegram activity, followers.

*Measured signal from related work (UNVERIFIED for our workload): ~150 credits per outbound call, ~80 refused, ~110 list; a session call needs 10,000 credits available. Validate early.*

---

## 13. Risks, assumptions & open questions

### 13.1 Risks
| Risk | Mitigation |
|---|---|
| Only routed traffic is protected | Clear docs + web flow makes the safe path the default path. |
| Detection misses sensitive data | Honest "safeguard, not guarantee" positioning; versioned rules; redaction summary shows what was caught. |
| Credit cost per call too high | Measure from day 1; cache/list operations where possible; keep presets lightweight. |
| Enclave compute/memory/input limits | Keep detectors regex-based first; verify with realistic finance snippet sizes. |
| Another entrant ships LLM redaction | Differentiate with finance presets + audit + Policy + Ops guard, not redaction alone. |
| Trust shifts to TEE/T3 | Explicitly communicate the model; no misleading claims. |

### 13.2 Assumptions (verify before/during Phase 0)
- **UNVERIFIED** — parser libraries under `wasm32-wasip2` (avoided in MVP).
- **UNVERIFIED** — enclave input-size/compute limits for typical prompts/documents.
- **UNVERIFIED** — exact credit pricing for our call pattern.
- **UNVERIFIED** — response-side redaction competitor overlap.
- First LLM provider assumed OpenAI-compatible JSON API; final choice pending.

### 13.3 Open questions
1. Which entry channel brings real users fastest: web paste/upload vs MCP/npx? *(Decision: web first.)*
2. Which LLM provider to call first, and how to seal its key per tenant safely?
3. What are realistic unique-DID and credit targets for the grant window?
4. Response-side redaction is outside the three committed scopes; treat it as stretch, not a scope decision.

---

## 14. Out of scope (initial)

- "100% secure" / perfect PII detection claims.
- All document types/domains; full enterprise DLP/compliance certification.
- DAST / probing third-party sites (requires domain ownership verification).
- Duplicating Glovebox (generic key vault).
- Heavy SAST parsers, dependency scanning, full AST analysis until verified in enclave.
- Native mobile apps; multi-region deployment; mainnet payments in MVP.

---

## 15. Go-to-market & visibility

- Follow **@terminal3io** on X; active in T3 developer Telegram (`@terminal3developer`, https://t.me/terminal3developer).
- Publish build-in-public posts tagging **@terminal3io**: redaction demo, credit/traction dashboard, architecture notes.
- Demo video required for submission: show paste → redaction summary → LLM answer → audit entry → dashboard.

---

## 16. Submission checklist

- [ ] Public GitHub/GitLab/Bitbucket link with Rust/WASM contract + Next.js app.
- [ ] Demo video showing the stack end-to-end: Finance & Ops guard with signed decision → Gateway redaction → answer → audit → Security scan with line-mapped findings and encrypted logs.
- [ ] Tags: `ai, governance, trust, security, privacy, enterprise, agent, agentic`.
- [ ] Platform technology listed: `Rust, WASM, JavaScript`.
- [ ] All three scopes implemented end-to-end (Gateway, Security System, Finance & Ops).
- [ ] Dashboard/analytics proof of credits + unique DIDs.
- [ ] X follow + Telegram activity + tagged content logged.

---

## Appendix A — Alignment with thia-term reference

| thia-term pattern | How Thrue-Term uses it |
|---|---|
| `GenericInput { input, user-profile, context }` → `Result<Vec<u8>, String>` | Same contract ABI for all three scopes. |
| Per-tenant KV `z:{hex(tid)}:...` | All secrets, policies, audit, allowlists. |
| `kv-store` sealed secrets (`z:{tid}:secrets`) | LLM/agent keys, never client-visible. |
| `signing::sign` + audit KV | Phase-2 decision receipts and audit entries. |
| `http::call` JSON-only | LLM provider calls (redacted payload). |
| `http-with-placeholders` `{{profile.*}}` | Not used in Gateway (enclave must see raw text to redact); kept as an option for future host-side PII injection cases. |
| `vendor-verify` cross-tenant compliance check | Scope A counterparty proof. |
| `credential-prover` signed status proof | Scope A status disclosure pattern. |
| Next.js routes: auth → Zod → helper → `logAudit` | `/api/safe-llm-call`, `/api/scan`, `/api/t3n-usage`. |
| Cargo size optimizations | Kept verbatim for enclave constraints. |
| Stub timestamps / example URLs | **Deliberately replaced** with real values. |

## Appendix B — References

- Grant: https://dorahacks.io/hackathon/t3-build-scale-grant
- T3 docs index: https://raw.githubusercontent.com/api-evangelist/terminal-3/refs/heads/main/llms/terminal-3-llms.txt
- Confidential agent walkthrough: https://dev.to/harishkotra/building-a-confidential-ai-agent-on-terminal-3-weather-agent-inside-a-tdx-enclave-2llk
- Proofly: https://github.com/edycutjong/proofly
- TrialMatch: https://github.com/AlphaTechini/Patient-Matching
- Glovebox: https://lobehub.com/mcp/codeswithroh-glovebox
- Thia-Term pattern reference: `thia-term-main/` (local)
- Working context: `idea.md` (local)
