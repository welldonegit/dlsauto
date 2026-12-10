/**
 * CSV for the analytics tables (stage 7): UTF-8 with a BOM so Excel opens
 * Cyrillic correctly, `;` separator (Excel default for the uk locale), CRLF.
 * Fields with the separator, quotes or line breaks are quoted.
 */
export const CSV_BOM = '﻿'

const cell = (v: unknown): string => {
  const s = v == null ? '' : String(v)
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return CSV_BOM + [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'
}
