'use client'

import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useId, useState } from 'react'
import styles from './explore.module.css'

const STEPS = [
  {
    id: 'policy',
    role: 'ops-guard',
    title: 'Set the rules',
    body: 'List who can be paid, and how much per payment and per day. Everything else is refused.',
  },
  {
    id: 'payments',
    role: 'ops-guard',
    title: 'Approve what is large',
    body: 'Small payments within the rules pass. Larger ones wait for you, up to 24 hours.',
  },
  {
    id: 'ask',
    role: 'ai-guard',
    title: 'Ask about an invoice',
    body: 'Paste the e-mail and ask. You see which kinds of values were hidden from the model.',
  },
  {
    id: 'scan',
    role: 'sec-guard',
    title: 'Scan a contract',
    body: 'Each finding names the line and the risk, and its excerpt leaves out the value itself.',
  },
  {
    id: 'history',
    role: 'Audit',
    title: 'Look back',
    body: 'Every call is listed with its result, without the text that was in it.',
  },
]

export function ProductTour() {
  const [active, setActive] = useState(0)
  const panel = useId()
  const note = useId()
  const step = STEPS[active]
  return (
    <div className={styles.tour}>
      <ol className={styles.tourSteps} aria-label="Tour steps">
        {STEPS.map((item, i) => (
          <li key={item.id}>
            <button
              type="button"
              aria-pressed={active === i}
              aria-controls={panel}
              onClick={() => setActive(i)}
              className={styles.tourButton}
            >
              <span className={styles.stepNumber}>{String(i + 1).padStart(2, '0')}</span>
              <span>
                <small>{item.role}</small>
                <strong>{item.title}</strong>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <div className={styles.tourPanel} id={panel}>
        <figure className={styles.productWindow}>
          <div className={styles.windowBar}>
            <span className={styles.windowDots} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>/app/{step.id}</span>
            <span className={styles.windowBrand}>THRUE-TERM</span>
          </div>
          <div key={step.id} className={styles.screenshot}>
            <Image
              src={`/landing/${step.id}.png`}
              alt={`${step.role}: ${step.title}`}
              width={1440}
              height={1000}
              sizes="(max-width: 800px) 100vw, 70vw"
              aria-describedby={note}
            />
          </div>
          <figcaption className={styles.demoCaption}>Sample data</figcaption>
        </figure>
        <div className={styles.tourDescription}>
          <div aria-live="polite" aria-atomic="true">
            <span className={styles.eyebrow}>{step.role}</span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </div>
          <div className={styles.tourArrows}>
            <button type="button" onClick={() => setActive(active - 1)} disabled={active === 0} aria-label="Previous step">
              <ArrowLeft size={18} />
            </button>
            <span>
              {active + 1} / {STEPS.length}
            </span>
            <button type="button" onClick={() => setActive(active + 1)} disabled={active === STEPS.length - 1} aria-label="Next step">
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
        <div className={styles.tourFoot}>
          <p id={note}>The screens are real. The names and numbers in them are invented.</p>
          <Link href="/app">
            Look around yourself
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  )
}
