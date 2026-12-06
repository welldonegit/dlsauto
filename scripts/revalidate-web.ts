import { TAG } from '../src/lib/data/revalidate'
import { requestWebRevalidate, webInternalUrl } from '../src/lib/keycrm/revalidate'

/**
 * Drop the web cache after a maintenance script wrote the DB outside Next
 * (seed, Prom import, renumber, slug/model fixes, KeyCRM id link). Payload hooks
 * still fire in a script, but `revalidateTag` needs Next's request scope there, so
 * the web process keeps serving the cached reads — and `docker restart` does NOT
 * help (the data cache lives on disk in the container, `.next/cache/fetch-cache`).
 * We ask the running web through the same internal route the worker uses.
 *
 * Web unreachable (local run without a dev server, wrong WEB_INTERNAL_URL) → a
 * clear warning, never a failed run: the DB write already succeeded.
 */
export async function revalidateWebAfterScript(script: string): Promise<boolean> {
  const res = await requestWebRevalidate(Object.values(TAG))
  if (res.ok) {
    console.log(`[${script}] web cache dropped (${res.tags} tags via ${webInternalUrl()})`)
    return true
  }
  console.warn(
    `[${script}] WARNING: web cache NOT dropped — ${res.reason}.\n` +
      `  The site may keep serving old data. Fix: run the script inside the worker\n` +
      `  container of this deployment (WEB_INTERNAL_URL=http://web:3000), or redeploy\n` +
      `  the app in Dokploy (recreates the web container). docker restart does not help.`,
  )
  return false
}
