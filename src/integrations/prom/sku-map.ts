/**
 * The private promId → SKU map at docs/products/private/prom-sku-map.csv, shared
 * by `import:prom` and `renumber:sku` (owner 02.12). One unified schema so neither
 * run clobbers the other's data:
 *   promId     — Prom product id (join key)
 *   prom_code  — original Prom «Код_товару» (for swapping codes back on Prom)
 *   temp_sku   — interim SKU from import (raw kod or PROM-<promId>)
 *   new_sku    — final «<prefix>-NNNN» SKU, written by renumber:sku (empty until then)
 *
 * import fills promId/prom_code/temp_sku and PRESERVES new_sku; renumber fills
 * new_sku and PRESERVES prom_code/temp_sku. Previously the two wrote different
 * headers (`promId,old_kod,sku,reason,generated` vs `promId,prom_code,temp_sku,
 * new_sku`) and import blindly overwrote the file, erasing new_sku.
 *
 * Plain positional CSV (no quoting): every value is a SKU/code/id with no comma.
 */
export const SKU_MAP_HEADER = ['promId', 'prom_code', 'temp_sku', 'new_sku'] as const
export type SkuMapRow = { promId: string; prom_code: string; temp_sku: string; new_sku: string }

/**
 * Header-aware parse → promId → row. Tolerates the legacy import header
 * (`promId,old_kod,sku,reason,generated`): old_kod→prom_code, sku→temp_sku,
 * new_sku absent → ''. Missing columns read as ''.
 */
export function parseSkuMap(csv: string): Map<string, SkuMapRow> {
  const out = new Map<string, SkuMapRow>()
  const [header, ...lines] = csv.split(/\r?\n/)
  if (!header) return out
  const cols = header.split(',').map((c) => c.trim())
  const at = (name: string) => cols.indexOf(name)
  const iId = at('promId')
  if (iId < 0) return out
  const iCode = at('prom_code') >= 0 ? at('prom_code') : at('old_kod')
  const iTemp = at('temp_sku') >= 0 ? at('temp_sku') : at('sku')
  const iNew = at('new_sku')
  const cell = (f: string[], i: number) => (i >= 0 ? (f[i] ?? '') : '')
  for (const line of lines) {
    if (!line.trim()) continue
    const f = line.split(',')
    const promId = (f[iId] ?? '').trim()
    if (!promId) continue
    out.set(promId, {
      promId,
      prom_code: cell(f, iCode),
      temp_sku: cell(f, iTemp),
      new_sku: cell(f, iNew),
    })
  }
  return out
}

/** Serialize rows with the unified header (trailing newline). */
export function serializeSkuMap(rows: SkuMapRow[]): string {
  const lines = [SKU_MAP_HEADER.join(',')]
  for (const r of rows) lines.push([r.promId, r.prom_code, r.temp_sku, r.new_sku].join(','))
  return lines.join('\n') + '\n'
}

/**
 * import:prom merge — this run owns promId/prom_code/temp_sku; keep each row's
 * prior new_sku (written by renumber:sku) so a re-import never erases it.
 */
export function mergeImportRows(
  prev: Map<string, SkuMapRow>,
  rows: { promId: string | number; prom_code: string; temp_sku: string }[],
): SkuMapRow[] {
  return rows.map((r) => ({
    promId: String(r.promId),
    prom_code: r.prom_code,
    temp_sku: r.temp_sku,
    new_sku: prev.get(String(r.promId))?.new_sku ?? '',
  }))
}

/**
 * renumber:sku merge — this run owns new_sku; keep each row's prior prom_code and
 * temp_sku (written by import:prom), falling back to the product's current sku for
 * temp_sku when the map has no prior entry.
 */
export function mergeRenumberRows(
  prev: Map<string, SkuMapRow>,
  products: { promId: string; sku: string; newSku: string }[],
): SkuMapRow[] {
  return products
    .filter((p) => p.promId)
    .map((p) => {
      const meta = prev.get(p.promId)
      return {
        promId: p.promId,
        prom_code: meta?.prom_code ?? '',
        temp_sku: meta?.temp_sku || p.sku,
        new_sku: p.newSku,
      }
    })
}
