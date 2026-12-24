// Fixed sample answers for looking around without a wallet. Nothing is sent, and what the visitor types is not used:
// the forms are locked to SAMPLE, which these answers belong to.
import type { AskResult } from '@thrue/ai-guard/gateway'
import type { Decided, Policy, Receipt } from '@thrue/ops-guard'
import type { ScanResult } from '@thrue/sec-guard'
import type { AgentAccess } from '@thrue/t3n'
import type { AuditEntry } from '@thrue/t3n/audit'
import type { Call } from '@thrue/t3n/call'
import type { GatewayFunction } from '@thrue/t3n/names'

const DAY = 86_400
const NOW = 1_797_840_000
const RULES = '2026-12-21.2'

export const SAMPLE = {
  instruction: 'Write a short reply that confirms the payment details.',
  input:
    'Hi Rina,\n\nPlease pay invoice INV-2041 for EUR 5,000.00 to DE89 3704 0044 0532 0130 00.\nQuestions: rina@example.com or +62 812-3456-7890.\n\nPT Contoh Maju',
  terms: 'PT Contoh Maju, Rina',
  code: `contract Payout {
  // Ops contact: rina@example.com
  string key = "sk_live_EXAMPLEEXAMPLE1234";

  function withdraw(uint a) external {
    payable(0x52908400098527886E0F7030069857D2E4169EE7).transfer(a);
  }

  function setup() external onlyOwner {
    token.approve(router, type(uint256).max);
  }
}`,
}

export const previewAgents: AgentAccess[] = [
  { did: `did:t3n:${'a1'.repeat(20)}`, functions: ['guard-action'], expires_at: NOW + 21 * DAY, hosts: [] },
]

const receipt = (r: Partial<Receipt> & Pick<Receipt, 'request_id' | 'decision' | 'reason' | 'lines'>): Receipt => ({
  issues: [],
  purpose: 'invoice',
  currency: 'USD',
  total_minor: r.lines.reduce((sum, l) => sum + l.amount_minor, 0),
  policy_version: 3,
  screening_version: '2026-12-20-sample',
  requested_by: `did:t3n:${'a1'.repeat(20)}`,
  requested_at: NOW,
  expires_at: null,
  resolved_at: null,
  ...r,
})

const RECEIPTS: Receipt[] = [
  receipt({
    request_id: 'sample-0004',
    decision: 'approval_required',
    reason: 'above_approval_threshold',
    reference: 'INV-2041',
    lines: [{ counterparty: 'pt-contoh-maju', amount_minor: 480_000 }],
    expires_at: NOW + DAY,
  }),
  receipt({
    request_id: 'sample-0003',
    decision: 'denied',
    reason: 'counterparty_not_allowed',
    purpose: 'agent',
    lines: [{ counterparty: 'unknown-vendor', amount_minor: 12_000 }],
    issues: [{ line: 0, reason: 'counterparty_not_allowed' }],
    requested_at: NOW - 3_600,
  }),
  receipt({
    request_id: 'sample-0002',
    decision: 'approved',
    reason: 'approved_by_owner',
    purpose: 'payroll',
    reference: '2026-12',
    lines: [
      { counterparty: 'employee-01', amount_minor: 210_000 },
      { counterparty: 'employee-02', amount_minor: 185_000 },
    ],
    requested_at: NOW - DAY,
    resolved_at: NOW - DAY + 900,
  }),
  receipt({
    request_id: 'sample-0001',
    decision: 'allowed',
    reason: 'within_policy',
    purpose: 'vendor',
    lines: [{ counterparty: 'cloud-hosting', amount_minor: 4_900 }],
    requested_at: NOW - 2 * DAY,
  }),
]

const POLICY: Policy = {
  version: 3,
  updated_at: NOW - 5 * DAY,
  rules: {
    paused: false,
    allowlist: ['cloud-hosting', 'employee-01', 'employee-02', 'pt-contoh-maju'],
    limits: { USD: { approve_above: 100_000, deny_above: 1_000_000, daily_max: 2_000_000 } },
  },
}

const ANSWER: AskResult = {
  status: 'ok',
  answer:
    'Hi Rina,\n\nWe confirm invoice INV-2041 for EUR 5,000.00, payable to DE89 3704 0044 0532 0130 00.\n\nIf anything is wrong, please reply to rina@example.com.\n\nKind regards,\nPT Contoh Maju',
  truncated: false,
  unresolved_placeholders: 0,
  withheld_placeholders: 0,
  redactions: [
    { type: 'IBAN', count: 1 },
    { type: 'EMAIL', count: 1 },
    { type: 'PHONE', count: 1 },
    { type: 'AMOUNT', count: 1 },
    { type: 'CUSTOM', count: 2 },
  ],
  audit_ref: 'sample-audit-0005',
  rules_version: RULES,
}

const SCAN: ScanResult = {
  findings: [
    {
      line: 2,
      type: 'EMAIL',
      severity: 'medium',
      message: 'Personal data: e-mail address',
      redactedExcerpt: '//…[EMAIL]',
      fingerprint: '3f1a0c9e5b7d2e41',
    },
    {
      line: 3,
      type: 'API_KEY',
      severity: 'critical',
      message: 'API key',
      redactedExcerpt: 'string key = "[API_KEY]";',
      fingerprint: '8c2d4e6f1a3b5c70',
    },
    {
      line: 5,
      type: 'MISSING_ACCESS_CONTROL',
      severity: 'high',
      message: 'Privileged function with no visible caller check',
      redactedExcerpt: 'function withdraw(uint a) external {',
      fingerprint: '5e7a9c1b3d2f4a68',
    },
    {
      line: 6,
      type: 'HARDCODED_RECIPIENT',
      severity: 'high',
      message: 'Funds are sent to an address written in the code',
      redactedExcerpt: 'payable([WALLET]).transfer(a);',
      fingerprint: 'a1c3e5b7d9f20486',
    },
    {
      line: 10,
      type: 'UNBOUNDED_APPROVAL',
      severity: 'high',
      message: 'Unlimited token approval; approve the exact amount instead',
      redactedExcerpt: 'token.approve(router, type(uint256).max);',
      fingerprint: '70b2d4f6a8c1e3b5',
    },
  ],
  truncated: false,
  ignored: 0,
  files: 1,
  scanned_rules_version: RULES,
  audit_ref: 'sample-audit-0004',
}

const HISTORY: AuditEntry[] = [
  {
    audit_ref: 'sample-audit-0005',
    action: 'safe_llm_call',
    at: NOW,
    outcome: 'ok',
    preset: 'invoice',
    provider: 'featherless',
    model: 'Qwen/Qwen2.5-72B-Instruct',
    counts: ANSWER.redactions,
    rules_version: RULES,
  },
  {
    audit_ref: 'sample-audit-0004',
    action: 'scan',
    at: NOW - 1_200,
    outcome: 'ok',
    counts: SCAN.findings.map(f => ({ type: f.type, count: 1 })),
    rules_version: RULES,
  },
  {
    audit_ref: 'sample-audit-0003',
    action: 'guard_action',
    at: NOW - 3_600,
    outcome: 'denied',
    agent: `did:t3n:${'a1'.repeat(20)}`,
    policy_version: 3,
    counts: [],
    rules_version: RULES,
  },
  {
    audit_ref: 'sample-audit-0002',
    action: 'resolve_action',
    at: NOW - DAY,
    outcome: 'approved',
    policy_version: 3,
    counts: [],
    rules_version: RULES,
  },
]

const decided = (r: Receipt): Decided => ({ receipt: r, receipt_sha256: '5a'.repeat(32), anchored: false, audit_ref: 'sample' })

const ANSWERS: Partial<Record<GatewayFunction, (input: Record<string, unknown>) => unknown>> = {
  'link-list': () => ({
    now: NOW,
    links: [
      {
        code: 'design-inv-2041',
        title: 'Invoice INV-2041',
        chain: 'base-sepolia',
        currency: 'USDC',
        recipient: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        amount_minor: 250000,
        created_at: NOW - 3 * DAY,
        paid_count: 1,
        paid_minor: 250000,
        invoice: {
          number: 'INV-2041',
          issuer: 'Studio Rina',
          bill_to: 'PT Contoh Maju',
          items: [{ description: 'Website design', quantity: 1, unit_minor: 250000 }],
          due_at: NOW + 11 * DAY,
        },
      },
      {
        code: 'inv-2042-7f3a',
        title: 'Invoice INV-2042',
        chain: 'base-sepolia',
        currency: 'USDC',
        recipient: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        amount_minor: 84000,
        created_at: NOW - 20 * DAY,
        paid_count: 0,
        paid_minor: 0,
        invoice: {
          number: 'INV-2042',
          issuer: 'Studio Rina',
          bill_to: 'Acme Ltd',
          items: [
            { description: 'Hosting, 3 months', quantity: 3, unit_minor: 20000 },
            { description: 'Support hours', quantity: 2, unit_minor: 12000 },
          ],
          due_at: NOW - 6 * DAY,
        },
      },
      {
        code: 'shop-mug-01',
        title: 'Thrue mug',
        chain: 'base-sepolia',
        currency: 'USDC',
        recipient: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        amount_minor: 1500,
        created_at: NOW - 3 * DAY,
        paid_count: 2,
        paid_minor: 3000,
      },
      {
        code: 'tips-5a1c',
        title: 'Tips for the workshop',
        chain: 'base-sepolia',
        currency: 'USDC',
        recipient: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        min_minor: 100,
        max_minor: 10000,
        created_at: NOW - DAY,
        paid_count: 0,
        paid_minor: 0,
      },
    ],
  }),
  payouts: () => ({ payouts: [], lines: 3, paid_minor: 0, total_minor: 640050 }),
  'terms-get': () => ({ version: 1, updated_at: NOW - DAY, terms: ['PT Contoh Maju', 'Rina'] }),
  'doc-list': () => ({
    docs: [
      {
        id: 'a1b2c3d4e5f60718',
        name: 'Kontrak vendor PT Contoh Maju',
        source: 'pdf',
        bytes: 6120,
        version: 2,
        created_at: NOW - 9 * DAY,
        updated_at: NOW - DAY,
      },
      {
        id: 'b2c3d4e5f6071829',
        name: 'Payroll December',
        source: 'csv',
        bytes: 1840,
        version: 1,
        created_at: NOW - 3 * DAY,
        updated_at: NOW - 3 * DAY,
      },
    ],
    max_docs: 50,
    max_bytes: 32768,
    used_bytes: 7960,
  }),
  'doc-get': () => ({
    doc: {
      id: 'a1b2c3d4e5f60718',
      name: 'Kontrak vendor PT Contoh Maju',
      source: 'pdf',
      bytes: 6120,
      version: 2,
      created_at: NOW - 9 * DAY,
      updated_at: NOW - DAY,
    },
    text: 'Perjanjian kerja sama antara PT Contoh Maju dan Rina Kusuma.\n\nNilai kontrak: 48.000.000 per bulan, dibayar ke rekening DE89 3704 0044 0532 0130 00.',
  }),
  'id-get': () => ({
    did: 'did:t3n:5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a',
    now: NOW,
    identity: {
      version: 2,
      created_at: NOW - 40 * DAY,
      updated_at: NOW - 2 * DAY,
      profile: { kind: 'business', legal_name: 'PT Contoh Maju', country: 'ID', registration_number: 'NIB-0123456789' },
      wallets: [{ address: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f', proven_at: NOW - 2 * DAY }],
    },
  }),
  'id-proofs': () => ({
    now: NOW,
    proofs: [
      {
        id: '3f9c2a71b0d4e8a6',
        did: 'did:t3n:5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a',
        note: 'Vendor onboarding at Acme',
        issued_at: NOW - DAY,
        expires_at: NOW + 29 * DAY,
        screening_version: 'ofac-2026-12',
        claims: [
          { claim: { type: 'kind', is: 'business' }, holds: true, basis: 'declared' },
          { claim: { type: 'country', in: ['ID'] }, holds: true, basis: 'declared' },
          { claim: { type: 'controls_wallet', address: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f' }, holds: true, basis: 'checked' },
          { claim: { type: 'not_sanctioned' }, holds: true, basis: 'checked' },
        ],
      },
    ],
  }),
  'link-payments': () => ({
    next_cursor: null,
    payments: [
      {
        tx: `0x${'ad'.repeat(32)}`,
        payer: '0xfa880963d04b2415e069e09983008c2eaeb55611',
        amount_minor: 250000,
        status: 'paid',
        at: NOW - 2 * DAY,
        recorded_at: NOW - 2 * DAY,
        screening_version: 'ofac-sample',
      },
    ],
  }),
  'safe-llm-call': () => ANSWER,
  'safe-chat': () => ({
    ...ANSWER,
    answer:
      'Here is a draft:\n\n> Hi Rina, a friendly reminder that **invoice INV-2041** for EUR 5,000.00 is due on Friday. Payment goes to DE89 3704 0044 0532 0130 00.\n\n| Hidden from the model | Shown to it as |\n| --- | --- |\n| rina@example.com | `{{T3_REDACT_EMAIL_1}}` |\n| DE89 3704 0044 0532 0130 00 | `{{T3_REDACT_IBAN_1}}` |\n\nThis is a sample answer: in the preview nothing is sent.',
    redactions: [
      { type: 'IBAN', count: 1 },
      { type: 'EMAIL', count: 1 },
    ],
  }),
  scan: () => SCAN,
  'policy-get': () => ({ policy: POLICY }),
  decisions: () => ({ decisions: RECEIPTS, next_cursor: null }),
  history: () => ({ entries: HISTORY, next_cursor: null }),
  'guard-action': () => decided(RECEIPTS[0]),
  'card-get': () => ({
    program: {
      treasury: '0x2a1c9f0e3b7d4c6a8e5f1b2d3c4e5f6a7b8c9d0e',
      deposited_minor: 1_500_000,
      withdrawn_minor: 0,
      allocated_minor: 900_000,
      held_minor: 24_900,
      spent_minor: 186_400,
      balance_minor: 1_313_600,
      unallocated_minor: 600_000,
      spendable_minor: 1_288_700,
      created_at: NOW - 40 * DAY,
      updated_at: NOW - DAY,
    },
    cards: [
      {
        id: 'card-7f3a91c2e0',
        name: 'Marketing',
        holder: 'Rina, growth team',
        status: 'active',
        budget_minor: 500_000,
        held_minor: 24_900,
        spent_minor: 142_000,
        remaining_minor: 333_100,
        used_today_minor: 24_900,
        used_this_month_minor: 96_900,
        limits: { per_spend_max: 50_000, monthly_max: 250_000, approve_above: 20_000 },
        merchants: [{ address: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f', name: 'Ad network' }],
        categories: ['ads', 'software'],
        created_at: NOW - 30 * DAY,
        updated_at: NOW - DAY,
      },
      {
        id: 'card-1b8d04e6aa',
        name: 'Infra bot',
        holder: 'Ops agent',
        agent: `did:t3n:${'a1'.repeat(20)}`,
        status: 'active',
        budget_minor: 400_000,
        held_minor: 0,
        spent_minor: 44_400,
        remaining_minor: 355_600,
        used_today_minor: 0,
        used_this_month_minor: 14_800,
        limits: { per_spend_max: 20_000, daily_max: 40_000 },
        merchants: [],
        categories: ['cloud'],
        created_at: NOW - 20 * DAY,
        updated_at: NOW - 3 * DAY,
      },
    ],
    chain: {
      id: 'base-sepolia',
      token: '0x036cbd53842c5426634e7929541ec2318f3dcf7e',
      symbol: 'USDC',
      decimals: 6,
      explorer: 'https://sepolia.basescan.org/tx/',
    },
    categories: ['software', 'cloud', 'ads', 'travel', 'meals', 'office', 'services', 'other'],
  }),
  'card-spends': () => ({
    next_cursor: null,
    spends: [
      {
        id: 'card-s-0005',
        card: 'card-7f3a91c2e0',
        merchant: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        merchant_name: 'Ad network',
        amount_minor: 24_900,
        category: 'ads',
        memo: 'Launch week boost',
        status: 'pending_approval',
        requested_at: NOW - 3_600,
        day: '',
        month: '',
      },
      {
        id: 'card-s-0004',
        card: 'card-1b8d04e6aa',
        merchant: '0x5d1e2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a7f8e9d',
        merchant_name: 'GPU cloud',
        amount_minor: 60_000,
        category: 'cloud',
        status: 'declined',
        reason: 'over_per_spend',
        agent: `did:t3n:${'a1'.repeat(20)}`,
        requested_at: NOW - DAY,
        day: '',
        month: '',
      },
      {
        id: 'card-s-0003',
        card: 'card-1b8d04e6aa',
        merchant: '0x5d1e2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a7f8e9d',
        merchant_name: 'GPU cloud',
        amount_minor: 14_800,
        category: 'cloud',
        memo: 'Nightly batch',
        status: 'settled',
        agent: `did:t3n:${'a1'.repeat(20)}`,
        requested_at: NOW - 2 * DAY,
        settlement: { tx: `0x${'c4'.repeat(32)}`, from: '0x2a1c9f0e3b7d4c6a8e5f1b2d3c4e5f6a7b8c9d0e', at: NOW - 2 * DAY },
        day: '',
        month: '',
      },
      {
        id: 'card-s-0002',
        card: 'card-7f3a91c2e0',
        merchant: '0x97f4b6b34a8761ecdd7d7d7b90f08c58857eb51f',
        merchant_name: 'Ad network',
        amount_minor: 72_000,
        category: 'ads',
        memo: 'December campaign',
        status: 'settled',
        requested_at: NOW - 6 * DAY,
        settlement: { tx: `0x${'b3'.repeat(32)}`, from: '0x2a1c9f0e3b7d4c6a8e5f1b2d3c4e5f6a7b8c9d0e', at: NOW - 6 * DAY },
        day: '',
        month: '',
      },
    ],
    movements: [
      {
        kind: 'deposit',
        tx: `0x${'d1'.repeat(32)}`,
        from: '0xfa880963d04b2415e069e09983008c2eaeb55611',
        to: '0x2a1c9f0e3b7d4c6a8e5f1b2d3c4e5f6a7b8c9d0e',
        amount_minor: 1_500_000,
        status: 'counted',
        at: NOW - 40 * DAY,
        recorded_at: NOW - 40 * DAY,
      },
    ],
  }),
  'schedule-list': () => ({
    now: NOW,
    schedules: [
      {
        id: 'hosting-a1b2',
        name: 'Cloud hosting',
        purpose: 'vendor',
        currency: 'USD',
        lines: [{ counterparty: 'cloud-hosting', amount_minor: 4900 }],
        every: 'monthly',
        day_of_month: 1,
        next_at: NOW + 9 * DAY,
        end_at: null,
        paused: false,
        runs: 3,
        last_run: {
          at: NOW - 21 * DAY,
          due_at: NOW - 21 * DAY,
          request_id: 'sch-hosting-a1b2-1',
          decision: 'allowed',
          reason: 'within_policy',
        },
        created_at: NOW - 90 * DAY,
        updated_at: NOW - 21 * DAY,
      },
    ],
  }),
}

export const previewCall: Call = async <T>(fn: GatewayFunction, input: Record<string, unknown>) => {
  const answer = ANSWERS[fn]
  if (!answer) throw new Error('This does nothing in the preview. Sign in to use it.')
  return structuredClone(answer(input)) as T
}
