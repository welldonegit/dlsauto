/**
 * Browser side of the chunked upload (batch 26, ARCH §5). The file's
 * fingerprint is its name, size, lastModified and the sha256 of its first 4 MB:
 * the server finds the unfinished upload of the same file and answers with the
 * received edge, so a closed page goes on from there once the same file is
 * picked again. Parts of 8 MB go as raw bytes with their sha256; a lost
 * connection is retried with a pause, a 409 moves to the server's edge.
 */

export type UploadLimits = { chunkBytes: number; headBytes: number }

export class UploadFailed extends Error {}

const API = '/api/product-import'

async function hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function errorText(res: Response): Promise<{ error?: string; [k: string]: unknown }> {
  return (await res.json().catch(() => ({}))) as { error?: string }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function uploadFile(opts: {
  batchId: number
  kind: 'table' | 'archive'
  file: File
  resumeId?: number
  limits: UploadLimits
  onProgress: (uploadId: number, received: number) => void
  signal?: { stopped: boolean }
}): Promise<void> {
  const { file, limits } = opts
  const headSha256 = await hex(await file.slice(0, limits.headBytes).arrayBuffer())
  const reg = await fetch(`${API}/batches/${opts.batchId}/uploads`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: opts.kind,
      fileName: file.name,
      size: file.size,
      lastModified: file.lastModified,
      headSha256,
      resumeId: opts.resumeId ?? null,
    }),
  })
  const r = (await errorText(reg)) as { id?: number; receivedBytes?: number; error?: string }
  if (!reg.ok || !r.id) throw new UploadFailed(r.error ?? 'Не вдалося почати завантаження.')
  const id = r.id
  let offset = r.receivedBytes ?? 0
  opts.onProgress(id, offset)

  let failures = 0
  while (offset < file.size) {
    if (opts.signal?.stopped) throw new UploadFailed('Завантаження зупинено.')
    const part = await file.slice(offset, offset + limits.chunkBytes).arrayBuffer()
    const sha = await hex(part)
    let res: Response
    try {
      res = await fetch(`${API}/uploads/${id}?offset=${offset}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Chunk-Sha256': sha },
        body: part,
      })
    } catch {
      failures++
      if (failures > 5)
        throw new UploadFailed('Обрив зв’язку. Натисніть «Продовжити» і виберіть той самий файл.')
      await sleep(Math.min(30_000, 2000 * 2 ** (failures - 1)))
      continue
    }
    const body = (await errorText(res)) as { receivedBytes?: number; error?: string }
    if (res.status === 409 && typeof body.receivedBytes === 'number') {
      offset = body.receivedBytes
      opts.onProgress(id, offset)
      continue
    }
    if (res.status >= 500 || res.status === 422) {
      failures++
      if (failures > 5) throw new UploadFailed(body.error ?? 'Сервер не приймає файл.')
      await sleep(Math.min(30_000, 2000 * 2 ** (failures - 1)))
      continue
    }
    if (!res.ok) throw new UploadFailed(body.error ?? 'Не вдалося завантажити файл.')
    failures = 0
    offset = body.receivedBytes ?? offset + part.byteLength
    opts.onProgress(id, offset)
  }
}
