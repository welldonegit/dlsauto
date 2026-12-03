'use client'

import { Button } from '@payloadcms/ui'
import { useState } from 'react'

import {
  base64ToBlob,
  errorStyle,
  HowItWorks,
  MatchSummaryBlock,
  mutedStyle,
  postExport,
  saveBlob,
  Section,
  Steps,
  XLSX_MIME,
  type MatchSummaryView,
} from './ui'

type StockSummary = MatchSummaryView & { quantitySum: number; zeros: number }

/**
 * «Файл залишків» (STAGE_FEEDS_1 §3): a fresh Prom export in → «Артикул,
 * Кількість» for KeyCRM out. Our own `quantity` is not used (owner 03.12).
 */
export function KeycrmStocksBox() {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<StockSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    setSummary(null)
    try {
      const out = await postExport<StockSummary>('/keycrm-stocks', file)
      saveBlob(base64ToBlob(out.file, XLSX_MIME), out.filename)
      setSummary(out.summary)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося обробити файл.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="2. Файл залишків (зі свіжого вивантаження Prom)">
      <p style={{ margin: 0 }}>
        Початкові залишки для KeyCRM — зі щойно зробленого вивантаження Prom.
      </p>
      <Steps
        items={[
          'Зробіть вивантаження товарів у кабінеті Prom (.xlsx).',
          'Оберіть його тут і натисніть «Сформувати файл залишків».',
          'У KeyCRM: «Імпорт залишків із файлу» — потрібен увімкнений складський облік і вже завантажений каталог (крок 1); спершу 5–10 рядків.',
        ]}
      />
      <HowItWorks>
        <p style={mutedStyle}>
          Правило: «+» або «!» → «Кількість» (порожньо чи 0 → 1); «-» і «під замовлення» → 0.
          Кількість сайту не використовується.
        </p>
        <p style={mutedStyle}>Файл обробляється в пам’яті й ніде не зберігається.</p>
      </HowItWorks>
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button buttonStyle="primary" size="small" disabled={!file || busy} onClick={run}>
          {busy ? 'Обробляю…' : 'Сформувати файл залишків'}
        </Button>
      </div>
      {error && <p style={errorStyle}>{error}</p>}
      {summary && (
        <MatchSummaryBlock
          summary={summary}
          extra={
            <p style={{ margin: 0 }}>
              У файлі залишків: {summary.matched} рядків, сума кількостей {summary.quantitySum},
              нулів {summary.zeros}.
            </p>
          }
        />
      )}
    </Section>
  )
}
