'use client'
import {
  BadgeCheckIcon,
  CheckIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PlusIcon,
  SaveIcon,
  ShieldCheckIcon,
  Trash2Icon,
  WalletIcon,
  XIcon,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Field, Options, Submit, TextInput, useAction, useLoad } from '@/components/form'
import { Copy } from '@/components/link-parts'
import { Banner, Empty, PageHeader } from '@/components/pieces'
import { useSession } from '@/components/session'
import { Section } from '@/components/settings'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { Confirm } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import {
  type Claim,
  COUNTRIES,
  claimText,
  getIdentity,
  type Identity,
  type Kind,
  listProofs,
  type Proof,
  prove,
  proveWallet,
  removeWallet,
  revokeProof,
  setProfile,
} from '@/lib/identity'
import { day, short } from '@/lib/links'
import { cn } from '@/lib/utils'

const KINDS: { value: Kind; title: string; body: string }[] = [
  { value: 'business', title: 'Business', body: 'A company or a sole trader' },
  { value: 'person', title: 'Person', body: 'Paid as an individual' },
]
const proofUrl = (id: string) => (typeof window === 'undefined' ? `/id/${id}` : `${location.origin}/id/${id}`)

function ProfileCard({ id, onSaved }: { id: Identity; onSaved: (i: Identity) => void }) {
  const { call, preview } = useSession()
  const p = id.profile
  const [kind, setKind] = useState<Kind>(p?.kind ?? 'business')
  const [name, setName] = useState(p?.legal_name ?? '')
  const [country, setCountry] = useState(p?.country ?? 'ID')
  const [reg, setReg] = useState(p?.registration_number ?? '')
  const [tax, setTax] = useState(p?.tax_id ?? '')
  const [site, setSite] = useState(p?.website ?? '')
  const save = useAction(async () => {
    const { identity } = await setProfile(call, id.version, {
      kind,
      legal_name: name,
      country,
      ...(reg.trim() ? { registration_number: reg } : {}),
      ...(tax.trim() ? { tax_id: tax } : {}),
      ...(site.trim() ? { website: site } : {}),
    })
    onSaved(identity)
    toast.ok('Profile saved', 'Sealed in the enclave.')
    return true
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.start()
  }
  return (
    <Section
      id="profile"
      title="Profile"
      description="Sealed in the enclave. Only you read it; a proof shows a claim about it, never the profile."
      aside={<Basis tone="neutral" text="declared" hint="You say so. Nobody checks it." />}
    >
      <form onSubmit={submit} className="grid gap-5">
        <Options label="You are" value={kind} options={KINDS} onChange={setKind} disabled={preview} />
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field label={kind === 'business' ? 'Legal name' : 'Full name'} htmlFor="id-name">
            <TextInput id="id-name" required maxLength={200} readOnly={preview} value={name} onChange={e => setName(e.target.value)} />
          </Field>
          <Field label="Country" htmlFor="id-country">
            <Choice
              id="id-country"
              disabled={preview}
              value={country}
              onChange={setCountry}
              options={Object.entries(COUNTRIES).map(([value, label]) => ({ value, label }))}
              className="h-10"
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={kind === 'business' ? 'Registration number' : 'ID number'} htmlFor="id-reg" hint="Such as an NIB or UEN. Optional.">
            <TextInput id="id-reg" maxLength={64} readOnly={preview} value={reg} onChange={e => setReg(e.target.value)} />
          </Field>
          <Field label="Tax ID" htmlFor="id-tax" hint="Optional.">
            <TextInput id="id-tax" maxLength={64} readOnly={preview} value={tax} onChange={e => setTax(e.target.value)} />
          </Field>
        </div>
        <Field label="Website" htmlFor="id-site">
          <TextInput
            id="id-site"
            maxLength={200}
            readOnly={preview}
            value={site}
            onChange={e => setSite(e.target.value)}
            placeholder="Optional"
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Nobody checks these fields: a proof marks them as declared by you. What the enclave checks itself is marked checked.
        </p>
        {save.error && (
          <Banner tone="bad" role="alert">
            {save.error}
          </Banner>
        )}
        <div className="flex items-center gap-3">
          <Submit pending={save.pending} done={save.done} disabled={preview} icon={<SaveIcon />}>
            Save profile
          </Submit>
        </div>
      </form>
    </Section>
  )
}

function WalletsCard({ id, did, onChanged }: { id: Identity; did: string; onChanged: (i: Identity) => void }) {
  const { call, preview } = useSession()
  const [step, setStep] = useState('')
  const add = useAction(async () => {
    const { identity } = await proveWallet(call, did, setStep)
    onChanged(identity)
    const w = identity.wallets.at(-1)
    toast.ok('Wallet proven', w && <span className="font-mono">{short(w.address)}</span>)
  })
  const remove = useAction(async (address: string) => {
    onChanged((await removeWallet(call, address)).identity)
    toast.info('Wallet removed', <span className="font-mono">{short(address)}</span>)
  })
  return (
    <Section
      id="wallets"
      title="Wallets you control"
      description="Proven by signing a message with the wallet. No transaction, no gas."
      aside={<Basis tone="ok" text="checked" hint="The enclave verified the signature." />}
    >
      <div className="grid gap-4">
        {id.wallets.length ? (
          <ul className="divide-y rounded-lg border">
            {id.wallets.map(w => (
              <li
                key={w.address}
                className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm animate-in fade-in-0 slide-in-from-left-2 duration-300"
              >
                <BadgeCheckIcon className="size-4 text-primary animate-in zoom-in-50 duration-500" />
                <span className="font-mono text-xs" title={w.address}>
                  {short(w.address)}
                </span>
                <span className="text-xs text-muted-foreground">proven {day(w.proven_at)}</span>
                <Confirm
                  title="Remove this wallet?"
                  body="Payers whose policy asks for proven wallets will refuse it until you prove it again."
                  action="Remove wallet"
                  onConfirm={() => void remove.start(w.address)}
                >
                  <Button variant="ghost" size="sm" className="ml-auto text-destructive" disabled={preview || remove.pending}>
                    <Trash2Icon /> Remove
                  </Button>
                </Confirm>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No wallet proven yet">A payer whose policy asks for proven wallets can only pay a wallet listed here.</Empty>
        )}
        <Button variant="outline" className="justify-self-start" onClick={() => void add.start()} disabled={preview || add.pending}>
          {add.pending ? <Loader2Icon className="animate-spin" /> : <WalletIcon />}{' '}
          {add.pending ? step || 'Connecting the wallet…' : 'Prove a wallet'}
        </Button>
        {(add.error ?? remove.error) && (
          <Banner tone="bad" role="alert">
            {add.error ?? remove.error}
          </Banner>
        )}
      </div>
    </Section>
  )
}

/** The claims a person can pick, built from what their profile holds. */
function choices(id: Identity): { key: string; claim: Claim }[] {
  const p = id.profile
  const out: { key: string; claim: Claim }[] = []
  if (p) {
    out.push({ key: 'kind', claim: { type: 'kind', is: p.kind } })
    out.push({ key: 'country', claim: { type: 'country', in: [p.country] } })
    if (p.registration_number) out.push({ key: 'registered', claim: { type: 'registered' } })
    out.push({ key: 'legal_name', claim: { type: 'legal_name', is: p.legal_name } })
  }
  for (const w of id.wallets) out.push({ key: `wallet:${w.address}`, claim: { type: 'controls_wallet', address: w.address } })
  if (id.wallets.length) out.push({ key: 'not_sanctioned', claim: { type: 'not_sanctioned' } })
  const days = Math.floor((Date.now() / 1000 - id.created_at) / 86_400)
  for (const n of [30, 7]) if (id.created_at && days >= n) out.push({ key: `days:${n}`, claim: { type: 'known_for_days', at_least: n } })
  return out
}

function NewProof({ id, onDone }: { id: Identity; onDone: (p: Proof) => void }) {
  const { call, preview } = useSession()
  const options = choices(id)
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [days, setDays] = useState(30)
  const make = useAction(async () => {
    const claims = options.filter(o => picked.includes(o.key)).map(o => o.claim)
    if (!claims.length) throw new Error('Choose at least one claim.')
    const { proof } = await prove(call, claims, note.trim() || undefined, days)
    setPicked([])
    setNote('')
    onDone(proof)
    toast.ok('Proof ready', `${proof.claims.length} claim${proof.claims.length === 1 ? '' : 's'}, valid for ${days} days`)
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void make.start()
  }
  return (
    <Section
      id="share"
      title="Share a proof"
      description="Pick what the other side needs to know. They see the claims and who made them, nothing else: never the profile."
    >
      {options.length === 0 ? (
        <Empty title="Nothing to prove yet">Save your profile or prove a wallet first.</Empty>
      ) : (
        <form onSubmit={submit} className="grid gap-5">
          <fieldset disabled={preview} className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">It says</legend>
            {options.map(o => {
              const on = picked.includes(o.key)
              const checked = o.claim.type === 'controls_wallet' || o.claim.type === 'not_sanctioned' || o.claim.type === 'known_for_days'
              return (
                <label
                  key={o.key}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                    on ? 'border-primary bg-info/40' : 'hover:border-ring',
                  )}
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={on}
                    onChange={() => setPicked(ps => (on ? ps.filter(k => k !== o.key) : [...ps, o.key]))}
                  />
                  <span className="flex-1">{claimText(o.claim)}</span>
                  <span className={cn('font-mono text-[10px] uppercase', checked ? 'text-primary' : 'text-muted-foreground')}>
                    {checked ? 'checked' : 'declared'}
                  </span>
                </label>
              )
            })}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <Field label="For" htmlFor="proof-note" hint="Shown with the proof. Optional.">
              <TextInput
                id="proof-note"
                maxLength={200}
                readOnly={preview}
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="Vendor onboarding at Acme"
              />
            </Field>
            <Field label="Valid for" htmlFor="proof-days">
              <Choice
                id="proof-days"
                disabled={preview}
                value={String(days)}
                onChange={v => setDays(Number(v))}
                options={['7', '30', '90', '365'].map(d => ({ value: d, label: `${d} days` }))}
                className="h-10"
              />
            </Field>
          </div>
          {make.error && (
            <Banner tone="bad" role="alert">
              {make.error}
            </Banner>
          )}
          <Submit pending={make.pending} done={make.done} disabled={preview} icon={<PlusIcon />} className="justify-self-start">
            Make proof
          </Submit>
        </form>
      )}
    </Section>
  )
}

function Basis({ tone, text, hint }: { tone: 'ok' | 'neutral'; text: string; hint: string }) {
  return (
    <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      <Badge tone={tone} className="font-mono">
        {text}
      </Badge>
      {hint}
    </p>
  )
}

function Steps({ identity, proofs }: { identity: Identity; proofs: number }) {
  const steps = [
    {
      href: '#profile',
      title: 'Profile',
      done: !!identity.profile,
      text: identity.profile ? identity.profile.legal_name : 'Not saved yet',
    },
    {
      href: '#wallets',
      title: 'Wallets',
      done: identity.wallets.length > 0,
      text: identity.wallets.length ? `${identity.wallets.length} proven` : 'None proven yet',
    },
    { href: '#share', title: 'Proofs', done: proofs > 0, text: proofs ? `${proofs} active` : 'None shared yet' },
  ]
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((st, i) => (
        <li key={st.href}>
          <a
            href={st.href}
            className="group flex h-full items-center gap-3 rounded-xl border bg-card p-4 transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-px hover:border-ring hover:shadow-md"
          >
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full text-sm font-medium transition-colors',
                st.done ? 'bg-ok text-ok-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {st.done ? <CheckIcon className="size-4 animate-in zoom-in-50" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{st.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{st.text}</span>
            </span>
          </a>
        </li>
      ))}
    </ol>
  )
}

function ProofRow({ proof, now, onChanged }: { proof: Proof; now: number; onChanged: () => void }) {
  const { call, preview } = useSession()
  const revoke = useAction(async () => {
    await revokeProof(call, proof.id)
    toast.info('Proof revoked')
    onChanged()
  })
  const state = proof.revoked_at ? 'revoked' : proof.expires_at <= now ? 'expired' : 'valid'
  return (
    <li className="grid gap-2 px-5 py-4 sm:px-6 transition-colors animate-in fade-in-0 duration-300 hover:bg-muted/30">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state === 'valid' ? 'ok' : 'neutral'}>{state}</Badge>
        <span className="text-sm">{proof.note ?? `${proof.claims.length} claim${proof.claims.length === 1 ? '' : 's'}`}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {day(proof.issued_at)} – {day(proof.expires_at)}
        </span>
      </div>
      <ul className="grid gap-0.5 text-xs text-muted-foreground">
        {proof.claims.map(c => (
          <li key={JSON.stringify(c.claim)}>· {claimText(c.claim)}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Copy text={proofUrl(proof.id)} label="Copy proof link" />
        <Button variant="ghost" size="sm" asChild>
          <a href={`/id/${proof.id}`} target="_blank" rel="noopener">
            <ExternalLinkIcon /> Open
          </a>
        </Button>
        {state === 'valid' && (
          <Confirm
            title="Revoke this proof?"
            body="Anyone who opens its link sees it was revoked. You can make a new one at any time."
            action="Revoke proof"
            onConfirm={() => void revoke.start()}
          >
            <Button variant="ghost" size="sm" className="ml-auto text-destructive" disabled={preview || revoke.pending}>
              <XIcon /> Revoke
            </Button>
          </Confirm>
        )}
      </div>
      {revoke.error && <p className="text-xs text-destructive">{revoke.error}</p>}
    </li>
  )
}

export default function IdentityPage() {
  const { call } = useSession()
  const load = useCallback(() => getIdentity(call), [call])
  const { data, error } = useLoad(load)
  const proofs = useLoad(useCallback(() => listProofs(call), [call]))
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [made, setMade] = useState<Proof | null>(null)
  useEffect(() => {
    if (data) setIdentity(data.identity)
  }, [data])
  const now = proofs.data?.now ?? Math.floor(Date.now() / 1000)
  return (
    <>
      <PageHeader label="Account" title="Identity">
        Keep who you are sealed in the enclave, prove the wallets you get paid on, and share proofs of just the claims someone needs.
      </PageHeader>
      {(error ?? proofs.error) && (
        <Banner tone="bad" role="alert">
          {error ?? proofs.error}
        </Banner>
      )}
      {!identity || !data ? (
        <Empty title={error ? 'Could not be loaded' : 'Loading…'} />
      ) : (
        <>
          <Steps identity={identity} proofs={(proofs.data?.proofs ?? []).filter(p => !p.revoked_at && p.expires_at > now).length} />
          <div className="grid">
            <ProfileCard id={identity} onSaved={setIdentity} />
            <WalletsCard id={identity} did={data.did} onChanged={setIdentity} />
            <NewProof
              id={identity}
              onDone={p => {
                setMade(p)
                void proofs.reload()
              }}
            />
            <Section
              id="proofs"
              title="Your proofs"
              description="Anyone with the link can check one until it expires. Revoke one and its page says so at once."
              aside={
                <p className="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
                  <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />A payer whose rules ask for proven wallets pays
                  yours; an address nobody proved is refused before money moves.
                </p>
              }
            >
              {made && (
                <Banner tone="ok" role="status" className="mb-4 flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1">
                    Proof ready: <span className="font-mono">{proofUrl(made.id)}</span>
                  </span>
                  <Copy text={proofUrl(made.id)} label="Copy proof link" />
                </Banner>
              )}
              {proofs.data?.proofs.length ? (
                <ul className="-mx-5 -my-5 divide-y sm:-mx-6 sm:-my-6">
                  {proofs.data.proofs.map(p => (
                    <ProofRow key={p.id} proof={p} now={now} onChanged={() => void proofs.reload()} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{proofs.data ? 'No proofs yet. Make one above.' : 'Loading…'}</p>
              )}
            </Section>
          </div>
        </>
      )}
    </>
  )
}
