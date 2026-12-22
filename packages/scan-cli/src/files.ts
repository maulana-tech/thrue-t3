// Which files a scan reads: the ones named, git's tracked files, or the files changed since a ref.
import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, matchesGlob, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Larger files are skipped: generated or data, not code someone wrote. */
export const MAX_FILE_BYTES = 1024 * 1024
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'target', '.next', 'vendor', 'coverage', '.venv', '__pycache__'])
const SKIP_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|wasm|woff2?|ttf|otf|mp4|mov|lock|min\.js|map)$/i
/** Generated: versions and hashes, not code someone wrote. */
const SKIP_NAMES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'Cargo.lock', 'poetry.lock', 'composer.lock', 'go.sum'])

export type SourceFile = { path: string; code: string }
export type Skipped = { path: string; why: 'binary' | 'too large' | 'unreadable' }

async function git(cwd: string, args: string[]): Promise<string[] | null> {
  try {
    const { stdout } = await run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })
    return stdout.split('\n').filter(Boolean)
  } catch {
    return null
  }
}

async function walk(root: string, dir: string, out: string[]) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(root, join(dir, entry.name), out)
    } else if (entry.isFile()) {
      out.push(relative(root, join(dir, entry.name)))
    }
  }
}

/** Paths relative to `cwd`, with forward slashes. */
export async function listFiles(cwd: string, { paths = [], changedSince }: { paths?: string[]; changedSince?: string }): Promise<string[]> {
  let found: string[]
  if (changedSince) {
    const changed = await git(cwd, ['diff', '--name-only', '--diff-filter=ACMR', `${changedSince}...HEAD`])
    if (!changed) throw new Error(`git could not list the files changed since ${changedSince}`)
    found = changed
  } else if (paths.length) {
    found = []
    for (const given of paths) {
      // an absolute path, or one with ../, is kept relative to cwd like every other path
      const p = relative(cwd, resolve(cwd, given)) || '.'
      const info = await stat(join(cwd, p))
      if (info.isDirectory()) {
        const tracked = await git(cwd, ['ls-files', '--', p])
        if (tracked?.length) found.push(...tracked)
        else await walk(cwd, join(cwd, p), found)
      } else found.push(p)
    }
  } else {
    found = (await git(cwd, ['ls-files'])) ?? []
    if (!found.length) await walk(cwd, cwd, found)
  }
  const unix = found.map(p => p.split(sep).join('/'))
  return [...new Set(unix)].filter(
    p => !SKIP_EXT.test(p) && !SKIP_NAMES.has(p.split('/').at(-1) ?? '') && !p.split('/').some(part => SKIP_DIRS.has(part)),
  )
}

export const ignoredPath = (path: string, globs: readonly string[]) => globs.some(g => matchesGlob(path, g))

export async function readSources(cwd: string, paths: string[]): Promise<{ files: SourceFile[]; skipped: Skipped[] }> {
  const files: SourceFile[] = []
  const skipped: Skipped[] = []
  for (const path of paths) {
    try {
      const bytes = await readFile(join(cwd, path))
      if (bytes.length > MAX_FILE_BYTES) skipped.push({ path, why: 'too large' })
      else if (bytes.includes(0)) skipped.push({ path, why: 'binary' })
      else files.push({ path, code: bytes.toString('utf8') })
    } catch {
      skipped.push({ path, why: 'unreadable' })
    }
  }
  return { files, skipped }
}
