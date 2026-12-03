'use client'

import { Button } from '@payloadcms/ui'
import { useState } from 'react'

import {
  base64ToBlob,
  errorStyle,
  IdList,
  MatchSummaryBlock,
  mutedStyle,
  postExport,
  saveBlob,
  XLSX_MIME,
  type MatchSummaryView,
} from './ui'

type CodesSummary = MatchSummaryView & {
  changedCells: number
  rowsChanged: number
  rowsInFile: number
  trialNotFound: string[]
  groupsFilled: number
}

type Mode = 'first' | 'ids' | 'all'

/**
 * «Заміна кодів Prom» (Р70, STAGE_FEEDS_1 §4): a fresh Prom export in → the same
 * file with only «Код_товару» and «Ідентифікатор_товару» = артикул. Trial mode
 * first (5–10 rows); the memo is FEEDS_MAPPING §1.2.
 */
export function PromCodesBox() {
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<Mode>('first')
  const [first, setFirst] = useState('5')
  const [ids, setIds] = useState('')
  const [groups, setGroups] = useState(false)
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<CodesSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    setSummary(null)
    try {
      const out = await postExport<CodesSummary>('/prom-codes', file, {
        mode,
        first,
        promIds: ids,
        fillGroupIds: groups ? '1' : '0',
      })
      saveBlob(base64ToBlob(out.file, XLSX_MIME), out.filename)
      setSummary(out.summary)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося обробити файл.')
    } finally {
      setBusy(false)
    }
  }

  const row = { display: 'flex', gap: '.5rem', alignItems: 'center', flexWrap: 'wrap' } as const

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <p style={mutedStyle}>
        Свіже вивантаження товарів з кабінету Prom (.xlsx) → той самий файл, у якому змінено тільки
        «Код_товару» та «Ідентифікатор_товару» = артикул сайту (зіставлення за
        «Унікальний_ідентифікатор»). Решта клітинок, колонок, порядок і вкладка груп — без змін;
        рядки без товару на сайті — як були. Файл обробляється в пам’яті й ніде не зберігається.
      </p>
      <ul style={{ ...mutedStyle, paddingLeft: '1.25rem', display: 'grid', gap: '.25rem' }}>
        <li>Перед заміною — повне вивантаження каталогу Prom як точка відкату.</li>
        <li>
          Імпорт — одразу після вивантаження, у тихий час: файл несе наявність, кількість і ціни на
          момент вивантаження.
        </li>
        <li>У налаштуваннях імпорту Prom прапорець «Переклади» — вимкнути.</li>
        <li>
          Спершу 5–10 рядків; перевірити в кабінеті: немає копій, не змінились наявність, ціна,
          фото; товар шукається за новим кодом.
        </li>
      </ul>
      <input
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      <div style={{ display: 'grid', gap: '.5rem' }}>
        <label style={row}>
          <input type="radio" checked={mode === 'first'} onChange={() => setMode('first')} />
          Проба: перші
          <input
            type="number"
            min={1}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            style={{ width: '5rem' }}
            disabled={mode !== 'first'}
          />
          зіставлених рядків
        </label>
        <label style={row}>
          <input type="radio" checked={mode === 'ids'} onChange={() => setMode('ids')} />
          Проба: рядки за списком promId
        </label>
        {mode === 'ids' && (
          <textarea
            value={ids}
            onChange={(e) => setIds(e.target.value)}
            rows={3}
            placeholder="2709167861, 2710386073 …"
          />
        )}
        <label style={row}>
          <input type="radio" checked={mode === 'all'} onChange={() => setMode('all')} />
          Усі рядки
        </label>
        <label style={row}>
          <input type="checkbox" checked={groups} onChange={(e) => setGroups(e.target.checked)} />
          На вкладці «Export Groups Sheet» проставити «Ідентифікатор_групи» = «Номер_групи» (лише
          порожні)
        </label>
      </div>
      <div>
        <Button buttonStyle="primary" size="small" disabled={!file || busy} onClick={run}>
          {busy ? 'Обробляю…' : 'Сформувати файл заміни кодів'}
        </Button>
      </div>
      {error && <p style={errorStyle}>{error}</p>}
      {summary && (
        <MatchSummaryBlock
          summary={summary}
          extra={
            <>
              <p style={{ margin: 0 }}>
                У файлі: {summary.rowsInFile} рядків; отримали артикул: {summary.rowsChanged};
                змінено клітинок: {summary.changedCells}
                {groups ? `; груп з новим ідентифікатором: ${summary.groupsFilled}` : ''}.
              </p>
              <IdList label="promId зі списку, яких немає у файлі" items={summary.trialNotFound} />
            </>
          }
        />
      )}
    </div>
  )
}
