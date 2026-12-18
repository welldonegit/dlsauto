'use client'

import { Button, Gutter } from '@payloadcms/ui'
import { useEffect, useState, type ReactNode } from 'react'

import { FEED_PLATFORM_LABEL, type LinkPlatform } from '@/lib/feeds/platforms'

import { KeycrmCatalogBox } from './KeycrmCatalogBox'
import { KeycrmPathB } from './KeycrmPathB'
import { KeycrmStocksBox } from './KeycrmStocksBox'
import { PromCodesBox } from './PromCodesBox'
import { Card, HowItWorks, mutedStyle, Section, Steps, warnStyle } from './ui'

/** A link platform as the server view hands it: path with the key (or none yet), «нові з». */
export type LinkState = { path: string | null; newSince: string | null }

type Props = {
  links: Record<LinkPlatform, LinkState>
  siteUrl: string
  siteIsLocal: boolean
  isAdmin: boolean
}

/**
 * «Фіди» page body (STAGE_FEEDS_1/2). Cards: KeyCRM (catalog and stock files),
 * «Заміна кодів Prom», and the permanent links of Prom and Google. Each card:
 * one line of what it is, numbered steps, details under «Як це працює».
 */
export function FeedsClient({ links, siteUrl, siteIsLocal, isAdmin }: Props) {
  const localWarning = (what: string) =>
    siteIsLocal ? (
      <p style={warnStyle}>
        Адреса сайту — localhost або не задана: {what} Працюватиме лише на постійному домені.
      </p>
    ) : null

  return (
    <Gutter>
      <div style={{ display: 'grid', gap: '1.5rem', padding: '2rem 0 4rem' }}>
        <header style={{ display: 'grid', gap: '.5rem' }}>
          <h1 style={{ margin: 0 }}>Фіди</h1>
          <p style={mutedStyle}>
            Файли й посилання для Prom, KeyCRM і Google Merchant Center. Адреса сайту: {siteUrl}
          </p>
        </header>

        <div
          style={{
            display: 'grid',
            gap: '1.5rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 28rem), 1fr))',
          }}
        >
          <Card title="KeyCRM">
            <p style={{ margin: 0 }}>Первинне завантаження товарів і залишків у KeyCRM файлами.</p>
            {siteIsLocal && (
              <p style={warnStyle}>
                Адреса сайту — localhost або не задана: посилання на фото у файлі каталогу неробочі.
                Завантажувати такий файл у KeyCRM не можна (KeyCRM зберігає посилання, а не файли).
              </p>
            )}
            <KeycrmCatalogBox />
            <KeycrmStocksBox />
            {/* «Автопередача в KeyCRM» is gone (owner 14.12): a new product reaches KeyCRM by this file. */}
            <KeycrmPathB isAdmin={isAdmin} />
          </Card>

          <Card title="Заміна кодів Prom">
            <PromCodesBox />
          </Card>

          <Card title="Prom — посилання">
            <p style={{ margin: 0 }}>
              Постійне посилання YML: нові товари сайту для імпорту в Prom за посиланням.
            </p>
            {localWarning('посилання на фото у фіді неробочі.')}
            <Steps
              items={[
                'Спершу — «Заміна кодів Prom» з галочкою «Ідентифікатор_групи».',
                'Створіть ключ; за потреби задайте «Нові товари з дати».',
                'Скопіюйте посилання і вставте в кабінеті Prom: імпорт за посиланням. Товари, яких немає у файлі, — не змінювати.',
              ]}
            />
            <HowItWorks>
              <p style={mutedStyle}>
                У фіді — тільки нові товари: без зв’язку з Prom (не з імпорту) і створені від дати
                «Нові товари з», якщо вона задана. Приховані й без фото — не потрапляють. Продані й
                заброньовані лишаються з «немає в наявності»: наявність нового товару несе фід, поки
                KeyCRM не зв’язав оголошення. Тексти й фото старих оголошень фід не чіпає.
              </p>
              <p style={mutedStyle}>
                Група на сайті Prom — спершу за типом деталі (двигуни, КПП, мости й редуктори, ПНВТ
                і форсунки, диски й шини), інакше — за моделлю товару; немає групи — товар не
                потрапляє у файл. Рубрика маркетплейсу — за типом деталі. Опис — як секція «Опис» на
                сайті; російський — з ru-шаблону (порожній — український).
              </p>
              <p style={mutedStyle}>
                Новий ключ одразу робить старе посилання недійсним — нове треба вставити в кабінет.
              </p>
            </HowItWorks>
            <LinkBox platform="prom" state={links.prom} siteUrl={siteUrl} withDate />
          </Card>

          <Card title="Google Merchant Center — посилання">
            <p style={{ margin: 0 }}>Постійне посилання для Google Merchant Center.</p>
            {localWarning('посилання на товари й фото у фіді неробочі.')}
            <Steps
              items={[
                'Створіть ключ.',
                'Скопіюйте посилання і додайте в Merchant Center як джерело даних за посиланням (заплановане завантаження).',
              ]}
            />
            <HowItWorks>
              <p style={mutedStyle}>
                У фіді — товари в наявності й заброньовані («out_of_stock»), не приховані, з фото.
                Продані — не потрапляють.
              </p>
              <p style={mutedStyle}>
                Бренд і MPN — лише в оригінальних деталей. Опис — авто-опис без речення про
                відправку. Стан: «Новий» → new, решта → used.
              </p>
              <p style={mutedStyle}>
                Новий ключ одразу робить старе посилання недійсним — нове треба вставити в кабінет.
              </p>
            </HowItWorks>
            <LinkBox platform="google" state={links.google} siteUrl={siteUrl} />
          </Card>
        </div>
      </div>
    </Gutter>
  )
}

const rowStyle = {
  display: 'flex',
  gap: '.75rem',
  flexWrap: 'wrap',
  alignItems: 'center',
} as const

/**
 * The link of one platform: full address + «Скопіювати», «Завантажити файл»,
 * number of products in the feed; «Змінити ключ»; «Нові товари з дати» (Prom).
 */
function LinkBox({
  platform,
  state,
  siteUrl,
  withDate = false,
}: {
  platform: LinkPlatform
  state: LinkState
  siteUrl: string
  withDate?: boolean
}) {
  const [path, setPath] = useState(state.path)
  const [date, setDate] = useState(state.newSince ? state.newSince.slice(0, 10) : '')
  const [count, setCount] = useState<number | null>(null)
  // Prom: skus that pass every rule but have no group on Prom (owner 18.12).
  const [noGroup, setNoGroup] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const url = path ? siteUrl.replace(/\/+$/, '') + path : null

  // Bumped to re-count after «нові з» changes.
  const [countRun, setCountRun] = useState(0)
  useEffect(() => {
    let live = true
    fetch(`/api/globals/feeds/link-count?platform=${platform}`, { credentials: 'include' })
      .then((res) =>
        res.ok ? (res.json() as Promise<{ count?: number; noGroup?: string[] }>) : null,
      )
      .then((body) => {
        if (live && typeof body?.count === 'number') setCount(body.count)
        if (live && Array.isArray(body?.noGroup)) setNoGroup(body.noGroup)
      })
      .catch(() => {
        // The count is informative only.
      })
    return () => {
      live = false
    }
  }, [platform, countRun])

  const post = async (endpoint: string, body: Record<string, unknown>) => {
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch(`/api/globals/feeds${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, ...body }),
      })
      return res.ok ? ((await res.json()) as { path?: string | null }) : null
    } finally {
      setBusy(false)
    }
  }

  const rotate = async () => {
    if (
      path &&
      !window.confirm(
        `Змінити ключ ${FEED_PLATFORM_LABEL[platform]}? Старе посилання перестане працювати — нове треба буде вставити в кабінет платформи.`,
      )
    )
      return
    const res = await post('/rotate-key', {})
    if (res?.path) setPath(res.path)
    setNote(res ? 'Новий ключ збережено.' : 'Не вдалося змінити ключ.')
  }

  const saveDate = async () => {
    const res = await post('/new-since', { date })
    setNote(res ? 'Дату збережено.' : 'Не вдалося зберегти дату.')
    if (res) {
      setCount(null)
      setNoGroup(null)
      setCountRun((n) => n + 1)
    }
  }

  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setNote('Посилання скопійовано.')
    } catch {
      setNote('Не вдалося скопіювати — виділіть посилання вручну.')
    }
  }

  let body: ReactNode
  if (url) {
    body = (
      <>
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          style={{ width: '100%', fontFamily: 'monospace', fontSize: '.8125rem' }}
          aria-label="Посилання на фід"
        />
        <div style={rowStyle}>
          <Button buttonStyle="primary" size="small" onClick={copy}>
            Скопіювати
          </Button>
          <Button buttonStyle="secondary" size="small" el="anchor" url={`${path}?download=1`}>
            Завантажити файл
          </Button>
          <span style={mutedStyle}>Товарів у фіді: {count === null ? '…' : count}</span>
        </div>
        {noGroup !== null && (
          <p style={mutedStyle}>
            Не потрапили у файл: немає групи на Prom — {noGroup.length}
            {noGroup.length > 0 && `: ${noGroup.join(', ')}`}
          </p>
        )}
      </>
    )
  } else {
    body = <p style={mutedStyle}>Ключ ще не створено — посилання немає.</p>
  }

  return (
    <Section title="Посилання">
      {body}
      <div style={rowStyle}>
        <Button buttonStyle="secondary" size="small" disabled={busy} onClick={rotate}>
          {path ? 'Змінити ключ' : 'Створити ключ'}
        </Button>
      </div>
      {withDate && (
        <label style={rowStyle}>
          <span>Нові товари з дати</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button buttonStyle="secondary" size="small" disabled={busy} onClick={saveDate}>
            Зберегти дату
          </Button>
        </label>
      )}
      {note && <p style={mutedStyle}>{note}</p>}
    </Section>
  )
}
