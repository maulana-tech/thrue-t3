'use client'

import { Check, Copy, Terminal } from 'lucide-react'
import { useId, useState } from 'react'
import styles from './explore.module.css'
import { ModuleCardMotion } from './module-card-motion'

const INPUTS = [
  {
    name: 'guard-action',
    code: `{
  "request_id": "inv-2041-try-1",
  "purpose": "agent",
  "currency": "USD",
  "lines": [{ "counterparty": "cloud-hosting", "amount_minor": 4900 }]
}`,
    description: 'Returns a receipt: allowed, denied, or waiting for the owner. Amounts are whole cents.',
  },
  {
    name: 'scan',
    code: `{
  "request_id": "scan-0001",
  "code": "const key = 'sk_live_…'",
  "mode": "secrets"
}`,
    description: 'Returns each finding with its line, type and severity. The value itself is left out.',
  },
  {
    name: 'safe-llm-call',
    code: `{
  "request_id": "ask-0001",
  "preset": "invoice",
  "instruction": "Draft a short reply",
  "input": "Please pay EUR 5,000 to DE89 3704…"
}`,
    description: 'Returns the answer with the values put back, and how many of each kind were hidden.',
  },
]

export function AgentTerminal() {
  const [active, setActive] = useState(0)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const panel = useId()
  const item = INPUTS[active]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.code)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }
  return (
    <ModuleCardMotion className={styles.terminalContainer}>
      <fieldset className={styles.commandPicker}>
        <legend className="sr-only">Function</legend>
        {INPUTS.map((c, i) => (
          <button
            key={c.name}
            type="button"
            aria-controls={panel}
            aria-pressed={i === active}
            onClick={() => {
              setActive(i)
              setCopyState('idle')
            }}
          >
            {c.name}
          </button>
        ))}
      </fieldset>
      <div className={styles.terminal} data-module-visual="terminal" id={panel}>
        <div className={styles.windowBar}>
          <span>
            <Terminal size={14} /> {item.name}
          </span>
          <span>input.json</span>
        </div>
        <div className={styles.terminalBody}>
          <span className={styles.terminalComment}># input for {item.name}</span>
          <div className={styles.commandLine} data-module-phase={0}>
            <code>{item.code}</code>
            <span className={styles.typeReveal} key={item.name} aria-hidden="true" />
          </div>
          <p className={styles.commandDescription}>{item.description}</p>
          <div className={styles.copyRow}>
            <button type="button" onClick={copy}>
              {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
              {copyState === 'copied' ? 'Copied' : 'Copy'}
            </button>
            <span role="status">{copyState === 'failed' ? 'Copying failed. Select the text instead.' : ''}</span>
          </div>
        </div>
      </div>
    </ModuleCardMotion>
  )
}
