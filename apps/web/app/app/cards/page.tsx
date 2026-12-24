'use client'
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  BotIcon,
  CheckIcon,
  CreditCardIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PencilIcon,
  PlusIcon,
  SendIcon,
  SnowflakeIcon,
  WalletIcon,
  XIcon,
} from 'lucide-react'
import { type FormEvent, useCallback, useMemo, useRef, useState } from 'react'
import { CardRow, CardSpending, usedShare } from '@/components/cards/card-face'
import { CardFolder } from '@/components/cards/card-folder'
import { Field, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { connectedAddress } from '@/components/link-parts'
import { Banner, Card, Empty, PageHeader, Stat } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/confirm'
import { Dialog } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import {
  CATEGORY,
  type CardInput,
  type CardsState,
  type CompanyCard,
  type Confirmed,
  confirmTransfer,
  expenseCsv,
  getCards,
  limitText,
  listSpends,
  type Merchant,
  type Movement,
  newRequestId,
  reasonText,
  resolveSpend,
  type Spend,
  type SpendStatus,
  STATUS,
  setCard,
  setProgram,
  spend,
} from '@/lib/cards'
import { money as moneyIn, parseAmount, short } from '@/lib/links'
import { cn } from '@/lib/utils'
import { connectWallet, EXPLORER_TX, isAddress, isTx, sendUsdc, untilOnChain } from '@/lib/wallet'

const usd = (minor: number) => moneyIn(minor, 'USDC')
const optAmount = (text: string, name: string) => {
  if (!text.trim()) return undefined
  const a = parseAmount(text)
  if (!a) throw new Error(`Enter ${name} such as 250.00, or leave it empty.`)
  return a
}
const when = (t: number) =>
  new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** The chain's answer as an error, or the confirmed result. */
function confirmed(r: Confirmed) {
  if (r.status === 'failed') throw new Error(reasonText(r.code))
  return r
}

/** The browser wallet must be the card account before it pays or withdraws. */
async function asCardAccount(treasury: string, signal?: AbortSignal) {
  const from = (await connectWallet(signal)).toLowerCase()
  if (from !== treasury) throw new Error(`Switch your wallet to the card account ${short(treasury)}: it is now on ${short(from)}.`)
}

function TxOrWallet({
  label,
  busy,
  onWallet,
  onTx,
  walletLabel,
  disabled,
}: {
  label: string
  busy: boolean
  onWallet: () => void
  onTx: (tx: string) => void
  walletLabel: string
  disabled?: boolean
}) {
  const [tx, setTx] = useState('')
  return (
    <div className="grid gap-3">
      <Button type="button" onClick={onWallet} disabled={busy || disabled}>
        <WalletIcon /> {walletLabel}
      </Button>
      <form
        className="grid gap-1.5"
        onSubmit={e => {
          e.preventDefault()
          if (!isTx(tx.trim())) return toast.bad('Not a transaction hash', 'It is 0x and 64 hex characters.')
          onTx(tx.trim())
        }}
      >
        <label htmlFor={`${label}-tx`} className="text-xs text-muted-foreground">
          Or paste the hash of a transfer already made
        </label>
        <div className="flex gap-2">
          <TextInput id={`${label}-tx`} value={tx} onChange={e => setTx(e.target.value)} placeholder="0x…" className="font-mono text-xs" />
          <Button type="submit" variant="outline" disabled={busy || disabled}>
            Check
          </Button>
        </div>
      </form>
    </div>
  )
}

function SetupCard({ current, onDone }: { current?: string; onDone: () => void }) {
  const { call, preview } = useSession()
  const [treasury, setTreasury] = useState(current ?? '')
  const save = useAction(async () => {
    if (!isAddress(treasury.trim())) throw new Error('The card account is a 0x wallet address.')
    await setProgram(call, treasury.trim())
    toast.ok('Card account set', short(treasury.trim().toLowerCase()))
    onDone()
  })
  const mine = useAction(async () => {
    const a = await connectedAddress()
    if (!a) throw new Error('No wallet in this browser. Paste the address instead.')
    setTreasury(a)
  })
  return (
    <Card
      title={current ? 'Card account' : 'Set up your card account'}
      description="The wallet every card is paid from. Use a wallet of its own, such as a second MetaMask account, so its money is only the cards’ money."
    >
      <form
        className="grid gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void save.start()
        }}
      >
        <Field label="Card account" htmlFor="treasury" hint="It can change only while it holds nothing for the cards.">
          <div className="flex gap-2">
            <TextInput
              id="treasury"
              required
              value={treasury}
              onChange={e => setTreasury(e.target.value)}
              placeholder="0x…"
              className="font-mono text-xs"
            />
            <Button type="button" variant="outline" onClick={() => void mine.start()} disabled={mine.pending || preview}>
              Use my wallet
            </Button>
          </div>
        </Field>
        {(save.error || mine.error) && (
          <Banner tone="bad" role="alert">
            {save.error ?? mine.error}
          </Banner>
        )}
        <Submit pending={save.pending} done={save.done} disabled={preview} icon={<CheckIcon />} className="justify-self-start">
          Save card account
        </Submit>
      </form>
    </Card>
  )
}

function MoneyDialog({
  kind,
  state,
  onClose,
  onDone,
}: {
  kind: 'deposit' | 'withdrawal' | null
  state: CardsState
  onClose: () => void
  onDone: () => void
}) {
  const { call, preview } = useSession()
  const program = state.program
  const [amount, setAmount] = useState('')
  const [to, setTo] = useState('')
  const [step, setStep] = useState<string | null>(null)
  const waiting = useRef<AbortController | null>(null)
  const treasury = program?.treasury ?? ''
  const run = useAction(async (how: 'wallet' | string) => {
    if (!kind || !program) return
    const deposit = kind === 'deposit'
    if (!deposit && !isAddress(to.trim())) throw new Error('Enter the 0x address the money goes to.')
    let tx = how
    if (how === 'wallet') {
      const minor = parseAmount(amount)
      if (!minor) throw new Error('Enter the amount, such as 500.00.')
      if (!deposit && minor > program.unallocated_minor)
        throw new Error(
          `Only ${usd(Math.max(0, program.unallocated_minor))} is free: the rest is on the cards. Lower a card’s budget first.`,
        )
      waiting.current = new AbortController()
      if (!deposit) await asCardAccount(treasury, waiting.current.signal)
      tx = await sendUsdc(deposit ? treasury : to.trim(), minor, setStep, undefined, waiting.current.signal)
    }
    setStep('Waiting for the chain…')
    const r = confirmed(
      await untilOnChain(() =>
        confirmTransfer(call, deposit ? { kind: 'deposit', tx } : { kind: 'withdrawal', tx, to: to.trim().toLowerCase() }),
      ),
    )
    const m = r.movement as Movement
    if (m.status === 'counted') toast.ok(deposit ? 'Deposit counted' : 'Withdrawal recorded', usd(m.amount_minor))
    else toast.bad('Recorded, not counted', reasonText(m.reason))
    setAmount('')
    onDone()
    onClose()
  })
  const busy = run.pending
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={o => {
        if (!o) {
          waiting.current?.abort()
          setStep(null)
          onClose()
        }
      }}
      title={kind === 'deposit' ? 'Deposit to the card account' : 'Withdraw from the card account'}
      description={
        kind === 'deposit'
          ? `Send USDC from another wallet to ${short(treasury)}. It counts once the enclave reads it on chain.`
          : 'Send USDC from the card account to another wallet. Only money no card’s budget claims can go.'
      }
    >
      <div className="grid gap-4">
        <Field label="Amount in USDC" htmlFor="move-amount">
          <TextInput id="move-amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="500.00" />
        </Field>
        {kind === 'withdrawal' && (
          <Field label="To" htmlFor="move-to" hint="Your main wallet, usually.">
            <TextInput id="move-to" value={to} onChange={e => setTo(e.target.value)} placeholder="0x…" className="font-mono text-xs" />
          </Field>
        )}
        <TxOrWallet
          label={kind ?? 'move'}
          busy={busy}
          disabled={preview}
          walletLabel={kind === 'deposit' ? 'Send from my wallet' : 'Send from the card account'}
          onWallet={() => void run.start('wallet')}
          onTx={tx => void run.start(tx)}
        />
        {busy && step && <p className="text-sm text-muted-foreground">{step}</p>}
        {run.error && (
          <Banner tone="bad" role="alert">
            {run.error}
          </Banner>
        )}
      </div>
    </Dialog>
  )
}

function CardForm({
  card,
  categories,
  open,
  onClose,
  onDone,
}: {
  card: CompanyCard | null
  categories: string[]
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const { call } = useSession()
  const amountText = (n?: number) => (n ? (n / 100).toFixed(2) : '')
  const [name, setName] = useState(card?.name ?? '')
  const [holder, setHolder] = useState(card?.holder ?? '')
  const [agent, setAgent] = useState(card?.agent ?? '')
  const [budget, setBudget] = useState(amountText(card?.budget_minor))
  const [perSpend, setPerSpend] = useState(amountText(card?.limits.per_spend_max))
  const [daily, setDaily] = useState(amountText(card?.limits.daily_max))
  const [monthly, setMonthly] = useState(amountText(card?.limits.monthly_max))
  const [approve, setApprove] = useState(amountText(card?.limits.approve_above))
  const [merchants, setMerchants] = useState((card?.merchants ?? []).map(m => `${m.address}${m.name ? ` ${m.name}` : ''}`).join('\n'))
  const [cats, setCats] = useState<string[]>(card?.categories ?? [])
  const save = useAction(async () => {
    const b = budget.trim() ? parseAmount(budget) : 0
    if (b === null) throw new Error('Enter the budget such as 1000.00.')
    const list: Merchant[] = []
    for (const line of merchants
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)) {
      const [address, ...rest] = line.split(/\s+/)
      if (!isAddress(address ?? '')) throw new Error(`Each merchant line starts with a 0x address: “${line.slice(0, 30)}”.`)
      list.push({ address: address as string, ...(rest.length ? { name: rest.join(' ').slice(0, 60) } : {}) })
    }
    if (agent.trim() && !/^did:t3n:[0-9a-f]{40}$/.test(agent.trim()))
      throw new Error('The agent is a T3N DID: did:t3n: and 40 hex characters.')
    const input: CardInput = {
      ...(card ? { id: card.id, status: card.status } : {}),
      name: name.trim(),
      ...(holder.trim() ? { holder: holder.trim() } : {}),
      ...(agent.trim() ? { agent: agent.trim() } : {}),
      budget_minor: b,
      limits: {
        ...(optAmount(perSpend, 'a limit') ? { per_spend_max: optAmount(perSpend, 'a limit') } : {}),
        ...(optAmount(daily, 'a limit') ? { daily_max: optAmount(daily, 'a limit') } : {}),
        ...(optAmount(monthly, 'a limit') ? { monthly_max: optAmount(monthly, 'a limit') } : {}),
        ...(optAmount(approve, 'an amount') ? { approve_above: optAmount(approve, 'an amount') } : {}),
      },
      merchants: list,
      categories: cats,
    }
    const r = await setCard(call, input)
    toast.ok(card ? 'Card updated' : 'Card created', r.card.name)
    onDone()
    onClose()
  })
  return (
    <Dialog
      open={open}
      onOpenChange={o => !o && onClose()}
      title={card ? `Edit ${card.name}` : 'New card'}
      description="Its budget comes out of the card account’s free money. Every spend is checked against these rules inside the enclave."
      className="max-w-2xl"
    >
      <form
        className="grid gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void save.start()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="card-name">
            <TextInput
              id="card-name"
              required
              maxLength={60}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Marketing"
            />
          </Field>
          <Field label="Held by" htmlFor="card-holder">
            <TextInput
              id="card-holder"
              maxLength={80}
              value={holder}
              onChange={e => setHolder(e.target.value)}
              placeholder="Optional: Rina, Ads team"
            />
          </Field>
        </div>
        <Field label="Budget in USDC" htmlFor="card-budget" hint="What the card can spend in all. Lower it to give money back.">
          <TextInput
            id="card-budget"
            inputMode="decimal"
            value={budget}
            onChange={e => setBudget(e.target.value)}
            placeholder="1000.00"
            className="max-w-48"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Per spend" htmlFor="card-per">
            <TextInput id="card-per" inputMode="decimal" value={perSpend} onChange={e => setPerSpend(e.target.value)} placeholder="Any" />
          </Field>
          <Field label="Per day" htmlFor="card-day">
            <TextInput id="card-day" inputMode="decimal" value={daily} onChange={e => setDaily(e.target.value)} placeholder="Any" />
          </Field>
          <Field label="Per month" htmlFor="card-month">
            <TextInput id="card-month" inputMode="decimal" value={monthly} onChange={e => setMonthly(e.target.value)} placeholder="Any" />
          </Field>
          <Field label="You approve above" htmlFor="card-approve">
            <TextInput
              id="card-approve"
              inputMode="decimal"
              value={approve}
              onChange={e => setApprove(e.target.value)}
              placeholder="Never"
            />
          </Field>
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Categories</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map(k => (
              <button
                key={k}
                type="button"
                aria-pressed={cats.includes(k)}
                onClick={() => setCats(c => (c.includes(k) ? c.filter(x => x !== k) : [...c, k]))}
                className={cn(
                  'h-7 rounded-full border px-3 text-xs transition-colors',
                  cats.includes(k) ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                )}
              >
                {CATEGORY[k] ?? k}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">None chosen: any category.</p>
        </fieldset>
        <Field
          label="Merchants it may pay"
          htmlFor="card-merchants"
          hint="One per line: the 0x address, then a name. Empty: any merchant not on the sanctions list."
        >
          <textarea
            id="card-merchants"
            rows={3}
            value={merchants}
            onChange={e => setMerchants(e.target.value)}
            placeholder="0x97f4…b51f Ad network"
            className="min-h-20 w-full rounded-md border bg-transparent px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
        <Field
          label="Agent"
          htmlFor="card-agent"
          hint="An agent with this DID can spend on this card, and on no other, within its rules. Give it Card spends on the Agents page."
        >
          <TextInput
            id="card-agent"
            value={agent}
            onChange={e => setAgent(e.target.value)}
            placeholder="Optional: did:t3n:…"
            className="font-mono text-xs"
          />
        </Field>
        {save.error && (
          <Banner tone="bad" role="alert">
            {save.error}
          </Banner>
        )}
        <Submit pending={save.pending} done={save.done} icon={card ? <CheckIcon /> : <PlusIcon />} className="justify-self-start">
          {card ? 'Save card' : 'Create card'}
        </Submit>
      </form>
    </Dialog>
  )
}

function SpendDialog({
  card,
  treasury,
  onClose,
  onDone,
}: {
  card: CompanyCard | null
  treasury: string
  onClose: () => void
  onDone: (s: Spend) => void
}) {
  const { call } = useSession()
  const [step, setStep] = useState<string | null>(null)
  const waiting = useRef<AbortController | null>(null)
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [memo, setMemo] = useState('')
  const requestId = useRef(newRequestId())
  const cats = card?.categories.length ? card.categories : Object.keys(CATEGORY)
  // pay: the card account sends it straight away once the enclave authorizes it; hold: authorize now, pay later
  const ask = useAction(async (how: 'pay' | 'hold') => {
    if (!card) return
    const to = merchant.trim()
    if (!isAddress(to)) throw new Error('The merchant is a 0x wallet address: a card pays on chain.')
    const minor = parseAmount(amount)
    if (!minor) throw new Error('Enter the amount, such as 49.00.')
    const r = await spend(call, {
      request_id: requestId.current,
      card: card.id,
      merchant: to,
      amount_minor: minor,
      category: category || cats[0] || 'other',
      ...(memo.trim() ? { memo: memo.trim() } : {}),
    })
    requestId.current = newRequestId()
    let s = r.spend
    if (s.status === 'declined') toast.bad('Declined by the enclave', reasonText(s.reason))
    else if (s.status === 'pending_approval')
      toast.info('Held, waits for your approval', `${usd(s.amount_minor)}. Pay it once you approve it.`)
    else if (how === 'hold') toast.ok('Authorized and held', `${usd(s.amount_minor)}. Pay it from the card account below.`)
    else {
      onDone(s)
      // the spend stays authorized if the wallet step fails: it can be paid or voided from the list
      waiting.current = new AbortController()
      await asCardAccount(treasury, waiting.current.signal)
      const tx = await sendUsdc(s.merchant, s.amount_minor, setStep, undefined, waiting.current.signal)
      setStep('Waiting for the chain…')
      const done = confirmed(await untilOnChain(() => confirmTransfer(call, { kind: 'settle', tx, spend: s.id })))
      s = done.spend ?? s
      toast.ok('Paid', `${usd(s.amount_minor)} to ${s.merchant_name ?? short(s.merchant)}, settled on chain`)
    }
    setStep(null)
    setAmount('')
    setMemo('')
    onDone(s)
    onClose()
  })
  return (
    <Dialog
      open={card !== null}
      onOpenChange={o => !o && onClose()}
      title={card ? `Pay with ${card.name}` : 'Pay'}
      description={card ? `${usd(card.remaining_minor)} left. ${limitText(card.limits, usd)}.` : undefined}
    >
      <form
        className="grid gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void ask.start('pay')
        }}
      >
        <Field
          label="Pay or send to"
          htmlFor="spend-merchant"
          hint={card?.merchants.length ? 'This card pays only these.' : 'Any 0x wallet: a shop, a supplier, a person.'}
        >
          {card?.merchants.length ? (
            <select
              id="spend-merchant"
              value={merchant}
              onChange={e => setMerchant(e.target.value)}
              className="h-9 rounded-md border bg-transparent px-2 text-sm"
              required
            >
              <option value="">Choose a merchant</option>
              {card.merchants.map(m => (
                <option key={m.address} value={m.address}>
                  {m.name ?? short(m.address)} · {short(m.address)}
                </option>
              ))}
            </select>
          ) : (
            <TextInput
              id="spend-merchant"
              value={merchant}
              onChange={e => setMerchant(e.target.value)}
              placeholder="0x…"
              className="font-mono text-xs"
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount in USDC" htmlFor="spend-amount">
            <TextInput
              id="spend-amount"
              inputMode="decimal"
              required
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="49.00"
            />
          </Field>
          <Field label="Category" htmlFor="spend-category">
            <select
              id="spend-category"
              value={category || cats[0]}
              onChange={e => setCategory(e.target.value)}
              className="h-9 rounded-md border bg-transparent px-2 text-sm"
            >
              {cats.map(k => (
                <option key={k} value={k}>
                  {CATEGORY[k] ?? k}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="What it is for" htmlFor="spend-memo">
          <TextInput
            id="spend-memo"
            maxLength={200}
            value={memo}
            onChange={e => setMemo(e.target.value)}
            placeholder="Optional: Launch campaign"
          />
        </Field>
        {ask.error && (
          <Banner tone="bad" role="alert">
            {ask.error}
          </Banner>
        )}
        {ask.pending && step && <p className="text-sm text-muted-foreground">{step}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Submit pending={ask.pending} icon={<SendIcon />}>
            Pay now
          </Submit>
          <Button type="button" variant="outline" onClick={() => void ask.start('hold')} disabled={ask.pending}>
            <CreditCardIcon /> Authorize only
          </Button>
          {ask.pending && (
            <Button type="button" variant="ghost" onClick={() => waiting.current?.abort()}>
              Stop waiting
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          The enclave checks the card’s rules first. Pay now then sends the USDC from the card account {short(treasury)} with your wallet,
          and the spend counts as paid once the chain shows it.
        </p>
      </form>
    </Dialog>
  )
}

function CardDetail({
  card,
  spends,
  onSpend,
  onEdit,
  onChanged,
}: {
  card: CompanyCard
  spends: Spend[]
  onSpend: () => void
  onEdit: () => void
  onChanged: () => void
}) {
  const { call, preview } = useSession()
  const status = useAction(async (next: 'active' | 'frozen' | 'closed') => {
    await setCard(call, {
      id: card.id,
      name: card.name,
      ...(card.holder ? { holder: card.holder } : {}),
      ...(card.agent ? { agent: card.agent } : {}),
      status: next,
      budget_minor: card.budget_minor,
      limits: card.limits,
      merchants: card.merchants,
      categories: card.categories,
    })
    toast.info(next === 'frozen' ? 'Card frozen' : next === 'closed' ? 'Card closed' : 'Card active', card.name)
    onChanged()
  })
  const closed = card.status === 'closed'
  const share = usedShare(card)
  const now = Math.floor(Date.now() / 1000)
  const rules: [string, string][] = [
    ['Budget', usd(card.budget_minor)],
    ['Per spend', card.limits.per_spend_max ? usd(card.limits.per_spend_max) : 'Any'],
    [
      'Per day',
      card.limits.daily_max ? `${usd(card.used_today_minor)} of ${usd(card.limits.daily_max)}` : `${usd(card.used_today_minor)} today`,
    ],
    [
      'Per month',
      card.limits.monthly_max
        ? `${usd(card.used_this_month_minor)} of ${usd(card.limits.monthly_max)}`
        : `${usd(card.used_this_month_minor)} this month`,
    ],
    ['You approve above', card.limits.approve_above ? usd(card.limits.approve_above) : 'Never'],
    ['Merchants', card.merchants.length ? card.merchants.map(m => m.name ?? short(m.address)).join(', ') : 'Any, screened'],
    ['Categories', card.categories.length ? card.categories.map(k => CATEGORY[k] ?? k).join(', ') : 'Any'],
    ['Agent', card.agent ? short(card.agent.replace('did:t3n:', '0x')) : 'None'],
  ]
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
      <div className="grid content-start gap-4">
        <CardFolder card={card} className="mx-auto" />
        <p className="-mt-2 text-center text-xs text-muted-foreground">Press the card to take it out. The eye shows its id.</p>
        <div className="grid gap-1.5">
          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>
              {usd(card.spent_minor)} paid · {usd(card.held_minor)} held
            </span>
            <span>{Math.round(share * 100)}% used</span>
          </div>
          <div className="flex h-1.5 overflow-hidden rounded-full bg-border">
            <span
              className="h-full bg-primary"
              style={{ width: `${card.budget_minor ? (card.spent_minor / card.budget_minor) * 100 : 0}%` }}
            />
            <span
              className="h-full bg-primary/40"
              style={{ width: `${card.budget_minor ? (card.held_minor / card.budget_minor) * 100 : 0}%` }}
            />
          </div>
        </div>
        {!closed && (
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Pay', icon: <SendIcon />, on: onSpend, off: card.status !== 'active' },
              { label: 'Edit', icon: <PencilIcon />, on: onEdit, off: false },
              {
                label: card.status === 'frozen' ? 'Unfreeze' : 'Freeze',
                icon: <SnowflakeIcon />,
                on: () => void status.start(card.status === 'frozen' ? 'active' : 'frozen'),
                off: status.pending,
              },
            ].map(a => (
              <button
                key={a.label}
                type="button"
                onClick={a.on}
                disabled={a.off || preview}
                className="grid place-items-center gap-1.5 rounded-xl border py-3 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50 [&_svg]:size-4"
              >
                {a.icon}
                {a.label}
              </button>
            ))}
            <Confirm
              title={`Close ${card.name}?`}
              body="What it did not spend goes back to the card account’s free money. A closed card cannot be opened again."
              action="Close card"
              onConfirm={() => void status.start('closed')}
            >
              <button
                type="button"
                disabled={status.pending || preview || card.held_minor > 0}
                title={card.held_minor > 0 ? 'Pay or void its held spends first' : undefined}
                className="grid place-items-center gap-1.5 rounded-xl border py-3 text-xs font-medium text-destructive transition-colors hover:bg-muted disabled:opacity-50 [&_svg]:size-4"
              >
                <XIcon />
                Close
              </button>
            </Confirm>
          </div>
        )}
        {status.error && <p className="text-xs text-destructive">{status.error}</p>}
      </div>
      <div className="grid content-start gap-6">
        <section>
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">Rules the enclave checks</h3>
          <dl className="divide-y rounded-xl border text-sm">
            {rules.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="whitespace-nowrap text-muted-foreground">{k}</dt>
                <dd className="min-w-0 truncate text-right font-medium tabular-nums" title={v}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">Last seven days</h3>
          <div className="rounded-xl border px-4 py-4">
            <CardSpending spends={spends.filter(s => s.card === card.id)} now={now} />
          </div>
        </section>
      </div>
    </div>
  )
}

function SpendRow({ s, card, treasury, onChanged }: { s: Spend; card?: CompanyCard; treasury: string; onChanged: () => void }) {
  const { call, preview } = useSession()
  const [step, setStep] = useState<string | null>(null)
  const [paste, setPaste] = useState(false)
  const [tx, setTx] = useState('')
  const waiting = useRef<AbortController | null>(null)
  const act = useAction(async (action: 'approve' | 'decline' | 'void') => {
    await resolveSpend(call, { spend: s.id, action })
    toast.info(action === 'approve' ? 'Approved' : action === 'decline' ? 'Declined' : 'Voided', usd(s.amount_minor))
    onChanged()
  })
  const pay = useAction(async (pasted?: string) => {
    let hash = pasted
    if (!hash) {
      waiting.current = new AbortController()
      await asCardAccount(treasury, waiting.current.signal)
      hash = await sendUsdc(s.merchant, s.amount_minor, setStep, undefined, waiting.current.signal)
    }
    setStep('Waiting for the chain…')
    confirmed(await untilOnChain(() => confirmTransfer(call, { kind: 'settle', tx: hash as string, spend: s.id })))
    toast.ok('Paid and settled', `${usd(s.amount_minor)} to ${s.merchant_name ?? short(s.merchant)}`)
    setStep(null)
    onChanged()
  })
  const st = STATUS[s.status]
  return (
    <li className="grid gap-2 p-4 text-sm">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{s.merchant_name ?? short(s.merchant)}</span>
            <Badge tone={st.tone}>{st.label}</Badge>
            {s.agent && (
              <Badge tone="outline">
                <BotIcon /> agent
              </Badge>
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {card?.name ?? s.card} · {CATEGORY[s.category] ?? s.category} · {when(s.requested_at)}
            {s.memo && ` · ${s.memo}`}
          </p>
          {s.reason && <p className="mt-1 text-xs text-destructive">{reasonText(s.reason)}</p>}
        </div>
        <p className="font-medium tabular-nums">{usd(s.amount_minor)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {s.status === 'pending_approval' && (
          <>
            <Button size="sm" onClick={() => void act.start('approve')} disabled={act.pending || preview}>
              <CheckIcon /> Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => void act.start('decline')}
              disabled={act.pending || preview}
            >
              <XIcon /> Decline
            </Button>
          </>
        )}
        {s.status === 'authorized' && (
          <>
            <Button size="sm" onClick={() => void pay.start()} disabled={pay.pending || preview}>
              <WalletIcon /> Pay from the card account
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPaste(p => !p)} disabled={pay.pending || preview}>
              Paste a hash
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void act.start('void')} disabled={act.pending || pay.pending || preview}>
              Void
            </Button>
            {pay.pending && (
              <Button size="sm" variant="ghost" onClick={() => waiting.current?.abort()}>
                Stop waiting
              </Button>
            )}
          </>
        )}
        {s.settlement && (
          <a
            href={`${EXPLORER_TX}${s.settlement.tx}`}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            On chain <ExternalLinkIcon className="size-3" />
          </a>
        )}
      </div>
      {paste && s.status === 'authorized' && (
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault()
            if (isTx(tx.trim())) void pay.start(tx.trim())
          }}
        >
          <TextInput
            value={tx}
            onChange={e => setTx(e.target.value)}
            placeholder="0x… the card account’s transfer"
            className="font-mono text-xs"
            aria-label="Transaction hash"
          />
          <Button type="submit" size="sm" variant="outline" disabled={pay.pending}>
            Check
          </Button>
        </form>
      )}
      {pay.pending && step && <p className="text-xs text-muted-foreground">{step}</p>}
      {(act.error || pay.error) && <p className="text-xs text-destructive">{act.error ?? pay.error}</p>}
    </li>
  )
}

const FILTERS: { value: SpendStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending_approval', label: 'Waits for you' },
  { value: 'authorized', label: 'To pay' },
  { value: 'settled', label: 'Paid' },
  { value: 'declined', label: 'Declined' },
]

export default function CardsPage() {
  const { call, preview } = useSession()
  const loadCards = useCallback(() => getCards(call), [call])
  const cards = useLoad(loadCards)
  const loadSpends = useCallback(() => listSpends(call), [call])
  const spends = useLoad(loadSpends)
  const [editing, setEditing] = useState<CompanyCard | 'new' | null>(null)
  const [spending, setSpending] = useState<CompanyCard | null>(null)
  const [moving, setMoving] = useState<'deposit' | 'withdrawal' | null>(null)
  const [filter, setFilter] = useState<SpendStatus | 'all'>('all')
  const [editAccount, setEditAccount] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  // T3N can answer a read straight after a write with the value before it, so the page reads once, a moment later.
  // One read, not two: a trial user has 30 calls a minute, and each call costs credits.
  const reload = () => {
    setTimeout(() => {
      void cards.reload()
      void spends.reload()
    }, 1200)
  }
  const state = cards.data
  const program = state?.program
  const shown = state?.cards.find(c => c.id === selected) ?? state?.cards.find(c => c.status !== 'closed') ?? state?.cards[0]
  const byId = useMemo(() => new Map((state?.cards ?? []).map(c => [c.id, c])), [state])
  const list = (spends.data?.spends ?? []).filter(s => filter === 'all' || s.status === filter)
  const waiting = (spends.data?.spends ?? []).filter(s => s.status === 'pending_approval').length
  const download = () => {
    const csv = expenseCsv(spends.data?.spends ?? [], state?.cards ?? [], state?.chain.explorer ?? EXPLORER_TX)
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `card-expenses-${new Date().toISOString().slice(0, 10)}.csv`,
    })
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <>
      <PageHeader label="Pay" title="Cards">
        Company cards with budgets, limits and allowed merchants. The enclave authorizes every spend against the card’s rules and holds its
        amount; the card account pays the merchant in USDC, and a spend counts as paid only when the chain shows that exact transfer.
      </PageHeader>
      {cards.error ? (
        <Banner tone="bad" role="alert">
          {cards.error}
        </Banner>
      ) : !state ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !program?.treasury ? (
        <div className="grid max-w-2xl gap-4">
          <SetupCard onDone={reload} />
          <Banner tone="info">
            The enclave never holds a key, so it cannot move money itself: it decides, holds and checks, and the card account’s own wallet
            signs each payment. Base Sepolia testnet only.
          </Banner>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Card account"
              value={usd(program.balance_minor)}
              hint={<span className="font-mono">{short(program.treasury)}</span>}
              icon={<WalletIcon />}
            />
            <Stat label="Free to give a card" value={usd(program.unallocated_minor)} hint={`${usd(program.allocated_minor)} on cards`} />
            <Stat label="Held" value={usd(program.held_minor)} hint="Authorized, not paid yet" />
            <Stat label="Spent" value={usd(program.spent_minor)} hint={`${usd(program.deposited_minor)} deposited in all`} />
          </div>
          {program.unallocated_minor < 0 && (
            <Banner tone="warn">
              More left the card account than was free. Lower a card’s budget or deposit {usd(-program.unallocated_minor)} so the cards are
              covered.
            </Banner>
          )}
          {waiting > 0 && (
            <Banner tone="warn" className="flex flex-wrap items-center gap-3">
              <span className="flex-1">
                {waiting} spend{waiting === 1 ? '' : 's'} wait{waiting === 1 ? 's' : ''} for your approval.
              </span>
              <Button size="sm" variant="outline" onClick={() => setFilter('pending_approval')}>
                Show
              </Button>
            </Banner>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setEditing('new')} disabled={preview}>
              <PlusIcon /> New card
            </Button>
            <Button variant="outline" onClick={() => setMoving('deposit')} disabled={preview}>
              <ArrowDownToLineIcon /> Deposit
            </Button>
            <Button variant="outline" onClick={() => setMoving('withdrawal')} disabled={preview}>
              <ArrowUpFromLineIcon /> Withdraw
            </Button>
            <Button variant="ghost" onClick={() => setEditAccount(e => !e)}>
              Card account
            </Button>
          </div>
          {editAccount && <SetupCard current={program.treasury} onDone={reload} />}
          <Card
            title="Cards"
            description={`${state.cards.filter(c => c.status !== 'closed').length} open · ${usd(program.allocated_minor)} in budgets`}
          >
            {state.cards.length === 0 ? (
              <Empty title="No cards yet">
                {program.unallocated_minor > 0
                  ? 'Create one and give it a budget.'
                  : 'Deposit USDC to the card account first, then give a card a budget out of it.'}
              </Empty>
            ) : (
              <div className="grid gap-6 xl:grid-cols-[18rem_1fr]">
                <div className="grid content-start gap-1">
                  {state.cards.map(c => (
                    <CardRow key={c.id} card={c} selected={c.id === shown?.id} onSelect={() => setSelected(c.id)} />
                  ))}
                </div>
                {shown && (
                  <CardDetail
                    key={shown.id}
                    card={shown}
                    spends={spends.data?.spends ?? []}
                    onSpend={() => setSpending(shown)}
                    onEdit={() => setEditing(shown)}
                    onChanged={reload}
                  />
                )}
              </div>
            )}
          </Card>
          <div className="grid items-start gap-6 xl:grid-cols-[1fr_minmax(0,22rem)]">
            <Card
              title="Spends"
              description="Every request, also the declined ones. Paid spends are your expense report."
              flush
              actions={
                <Button size="sm" variant="outline" onClick={download} disabled={!spends.data?.spends.some(s => s.status === 'settled')}>
                  <DownloadIcon /> Expenses CSV
                </Button>
              }
            >
              <div className="flex flex-wrap gap-1.5 border-b px-4 py-3">
                {FILTERS.map(f => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={filter === f.value}
                    onClick={() => setFilter(f.value)}
                    className={cn(
                      'h-7 rounded-full border px-3 text-xs transition-colors',
                      filter === f.value ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {spends.error ? (
                <p className="p-4 text-sm text-destructive">{spends.error}</p>
              ) : !spends.data ? (
                <p className="p-4 text-sm text-muted-foreground">Loading…</p>
              ) : list.length === 0 ? (
                <div className="p-4">
                  <Empty title="Nothing here">Spend on a card, or let its agent ask.</Empty>
                </div>
              ) : (
                <ul className="divide-y">
                  {list.map(s => (
                    <SpendRow key={s.id} s={s} card={byId.get(s.card)} treasury={program.treasury} onChanged={reload} />
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Card account" description="Money in and out, as the chain shows it." flush>
              {!spends.data?.movements.length ? (
                <p className="p-4 text-sm text-muted-foreground">No deposits yet.</p>
              ) : (
                <ul className="divide-y">
                  {spends.data.movements.map(m => (
                    <li key={m.tx} className="grid gap-1 px-4 py-3 text-xs">
                      <p className="flex items-center gap-2">
                        <Badge tone={m.status === 'counted' ? (m.kind === 'deposit' ? 'ok' : 'neutral') : 'warn'}>
                          {m.kind === 'deposit' ? 'Deposit' : 'Withdrawal'}
                        </Badge>
                        <span className="font-medium tabular-nums">{usd(m.amount_minor)}</span>
                        <a
                          href={`${EXPLORER_TX}${m.tx}`}
                          target="_blank"
                          rel="noopener"
                          className="ml-auto text-muted-foreground hover:underline"
                        >
                          <ExternalLinkIcon className="size-3" />
                        </a>
                      </p>
                      <p className="font-mono text-muted-foreground">
                        {m.kind === 'deposit' ? `from ${short(m.from)}` : `to ${short(m.to)}`} · {when(m.at)}
                      </p>
                      {m.reason && <p className="text-destructive">Not counted: {reasonText(m.reason)}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <MoneyDialog kind={moving} state={state} onClose={() => setMoving(null)} onDone={reload} />
          {editing !== null && (
            <CardForm
              key={editing === 'new' ? 'new' : editing.id}
              open
              card={editing === 'new' ? null : editing}
              categories={state.categories}
              onClose={() => setEditing(null)}
              onDone={reload}
            />
          )}
          <SpendDialog card={spending} treasury={program.treasury} onClose={() => setSpending(null)} onDone={reload} />
        </>
      )}
    </>
  )
}
