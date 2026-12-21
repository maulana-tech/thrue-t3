import { ArrowDown, ArrowRight, Bot, Globe, LockKeyhole, Server } from 'lucide-react'
import type { ReactNode } from 'react'
import styles from './explore.module.css'

function Node({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <div className={styles.routeNode}>
      {icon}
      <strong>{name}</strong>
      <span>{children}</span>
    </div>
  )
}

function Link({ children }: { children: ReactNode }) {
  return (
    <div className={styles.routeLink}>
      <span>{children}</span>
      <ArrowRight size={18} aria-hidden="true" className="max-lg:hidden" />
      <ArrowDown size={18} aria-hidden="true" className="lg:hidden" />
    </div>
  )
}

/** The way of one question, as text and boxes so it stays readable on a phone and to a screen reader. */
export function RouteDiagram() {
  return (
    <figure className={styles.architecture}>
      <div className={styles.architectureBar}>
        <span>The way of one question</span>
        <span className={styles.testnet}>Testnet design, not live yet</span>
      </div>
      <div className={styles.route}>
        <Node icon={<Globe size={22} aria-hidden="true" />} name="Your browser">
          Checks the enclave, then encrypts
        </Node>
        <Link>encrypted</Link>
        <Node icon={<Server size={22} aria-hidden="true" />} name="Our web server">
          Passes it on, cannot read it
        </Node>
        <Link>encrypted</Link>
        <div className={styles.routeEnclave}>
          <p>
            <LockKeyhole size={16} aria-hidden="true" /> Enclave on Terminal 3
          </p>
          <ul>
            <li>ai-guard</li>
            <li>ops-guard</li>
            <li>sec-guard</li>
          </ul>
          <span>Shared detectors and history</span>
        </div>
        <Link>placeholders</Link>
        <Node icon={<Bot size={22} aria-hidden="true" />} name="Model provider">
          Only for ai-guard
        </Node>
      </div>
      <figcaption className={styles.diagramFoot}>
        <p>
          The answer comes back the same way, and the enclave puts the values in before it leaves. Payments and scans end in the enclave:
          they never reach a model.
        </p>
      </figcaption>
    </figure>
  )
}
