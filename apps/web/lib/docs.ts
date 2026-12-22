import type { Call } from '@thrue/t3n/call'

/** What the enclave keeps for each document, without its text. */
export type DocMeta = {
  id: string
  name: string
  source: Source
  bytes: number
  version: number
  created_at: number
  updated_at: number
}
export type Source = 'paste' | 'text' | 'markdown' | 'csv' | 'json' | 'code' | 'pdf' | 'docx'
export type DocList = { docs: DocMeta[]; max_docs: number; max_bytes: number; used_bytes: number }

export const MAX_BYTES = 32 * 1024
export const listDocs = (call: Call) => call<DocList>('doc-list', {})
export const getDoc = (call: Call, id: string) => call<{ doc: DocMeta; text: string }>('doc-get', { id })
export const putDoc = (call: Call, doc: { id?: string; base_version?: number; name: string; source: Source; text: string }) =>
  call<{ doc: DocMeta }>('doc-put', doc)
export const deleteDoc = (call: Call, id: string) => call<{ deleted: string }>('doc-delete', { id })

export const bytesOf = (text: string) => new TextEncoder().encode(text).length
export const kib = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KiB`)

/** A document to hand from this page to a task or a chat, by id only: the text is read again there. */
export const USE_DOC = 'tt-use-doc'

const CODE = /\.(ts|tsx|js|jsx|mjs|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|sql|sol|ya?ml|toml|html|css|xml)$/i

export function sourceOf(name: string): Source | null {
  const n = name.toLowerCase()
  if (n.endsWith('.pdf')) return 'pdf'
  if (n.endsWith('.docx')) return 'docx'
  if (/\.(md|mdx)$/.test(n)) return 'markdown'
  if (/\.(csv|tsv)$/.test(n)) return 'csv'
  if (n.endsWith('.json')) return 'json'
  if (CODE.test(n)) return 'code'
  if (/\.(txt|log|text|eml)$/.test(n)) return 'text'
  return null
}

/** Pages of a PDF as text, read in this browser. A scanned PDF has no text to read. */
async function pdfText(data: ArrayBuffer) {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(data))
  const { text } = await extractText(pdf, { mergePages: false })
  return text
    .map(p => p.replace(/[ \t]+\n/g, '\n').trim())
    .filter(Boolean)
    .join('\n\n')
}

/** Paragraphs of a Word file, read from its XML in this browser. Tables come out as one cell per line. */
async function docxText(data: ArrayBuffer) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(new Uint8Array(data), { filter: f => f.name === 'word/document.xml' })
  const xml = files['word/document.xml']
  if (!xml) throw new Error('This is not a Word document.')
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml')
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const out: string[] = []
  for (const p of doc.getElementsByTagNameNS(W, 'p')) {
    let line = ''
    for (const n of p.getElementsByTagNameNS(W, '*')) {
      if (n.localName === 't') line += n.textContent ?? ''
      else if (n.localName === 'tab') line += '\t'
      else if (n.localName === 'br') line += '\n'
    }
    out.push(line)
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The text of a file, read in this browser; the file itself goes nowhere. */
export async function readFile(file: File): Promise<{ name: string; source: Source; text: string }> {
  const source = sourceOf(file.name)
  if (!source) throw new Error(`${file.name}: only text, PDF and Word (.docx) files can be read.`)
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name} is larger than 20 MB.`)
  const text =
    source === 'pdf'
      ? await pdfText(await file.arrayBuffer())
      : source === 'docx'
        ? await docxText(await file.arrayBuffer())
        : await file.text()
  if (!text.trim())
    throw new Error(source === 'pdf' ? `${file.name} has no text to read. A scanned PDF holds only pictures.` : `${file.name} is empty.`)
  if (text.includes('\u0000')) throw new Error(`${file.name} is not a text file.`)
  return { name: file.name.replace(/\.[^.]+$/, '').slice(0, 120), source, text }
}

/** Cuts a text to what one document may hold, on a line end where it can. */
export function fit(text: string): { text: string; cut: boolean } {
  if (bytesOf(text) <= MAX_BYTES) return { text, cut: false }
  let t = text
  while (bytesOf(t) > MAX_BYTES) t = t.slice(0, Math.floor(t.length * 0.95))
  const end = t.lastIndexOf('\n')
  return { text: end > t.length * 0.8 ? t.slice(0, end) : t, cut: true }
}

export const SOURCE_LABEL: Record<Source, string> = {
  paste: 'Pasted',
  text: 'Text',
  markdown: 'Markdown',
  csv: 'CSV',
  json: 'JSON',
  code: 'Code',
  pdf: 'PDF',
  docx: 'Word',
}
