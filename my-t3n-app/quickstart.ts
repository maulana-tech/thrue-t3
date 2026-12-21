import assert from "node:assert/strict";
import { chmodSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { readFile } from "node:fs/promises";
import {
  T3nClient,
  setEnvironment,
  loadWasmComponent,
  resolveTrustAnchor,
  eth_get_address,
  metamask_sign,
  createEthAuthInput,
  TenantClient,
  getNodeUrl,
  createOrgDataClientFromSession,
  toBaseUnits,
  formatTokens,
  getContractVersion,
  fanOutGrant,
  invoke,
  type BoundGrant,
} from "@terminal3/t3n-sdk";

const ROOT = "https://docs.terminal3.io/developers/adk/get-started/";
let page = `${ROOT}quickstart`;

function updateEnv(text: string, values: Record<string, string>): string {
  for (const [name, value] of Object.entries(values)) {
    assert.match(name, /^[A-Z][A-Z0-9_]*$/);
    assert(!/[\r\n]/.test(value), "Environment values must be single-line");
    const line = `${name}=${JSON.stringify(value)}`;
    const pattern = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=.*$`, "gm");
    text = pattern.test(text) ? text.replace(pattern, () => line) : `${text}${text.endsWith("\n") ? "" : "\n"}${line}\n`;
    assert.equal(parseEnv(text)[name], value, "Environment value did not round-trip");
  }
  return text;
}

function save(values: Record<string, string>): void {
  const text = updateEnv(readFileSync(".env", "utf8"), values);
  writeFileSync(".env.tmp", text, { mode: 0o600, flag: "wx" });
  renameSync(".env.tmp", ".env");
  chmodSync(".env", 0o600);
  Object.assign(process.env, values);
}

function redact(value: unknown): string {
  let text = String(value);
  for (const name of ["T3N_API_KEY", "AGENT_API_KEY"]) {
    const key = process.env[name];
    if (key) text = text.split(key).join("[REDACTED]");
  }
  return text.replace(/t3n_key_[A-Za-z0-9_.-]+/g, "[REDACTED]");
}

async function main() {
  if (process.argv.includes("--self-test")) {
    const text = updateEnv("# preserved\nORG_DID=old\n", { ORG_DID: "did:t3n:test", CONTRACT_ID: "7" });
    assert.equal(parseEnv(text).ORG_DID, "did:t3n:test");
    assert.equal(parseEnv(text).CONTRACT_ID, "7");
    assert(text.startsWith("# preserved\n"));
    assert.equal(updateEnv(text, { CONTRACT_ID: "7" }), text);
    assert.throws(() => updateEnv(text, { CONTRACT_ID: "bad\nvalue" }));
    assert.equal(redact("t3n_key_test-secret"), "[REDACTED]");
    console.log("Self-check passed: progress persistence and key redaction.");
    return;
  }

  const T3N_API_KEY = process.env.T3N_API_KEY;
  if (!T3N_API_KEY?.trim()) {
    save({ T3N_API_KEY: "" });
    throw new Error("T3N_API_KEY missing; fill .env locally before continuing");
  }
  setEnvironment("testnet");
  const wasmComponent = await loadWasmComponent();
  const address = eth_get_address(T3N_API_KEY);
  const t3n = new T3nClient({
    trustAnchor: await resolveTrustAnchor("testnet"),
    wasmComponent,
    handlers: { EthSign: metamask_sign(address, undefined, T3N_API_KEY) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(createEthAuthInput(address));
  const tenantDid = did.value;
  if (process.env.TENANT_DID) assert.equal(tenantDid, process.env.TENANT_DID, "Authenticated tenant changed; refusing to reuse saved progress");
  save({ TENANT_DID: tenantDid });
  console.log("Connected as:", tenantDid);

  page = `${ROOT}prerequisites/set-up-dev-env`;
  const tenant = new TenantClient({ t3n, baseUrl: getNodeUrl(), tenantDid });
  await tenant.tenant.me();
  console.log("TenantClient ready.");

  page = `${ROOT}create-organisation`;
  let orgDid = process.env.ORG_DID;
  if (!orgDid) {
    const orgs = await t3n.myOrgs();
    orgDid = orgs[0]?.value;
    if (!orgDid) {
      assert.notEqual(process.env.ORG_CREATION_STATE, "pending", "Organisation creation unresolved; refusing a duplicate");
      save({ ORG_CREATION_STATE: "pending" });
      orgDid = (await t3n.createOrganisation("My Project")).value;
      console.log("Created organisation:", orgDid);
    } else {
      console.log("Reusing organisation:", orgDid);
    }
    save({ ORG_DID: orgDid, ORG_CREATION_STATE: "done" });
  }

  let agentDid = process.env.AGENT_DID;
  if (!agentDid) {
    assert.notEqual(process.env.AGENT_CREATION_STATE, "pending", "Agent creation unresolved; refusing a duplicate");
    save({ AGENT_CREATION_STATE: "pending" });
    const agent = await t3n.createAgent(orgDid, "Vault Checker");
    agentDid = agent.agentDid.value;
    save({ AGENT_DID: agentDid, AGENT_API_KEY: agent.apiKey, AGENT_CREATION_STATE: "done", AGENT_FUNDING_STATE: "not-funded" });
    console.log("Created agent:", agentDid);
  }
  if (!process.env.AGENT_API_KEY?.trim()) {
    save({ AGENT_API_KEY: "" });
    throw new Error("AGENT_API_KEY missing; fill .env locally before continuing");
  }

  if (process.argv.includes("--fund-agent")) {
    if (process.env.AGENT_FUNDING_STATE === "done") {
      console.log("Agent already funded; no transfer repeated.");
    } else {
      assert.equal(process.env.AGENT_FUNDING_STATE, "not-funded", "Funding status unresolved; refusing a duplicate transfer");
      save({ AGENT_FUNDING_STATE: "pending" });
      await t3n.fundAgent(agentDid, toBaseUnits(5));
      save({ AGENT_FUNDING_STATE: "done", AGENT_FUNDED_CREDITS: "5" });
      console.log("Funded agent with 5 credits from your balance.");
    }
  }

  const orgData = createOrgDataClientFromSession(t3n, getNodeUrl());
  const { agents } = await orgData.listAgents({ orgDid });
  console.log("Agents:", agents.map((a) => `${a.name} (${a.did})`));

  page = `${ROOT}walkthrough/register-contract`;
  const WASM_PATH = "../agent-vault-starter/target/wasm32-wasip2/release/agent_vault_starter.wasm";
  const CONTRACT_TAIL = "vault";
  const CONTRACT_VERSION = "0.1.0";
  const tenantId = tenantDid.slice("did:t3n:".length);
  const contractName = `z:${tenantId}:${CONTRACT_TAIL}`;

  if (process.argv.includes("--register")) {
    let contractId = process.env.CONTRACT_ID ? Number(process.env.CONTRACT_ID) : undefined;
    if (contractId === undefined) {
      assert.notEqual(process.env.CONTRACT_REGISTRATION_STATE, "pending", "Registration unresolved; refusing a duplicate");
      save({ CONTRACT_REGISTRATION_STATE: "pending" });
      try {
        const result = await tenant.contracts.register({
          tail: CONTRACT_TAIL,
          version: CONTRACT_VERSION,
          wasm: await readFile(WASM_PATH),
        });
        contractId = result.contract_id;
        save({ CONTRACT_ID: String(contractId), CONTRACT_REGISTRATION_STATE: "done" });
        console.log(`Registered ${contractName} as contract id ${contractId}`);
      } catch (err) {
        if (!/not higher than current version/i.test(String((err as Error).message))) throw err;
        throw new Error("Contract version already exists without saved CONTRACT_ID; cannot safely assign map ACL");
      }
    } else {
      console.log(`Reusing registered ${contractName} with contract id ${contractId}`);
    }

    assert(Number.isSafeInteger(contractId) && contractId > 0, "Invalid CONTRACT_ID");
    const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
    if (process.env.VAULT_MAP_STATE !== "done") {
      try {
        await tenant.maps.create({ tail: "vault", visibility: "private", ...acl });
        console.log(`Created map z:${tenantId}:vault for contract id ${contractId}`);
      } catch (err) {
        if (!/already.?exists/i.test(String((err as Error).message))) throw err;
        await tenant.maps.update("vault", acl);
        console.log(`Updated existing map z:${tenantId}:vault for contract id ${contractId}`);
      }
      save({ VAULT_MAP_STATE: "done" });
    }
  }

  page = `${ROOT}walkthrough/invoke-contract`;
  if (process.argv.some((flag) => ["--store", "--grant", "--check", "--try-store", "--log"].includes(flag))) {
    assert.equal(process.env.VAULT_MAP_STATE, "done", "Register the vault and create its map before invoking");
    const contractVersion = await getContractVersion(getNodeUrl(), contractName);

    if (process.argv.includes("--store")) {
      if (process.env.VAULT_STORE_STATE === "done") {
        console.log("Record already stored; no write repeated.");
      } else {
        const customer = JSON.parse(await readFile("../agent-vault-starter/examples/customer.json", "utf8"));
        const stored = await t3n.executeAndDecode({
          contract_id: contractName, contract_version: contractVersion, function_name: "store", input: customer,
        });
        save({ VAULT_STORE_STATE: "done" });
        console.log("store:", stored);
      }
    }

    if (process.argv.includes("--grant")) {
      if (process.env.VAULT_GRANT_STATE === "done") {
        console.log("Agent check grant already saved; no grant repeated.");
      } else {
        await t3n.updateMemberDelegation(
          fanOutGrant<BoundGrant>({
            grantee: agentDid, contract_id: contractName, scopes: [], allowed_hosts: [],
          }, ["check"]),
        );
        save({ VAULT_GRANT_STATE: "done" });
        console.log(`Granted ${agentDid} check on ${contractName}`);
      }
    }

    if (process.argv.includes("--check")) {
      const result = await invoke({
        baseUrl: getNodeUrl(), apiKey: process.env.AGENT_API_KEY!,
        request: {
          contract_id: contractName, contract_version: contractVersion, function_name: "check", pii_did: tenantDid,
          input: { rules: {
            min_age: 18, residency_in: ["GB", "IE"], kyc_verified: true,
            id_not_expired: true, min_monthly_income_cents: 300000, account_open_min_months: 12,
          } },
        },
      });
      assert.deepEqual(Object.values(result.answers), Array(6).fill(true));
      console.log("check:", JSON.stringify(result));
    }

    if (process.argv.includes("--try-store")) {
      try {
        await invoke({
          baseUrl: getNodeUrl(), apiKey: process.env.AGENT_API_KEY!,
          request: { contract_id: contractName, contract_version: contractVersion, function_name: "store", pii_did: tenantDid, input: {} },
        });
        throw new Error("SECURITY FAILURE: delegated store unexpectedly succeeded");
      } catch (err) {
        if ((err as Error).message.startsWith("SECURITY FAILURE:")) throw err;
        assert.equal((err as { status?: number }).status, 403, "Unexpected refusal status");
        console.log("store refused, as expected:", redact((err as Error).message));
      }
    }

    if (process.argv.includes("--log")) {
      const activity = await t3n.getActivityLog({ limit: 20, custom: { vault_op: "check" } });
      for (const entry of activity.entries) {
        console.log(entry.caller_type, entry.actor, "for", entry.on_behalf_of, entry.function, entry.outcome, entry.custom);
      }
    }
  }
  const remainingBalance = formatTokens((await t3n.getBalance()).available);
  save({ LAST_BALANCE_CREDITS: remainingBalance });
  console.log("Your available balance:", remainingBalance);
}

main().catch((err) => {
  console.error(JSON.stringify({
    error: redact(err?.message ?? err),
    reason: redact(err?.reason ?? err?.cause?.reason ?? "not provided"),
    request_id: redact(err?.request_id ?? err?.requestId ?? err?.cause?.request_id ?? "not provided"),
    page,
  }));
  process.exitCode = 1;
});
