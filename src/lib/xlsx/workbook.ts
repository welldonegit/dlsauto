import { indexToCol, numberCellXml, xmlEscape } from './sheet'
import { newEntry, writeZip } from './zip'

/**
 * Multi-sheet .xlsx writer (batch 26 — the import template). Beyond the
 * one-sheet `buildXlsx`: hidden sheets, column widths, text-formatted columns
 * (`@`, so «1» or «0986…» stay text), a bold header row, a frozen header and
 * data validations (drop-down lists from another sheet, number ranges). Strings
 * are inline cells — Excel never runs them as formulas. `zlib` only.
 */
export type CellValue = string | number | null | undefined

export type Validation =
  | {
      type: 'list'
      /** Column letters + row range, e.g. `C2:C1001`. */
      sqref: string
      /** Range of the values, e.g. `lists!$A$1:$A$37`. */
      source: string
      /** `stop` — only list values; `warning` — other text allowed after a warning. */
      strict: boolean
      error?: string
    }
  | {
      type: 'whole' | 'decimal'
      sqref: string
      min: number
      max: number
      error?: string
    }

export type SheetSpec = {
  name: string
  rows: CellValue[][]
  hidden?: boolean
  /** Per column (A, B, …): width in characters and text format. */
  cols?: { width?: number; text?: boolean; wrap?: boolean }[]
  /** First row is a bold header, frozen when scrolling. */
  header?: boolean
  validations?: Validation[]
  /**
   * Write empty rows up to this row number, one empty cell per column in
   * `cols` (text columns keep the `@` style). Excel applies column styles and
   * validations to rows that are not written; Numbers builds its table only
   * from written rows — without them it shows a handful of rows.
   */
  blankRowsTo?: number
}

// Styles: 0 — normal, 1 — text (@), 2 — bold, 3 — wrapped text.
const STYLE = { normal: 0, text: 1, bold: 2, wrap: 3 } as const

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

function stringCell(ref: string, value: string, style: number): string {
  const space = /^\s|\s$/.test(value) ? ' xml:space="preserve"' : ''
  const s = style ? ` s="${style}"` : ''
  return `<c r="${ref}"${s} t="inlineStr"><is><t${space}>${xmlEscape(value)}</t></is></c>`
}

function sheetXml(spec: SheetSpec): string {
  const textCol = (ci: number) => Boolean(spec.cols?.[ci]?.text)
  const body = spec.rows
    .map((row, ri) => {
      const r = ri + 1
      const isHeader = spec.header && ri === 0
      const cells = row
        .map((v, ci) => {
          if (v == null || v === '') return ''
          const ref = `${indexToCol(ci)}${r}`
          if (typeof v === 'number' && Number.isFinite(v) && !textCol(ci))
            return numberCellXml(ref, String(v))
          const style = isHeader
            ? STYLE.bold
            : textCol(ci)
              ? STYLE.text
              : spec.cols?.[ci]?.wrap
                ? STYLE.wrap
                : 0
          return stringCell(ref, String(v), style)
        })
        .join('')
      return `<row r="${r}">${cells}</row>`
    })
    .join('')
  const width = Math.max(spec.cols?.length ?? 0, ...spec.rows.map((r) => r.length), 1)
  let blank = ''
  if (spec.blankRowsTo && spec.blankRowsTo > spec.rows.length) {
    const cellsOf = (r: number) =>
      Array.from({ length: spec.cols?.length ?? 0 }, (_, ci) =>
        textCol(ci)
          ? `<c r="${indexToCol(ci)}${r}" s="${STYLE.text}"/>`
          : `<c r="${indexToCol(ci)}${r}"/>`,
      ).join('')
    const parts: string[] = []
    for (let r = spec.rows.length + 1; r <= spec.blankRowsTo; r++)
      parts.push(`<row r="${r}">${cellsOf(r)}</row>`)
    blank = parts.join('')
  }
  const lastRow = Math.max(spec.rows.length, spec.blankRowsTo ?? 0, 1)
  const dimension = `<dimension ref="A1:${indexToCol(width - 1)}${lastRow}"/>`
  const views = spec.header
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`
  const cols = spec.cols?.length
    ? `<cols>${spec.cols
        .map((c, i) => {
          const width = c.width
            ? ` width="${c.width}" customWidth="1"`
            : ' width="14" customWidth="1"'
          const style = c.text ? ` style="${STYLE.text}"` : ''
          return `<col min="${i + 1}" max="${i + 1}"${width}${style}/>`
        })
        .join('')}</cols>`
    : ''
  const dv = spec.validations?.length
    ? `<dataValidations count="${spec.validations.length}">${spec.validations
        .map((v) => {
          const err = v.error
            ? ` errorTitle="Перевірте значення" error="${xmlEscape(v.error)}"`
            : ''
          if (v.type === 'list') {
            const style = v.strict ? '' : ' errorStyle="warning"'
            return `<dataValidation type="list"${style} allowBlank="1" showInputMessage="0" showErrorMessage="1"${err} sqref="${v.sqref}"><formula1>${xmlEscape(v.source)}</formula1></dataValidation>`
          }
          return `<dataValidation type="${v.type}" operator="between" allowBlank="1" showErrorMessage="1"${err} sqref="${v.sqref}"><formula1>${v.min}</formula1><formula2>${v.max}</formula2></dataValidation>`
        })
        .join('')}</dataValidations>`
    : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${dimension}${views}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}${blank}</sheetData>${dv}</worksheet>`
}

/** Build a workbook of several sheets (the first visible sheet is active). */
export function buildWorkbook(sheets: SheetSpec[]): Buffer {
  if (!sheets.some((s) => !s.hidden)) throw new Error('xlsx: at least one visible sheet')
  const now = new Date()
  const part = (name: string, s: string) => newEntry(name, Buffer.from(s, 'utf8'), now)
  const n = sheets.length
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join(
      '',
    )}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join(
      '',
    )}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  const firstVisible = sheets.findIndex((s) => !s.hidden)
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView firstSheet="${firstVisible}" activeTab="${firstVisible}"/></bookViews><sheets>${sheets
    .map(
      (s, i) =>
        `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
    )
    .join('')}</sheets></workbook>`
  return writeZip([
    part('[Content_Types].xml', contentTypes),
    part('_rels/.rels', rootRels),
    part('xl/workbook.xml', workbook),
    part('xl/_rels/workbook.xml.rels', wbRels),
    part('xl/styles.xml', STYLES),
    ...sheets.map((s, i) => part(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s))),
  ])
}
