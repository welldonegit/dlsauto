import { buildStockLines, stockRows, type StockResult } from '@/integrations/keycrm/stocks'
import {
  PROM_PRODUCTS_SHEET,
  PromExportError,
  type SiteProductRef,
} from '@/integrations/prom/export-match'
import { readWorkbook } from '@/integrations/prom/xlsx'
import { buildXlsx } from '@/lib/xlsx/write'

/** KeyCRM stock .xlsx from an uploaded Prom export (in memory only). */
export function buildKeycrmStocks(
  upload: Buffer,
  products: SiteProductRef[],
): StockResult & { file: Buffer } {
  let sheets
  try {
    sheets = readWorkbook(upload)
  } catch {
    throw new PromExportError(
      'Не вдалося прочитати файл. Потрібне вивантаження Prom у форматі .xlsx.',
    )
  }
  const sheet = sheets.find((s) => s.name === PROM_PRODUCTS_SHEET) ?? sheets[0]
  if (!sheet) throw new PromExportError('У файлі немає аркушів.')
  const result = buildStockLines(sheet.rows, products)
  return { ...result, file: buildXlsx('Залишки', stockRows(result.lines)) }
}
