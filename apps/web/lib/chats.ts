import type { Preset } from '@thrue/ai-guard/gateway'
import type { Count } from '@thrue/t3n/audit'

export type ChatMessage =
  | { role: 'user'; content: string }
  | {
      role: 'assistant'
      content: string
      redactions: Count[]
      audit_ref: string
      model: string
      seconds: number
      truncated?: boolean
      /** Placeholders the model changed or put in a link, so they were not turned back into values. */
      unrestored?: number
    }
  | { role: 'error'; content: string }

export type Chat = {
  id: string
  title: string
  updated: number
  preset: Preset
  /** Extra values to hide, such as names, comma-separated as typed. */
  terms: string
  /** The person's own standing instruction. */
  system: string
  messages: ChatMessage[]
}

/** Kept in this browser only, per account. The values are in clear text here: they never leave unredacted. */
const slot = (did: string) => `tt-chats:${did}`
export const MAX_CHATS = 50
/** sessionStorage: the conversation the chat page opens with, set by "Continue in chat". */
export const OPEN_CHAT = 'tt-chat-open'

export function loadChats(did: string): Chat[] {
  try {
    const list = JSON.parse(localStorage.getItem(slot(did)) ?? '[]')
    return Array.isArray(list) ? list.filter(c => c && typeof c.id === 'string' && Array.isArray(c.messages)) : []
  } catch {
    return []
  }
}

export function saveChats(did: string, chats: Chat[]) {
  try {
    localStorage.setItem(slot(did), JSON.stringify(chats.slice(0, MAX_CHATS)))
  } catch {
    // a full storage keeps the conversation in memory for this visit
  }
}

export const newChat = (preset: Preset = 'general'): Chat => ({
  id: crypto.randomUUID(),
  title: 'New conversation',
  updated: Date.now(),
  preset,
  terms: '',
  system: '',
  messages: [],
})

export const titleOf = (text: string) => {
  const line = text.trim().split('\n')[0]!.replace(/\s+/g, ' ')
  return line.length > 60 ? `${line.slice(0, 57)}…` : line
}

export function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86_400)} d ago`
}
