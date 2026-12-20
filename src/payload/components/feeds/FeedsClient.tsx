'use client'

import { Button, Gutter } from '@payloadcms/ui'
import { useEffect, useState, type ReactNode } from 'react'

import { FEED_PLATFORM_LABEL, type LinkPlatform } from '@/lib/feeds/platforms'

import { KeycrmCatalogBox } from './KeycrmCatalogBox'
import { KeycrmCheckBox, KeycrmNewFile, useKeycrmChecks } from './KeycrmPathB'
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
  /** «Службове» — admin only (`canSeeFeedsService`); a manager does not get it at all. */
  showService: boolean
}

/**
 * «Фіди» page body (STAGE_FEEDS_1/2, layout STAGE_FEEDS_SIMPLE, owner 20.12).
 * Top: «Щоденне: нові товари» — new products → KeyCRM (file «Не пов’язані з
 * KeyCRM») and → Prom (the Prom file). Below, collapsed and for admin only:
 * «Службове (разові операції запуску)» — KeyCRM catalog and stock files, «Звірка
 * з KeyCRM», «Заміна кодів Prom», the Prom link and key, Google Merchant Center.
 */
export function FeedsClient({ links, siteUrl, siteIsLocal, isAdmin, showService }: Props) {
  const checks = useKeycrmChecks()
  // The Prom path is shared: the daily file downloads by it, «Службове» rotates its key.
  const [promPath, setPromPath] = useState(links.prom.path)
  const [googlePath, setGooglePath] = useState(links.google.path)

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

        <Card title="Щоденне: нові товари">
          <p style={{ margin: 0 }}>Після кожного імпорту нових деталей — два кроки по черзі.</p>
          <KeycrmNewFile checks={checks} title="1. Нові товари → KeyCRM" />
          <PromDaily path={promPath} newSince={links.prom.newSince} localWarning={localWarning} />
        </Card>

        {showService && (
          <details style={serviceStyle}>
            <summary style={{ cursor: 'pointer' }}>
              <h3 style={{ display: 'inline', margin: 0 }}>Службове (разові операції запуску)</h3>
            </summary>
            <div
              style={{
                display: 'grid',
                gap: '1.5rem',
                marginTop: '1rem',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 28rem), 1fr))',
              }}
            >
              <Card title="KeyCRM">
                <p style={{ margin: 0 }}>
                  Первинне завантаження товарів і залишків у KeyCRM файлами.
                </p>
                {siteIsLocal && (
                  <p style={warnStyle}>
                    Адреса сайту — localhost або не задана: посилання на фото у файлі каталогу
                    неробочі. Завантажувати такий файл у KeyCRM не можна (KeyCRM зберігає посилання,
                    а не файли).
                  </p>
                )}
                <KeycrmCatalogBox />
                <KeycrmStocksBox />
                {/* «Автопередача в KeyCRM» is gone (owner 14.12): a new product reaches KeyCRM by the daily file. */}
                {isAdmin && <KeycrmCheckBox checks={checks} />}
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
                    'Створіть ключ; за потреби задайте «Нові товари з дати» (щоденний блок, крок 2).',
                    'Скопіюйте посилання і вставте в кабінеті Prom: імпорт за посиланням. Товари, яких немає у файлі, — не змінювати.',
                  ]}
                />
                <HowItWorks>
                  <p style={mutedStyle}>
                    У фіді — тільки нові товари: без зв’язку з Prom (не з імпорту) і створені від
                    дати «Нові товари з», якщо вона задана. Приховані й без фото — не потрапляють.
                    Продані й заброньовані лишаються з «немає в наявності»: наявність нового товару
                    несе фід, поки KeyCRM не зв’язав оголошення. Тексти й фото старих оголошень фід
                    не чіпає.
                  </p>
                  <p style={mutedStyle}>
                    Група на сайті Prom — спершу за типом деталі (двигуни, КПП, мости й редуктори,
                    ПНВТ і форсунки, диски й шини), інакше — за моделлю товару; немає групи — товар
                    не потрапляє у файл. Рубрика маркетплейсу — за типом деталі. Опис — як секція
                    «Опис» на сайті; російський — з ru-шаблону (порожній — український).
                  </p>
                  <p style={mutedStyle}>
                    Новий ключ одразу робить старе посилання недійсним — нове треба вставити в
                    кабінет.
                  </p>
                </HowItWorks>
                <LinkBox platform="prom" path={promPath} setPath={setPromPath} siteUrl={siteUrl} />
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
                    У фіді — товари в наявності й заброньовані («out_of_stock»), не приховані, з
                    фото. Продані — не потрапляють.
                  </p>
                  <p style={mutedStyle}>
                    Бренд і MPN — лише в оригінальних деталей. Опис — авто-опис без речення про
                    відправку. Стан: «Новий» → new, решта → used.
                  </p>
                  <p style={mutedStyle}>
                    Новий ключ одразу робить старе посилання недійсним — нове треба вставити в
                    кабінет.
                  </p>
                </HowItWorks>
                <LinkBox
                  platform="google"
                  path={googlePath}
                  setPath={setGooglePath}
                  siteUrl={siteUrl}
                  withCount
                />
              </Card>
            </div>
          </details>
        )}
      </div>
    </Gutter>
  )
}

const serviceStyle = {
  padding: '1.25rem 1.5rem',
  border: '1px solid var(--theme-elevation-150)',
  borderRadius: '.5rem',
} as const

const rowStyle = {
  display: 'flex',
  gap: '.75rem',
  flexWrap: 'wrap',
  alignItems: 'center',
} as const

async function postFeeds(endpoint: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/globals/feeds${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.ok ? ((await res.json()) as { path?: string | null }) : null
}

/** Products in a link feed (and, for Prom, skus left out for lack of a group); re-counts on `run`. */
function useLinkCount(platform: LinkPlatform, run: number) {
  const [count, setCount] = useState<number | null>(null)
  // Prom: skus that pass every rule but have no group on Prom (owner 18.12).
  const [noGroup, setNoGroup] = useState<string[] | null>(null)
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
  }, [platform, run])
  return { count, noGroup }
}

/**
 * Daily step «Нові товари → Prom»: «Нові товари з дати», the count, «Не потрапили
 * у файл», «Завантажити файл» (the file of the permanent Prom link).
 */
function PromDaily({
  path,
  newSince,
  localWarning,
}: {
  path: string | null
  newSince: string | null
  localWarning: (what: string) => ReactNode
}) {
  const [date, setDate] = useState(newSince ? newSince.slice(0, 10) : '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  // Bumped to re-count after «нові з» changes.
  const [countRun, setCountRun] = useState(0)
  const { count, noGroup } = useLinkCount('prom', countRun)

  const saveDate = async () => {
    setBusy(true)
    setNote(null)
    try {
      const res = await postFeeds('/new-since', { platform: 'prom', date })
      setNote(res ? 'Дату збережено.' : 'Не вдалося зберегти дату.')
      if (res) setCountRun((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="2. Нові товари → Prom">
      <p style={{ margin: 0 }}>Нові товари сайту — файлом для імпорту в кабінеті Prom.</p>
      {localWarning('посилання на фото у файлі неробочі.')}
      <Steps
        items={[
          'Натисніть «Завантажити файл».',
          'Імпортуйте файл у кабінеті Prom — інструкція, розділ 7.',
        ]}
      />
      <label style={rowStyle}>
        <span>Нові товари з дати</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Button buttonStyle="secondary" size="small" disabled={busy} onClick={saveDate}>
          Зберегти дату
        </Button>
      </label>
      {path ? (
        <div style={rowStyle}>
          <Button buttonStyle="primary" size="small" el="anchor" url={`${path}?download=1`}>
            Завантажити файл
          </Button>
          <span style={mutedStyle}>Товарів у файлі: {count === null ? '…' : count}</span>
        </div>
      ) : (
        <p style={mutedStyle}>
          Ключ Prom ще не створено — файлу немає. Зверніться до адміністратора.
        </p>
      )}
      {noGroup !== null && (
        <p style={mutedStyle}>
          Не потрапили у файл: немає групи на Prom — {noGroup.length}
          {noGroup.length > 0 && `: ${noGroup.join(', ')}`}
        </p>
      )}
      {note && <p style={mutedStyle}>{note}</p>}
    </Section>
  )
}

/**
 * The permanent link of one platform («Службове»): full address + «Скопіювати»,
 * «Завантажити файл», number of products (Google; Prom shows it in the daily
 * block); «Змінити ключ».
 */
function LinkBox({
  platform,
  path,
  setPath,
  siteUrl,
  withCount = false,
}: {
  platform: LinkPlatform
  path: string | null
  setPath: (path: string) => void
  siteUrl: string
  withCount?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const url = path ? siteUrl.replace(/\/+$/, '') + path : null

  const rotate = async () => {
    if (
      path &&
      !window.confirm(
        `Змінити ключ ${FEED_PLATFORM_LABEL[platform]}? Старе посилання перестане працювати — нове треба буде вставити в кабінет платформи.`,
      )
    )
      return
    setBusy(true)
    setNote(null)
    try {
      const res = await postFeeds('/rotate-key', { platform })
      if (res?.path) setPath(res.path)
      setNote(res ? 'Новий ключ збережено.' : 'Не вдалося змінити ключ.')
    } finally {
      setBusy(false)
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

  return (
    <Section title="Посилання">
      {url ? (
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
            {withCount && <LinkCount platform={platform} />}
          </div>
        </>
      ) : (
        <p style={mutedStyle}>Ключ ще не створено — посилання немає.</p>
      )}
      <div style={rowStyle}>
        <Button buttonStyle="secondary" size="small" disabled={busy} onClick={rotate}>
          {path ? 'Змінити ключ' : 'Створити ключ'}
        </Button>
      </div>
      {note && <p style={mutedStyle}>{note}</p>}
    </Section>
  )
}

function LinkCount({ platform }: { platform: LinkPlatform }) {
  const { count } = useLinkCount(platform, 0)
  return <span style={mutedStyle}>Товарів у фіді: {count === null ? '…' : count}</span>
}
