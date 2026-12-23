import type { SourceFile } from '@thrue/sec-guard'

/** What one scan call takes: 32 KiB and 100 files in all. */
export const BATCH_BYTES = 32 * 1024
export const BATCH_FILES = 100
/** At most this many files a run, so one run cannot use up the account's calls. */
export const MAX_FILES = 400

const TEXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|json|py|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|zsh|env|ya?ml|toml|ini|cfg|conf|properties|sql|graphql|gql|tf|tfvars|hcl|vue|svelte|astro|html|css|scss|md|mdx|txt|xml|gradle|dockerfile|sol|move|ex|exs|dart|lua|r|pl|ps1)$/i
const NAMES = /(^|\/)(\.env(\..+)?|Dockerfile|Makefile|Procfile|\.npmrc|\.pypirc|\.netrc|config|credentials)$/i
const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|\.next|vendor|target|coverage|__pycache__|\.venv|venv)\//
const LOCK = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock)$/

export const scannable = (path: string) =>
  path.length <= 300 && !SKIP.test(path) && !LOCK.test(path) && (TEXT.test(path) || NAMES.test(path))
const bytes = (s: string) => new TextEncoder().encode(s).length

export type Skipped = { path: string; why: string }
export type Loaded = { files: SourceFile[]; skipped: Skipped[] }

/** Files and folders a person picked or dropped. Binary and big files are left out, with the reason. */
export async function readPicked(list: Iterable<File>): Promise<Loaded> {
  const files: SourceFile[] = []
  const skipped: Skipped[] = []
  for (const f of list) {
    const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
    if (!scannable(path)) {
      if (!SKIP.test(path)) skipped.push({ path, why: 'not a text or code file' })
      continue
    }
    if (f.size > BATCH_BYTES - 512) {
      skipped.push({ path, why: 'larger than 32 KiB' })
      continue
    }
    if (files.length >= MAX_FILES) {
      skipped.push({ path, why: `over ${MAX_FILES} files` })
      continue
    }
    const code = await f.text()
    if (code.includes('\u0000')) skipped.push({ path, why: 'binary' })
    else files.push({ path, code })
  }
  return { files, skipped }
}

export type Repo = { owner: string; name: string; ref?: string }

/** github.com/owner/repo, with /tree/<ref> if given, or owner/repo. */
export function parseRepo(input: string): Repo | null {
  const s = input.trim().replace(/\.git$/, '')
  const m =
    s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^?#]+))?\/?$/) ?? s.match(/^([\w.-]+)\/([\w.-]+)$/)
  return m ? { owner: m[1]!, name: m[2]!, ref: m[3] } : null
}

type Tree = { sha: string; truncated: boolean; tree: { path: string; type: string; size?: number }[] }

/**
 * Reads a GitHub repository in this browser. The token, if given, goes only to api.github.com and is not kept.
 * The code goes from here to the enclave; Thrue-Term's server never sees it.
 */
export async function readRepo(
  repo: Repo,
  token: string,
  onStep: (text: string) => void,
  signal?: AbortSignal,
): Promise<Loaded & { ref: string; sha: string; total: number }> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`
  const get = async (url: string, raw = false) => {
    const r = await fetch(url, { headers: raw ? { ...headers, Accept: 'application/vnd.github.raw+json' } : headers, signal })
    if (r.status === 404)
      throw new Error(
        token
          ? 'Repository or branch not found, or the token cannot read it.'
          : 'Repository not found. For a private one, add a token that can read it.',
      )
    if (r.status === 401) throw new Error('GitHub refused the token.')
    if (r.status === 403 || r.status === 429)
      throw new Error(
        r.headers.get('x-ratelimit-remaining') === '0'
          ? 'GitHub rate limit reached. Wait a while, or add a token.'
          : 'GitHub refused the request.',
      )
    if (!r.ok) throw new Error(`GitHub answered ${r.status}.`)
    return r
  }
  const base = `https://api.github.com/repos/${repo.owner}/${repo.name}`
  let ref = repo.ref
  if (!ref) {
    onStep('Finding the default branch')
    ref = ((await (await get(base)).json()) as { default_branch: string }).default_branch
  }
  onStep(`Listing files on ${ref}`)
  const tree = (await (await get(`${base}/git/trees/${encodeURIComponent(ref)}?recursive=1`)).json()) as Tree
  const blobs = tree.tree.filter(t => t.type === 'blob')
  const skipped: Skipped[] = []
  const wanted: string[] = []
  for (const b of blobs) {
    if (!scannable(b.path)) continue
    if ((b.size ?? 0) > BATCH_BYTES - 512) skipped.push({ path: b.path, why: 'larger than 32 KiB' })
    else if (wanted.length >= MAX_FILES) skipped.push({ path: b.path, why: `over ${MAX_FILES} files` })
    else wanted.push(b.path)
  }
  if (tree.truncated) skipped.push({ path: '(more)', why: 'GitHub cut the file list short; the largest repositories are read in part' })
  const files: SourceFile[] = []
  for (let i = 0; i < wanted.length; i += 8) {
    const part = wanted.slice(i, i + 8)
    onStep(`Reading ${Math.min(i + 8, wanted.length)} of ${wanted.length} files`)
    const read = await Promise.all(
      part.map(async path => {
        const r = await get(`${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${tree.sha}`, true)
        return { path, code: await r.text() }
      }),
    )
    for (const f of read) {
      if (f.code.includes('\u0000')) skipped.push({ path: f.path, why: 'binary' })
      else files.push(f)
    }
  }
  return { files, skipped, ref, sha: tree.sha, total: blobs.length }
}

/** Splits files into scan calls of at most 32 KiB and 100 files each, in the order given. */
export function batches(files: SourceFile[]): SourceFile[][] {
  const out: SourceFile[][] = []
  let cur: SourceFile[] = []
  let size = 0
  for (const f of files) {
    const n = bytes(f.code) + bytes(f.path)
    if (cur.length && (size + n > BATCH_BYTES - 512 || cur.length >= BATCH_FILES)) {
      out.push(cur)
      cur = []
      size = 0
    }
    cur.push(f)
    size += n
  }
  if (cur.length) out.push(cur)
  return out
}
