import { appendFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { importRoot } from '@/lib/product-import/dir'

/**
 * Journal «було → стало» of the ru commands (STAGE_RU_1, owner 20.12): one
 * JSONL file per run in `${IMPORT_DIR}/ru-journal/` (server: the persistent
 * `/data/<набор>/imports` bind-mount, DEPLOY §19 — not in the backup, so the
 * owner copies it off the server after a `--write`). Lines are appended as
 * the writes commit, so a stopped run still has its journal. `--revert=<file>`
 * reads it back.
 */
export function journalDir(): string {
  return path.join(importRoot(), 'ru-journal')
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export type Journal = { file: string; add(entry: unknown): Promise<void> }

export async function openJournal(command: string, now = new Date()): Promise<Journal> {
  const dir = journalDir()
  await mkdir(dir, { recursive: true, mode: 0o750 })
  const file = path.join(dir, `${command}-${stamp(now)}.jsonl`)
  await appendFile(file, JSON.stringify({ command, at: now.toISOString() }) + '\n', 'utf8')
  return {
    file,
    add: (entry) => appendFile(file, JSON.stringify(entry) + '\n', 'utf8'),
  }
}

/** Entries of a journal (the header line skipped). A bare name is looked up in journalDir(). */
export async function readJournal<T>(file: string): Promise<{ command: string; entries: T[] }> {
  const full = path.isAbsolute(file) || file.includes('/') ? file : path.join(journalDir(), file)
  const lines = (await readFile(full, 'utf8')).split('\n').filter((l) => l.trim())
  const head = JSON.parse(lines[0] ?? '{}') as { command?: string }
  return { command: head.command ?? '', entries: lines.slice(1).map((l) => JSON.parse(l) as T) }
}
