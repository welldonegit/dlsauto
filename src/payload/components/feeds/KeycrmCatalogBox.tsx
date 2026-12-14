'use client'

import { Button } from '@payloadcms/ui'
import { useState } from 'react'

import { errorStyle, filenameFrom, HowItWorks, mutedStyle, saveBlob, Section, Steps } from './ui'

/**
 * «Файл каталогу» (STAGE_FEEDS_1 §2): downloads the KeyCRM catalog .xlsx — all
 * products, or the first N for a trial import (KeyCRM recommends 5–10 first).
 */
export function KeycrmCatalogBox() {
  const [mode, setMode] = useState<'first' | 'all'>('first')
  const [first, setFirst] = useState('5')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const download = async () => {
    setBusy(true)
    setNote(null)
    setError(null)
    try {
      const q = mode === 'first' ? `?first=${encodeURIComponent(first)}` : ''
      const res = await fetch(`/api/globals/feeds/keycrm-catalog${q}`, { credentials: 'include' })
      if (!res.ok) throw new Error(String(res.status))
      saveBlob(await res.blob(), filenameFrom(res, 'keycrm-catalog.xlsx'))
      setNote(`Файл сформовано: ${res.headers.get('X-Rows') ?? '?'} товарів.`)
    } catch {
      setError('Не вдалося сформувати файл.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="1. Файл каталогу">
      <p style={{ margin: 0 }}>Усі товари сайту — файлом для імпорту товарів у KeyCRM.</p>
      <Steps
        items={[
          'Для проби оберіть «Перші» 5–10, потім — «Усі».',
          'Натисніть «Завантажити файл каталогу».',
          'У KeyCRM: «Імпорт товарів із файлу», спершу 5–10 товарів.',
        ]}
      />
      <HowItWorks>
        <p style={mutedStyle}>
          Усі товари сайту, зокрема приховані й продані: KeyCRM має зв’язати й їхні оголошення Prom.
          Наявність задає файл залишків, не каталог. Нових товарів, ще не пов’язаних із KeyCRM
          (чернетки й ті, що очікують KeyCRM), тут немає — для них файл «Не пов’язані з KeyCRM».
        </p>
        <p style={mutedStyle}>
          Колонки — як у прикладі KeyCRM; ключ — «Артикул». Категорія — «Категорія;Тип».
        </p>
      </HowItWorks>
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
          <input type="radio" checked={mode === 'first'} onChange={() => setMode('first')} />
          Перші
          <input
            type="number"
            min={1}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            style={{ width: '5rem' }}
            disabled={mode !== 'first'}
          />
        </label>
        <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
          <input type="radio" checked={mode === 'all'} onChange={() => setMode('all')} />
          Усі
        </label>
        <Button buttonStyle="primary" size="small" disabled={busy} onClick={download}>
          {busy ? 'Формую…' : 'Завантажити файл каталогу'}
        </Button>
      </div>
      {note && <p style={mutedStyle}>{note}</p>}
      {error && <p style={errorStyle}>{error}</p>}
    </Section>
  )
}
