'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { SearchIcon } from '@/components/ui/icons'
import { getDictionary } from '@/i18n/dictionaries'
import type { Locale } from '@/i18n/config'
import { trackSearch, trackSelectSuggestion } from '@/lib/analytics'

/**
 * Header search field + autocomplete (DEV_CONTEXT §7). Suggestions from 3
 * characters, 150 ms debounce, up to 8 items (products / models / categories),
 * keyboard navigation (↑/↓/Enter), Esc closes. No dedicated export for the
 * dropdown — assembled from menu-row / mini-card styles (manifest «без макета»).
 * Hidden on the home page (the hero carries the search there — PROJECT_CONTEXT).
 */

type Suggestion = {
  type: 'product' | 'model' | 'category'
  label: string
  sub?: string
  href: string
  photo?: string | null
  price?: number
}

const DEBOUNCE_MS = 150
const MIN_CHARS = 3

export function HeaderSearch({ locale = 'uk' }: { locale?: Locale }) {
  const router = useRouter()
  const pathname = usePathname()
  const dict = getDictionary(locale).search
  const prefix = locale === 'uk' ? '' : '/ru'
  const listId = useId()

  const [value, setValue] = useState('')
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)

  const boxRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abort = useRef<AbortController | null>(null)

  const closeList = useCallback(() => {
    setOpen(false)
    setActive(-1)
  }, [])

  const runFetch = useCallback(
    async (q: string) => {
      abort.current?.abort()
      const ctrl = new AbortController()
      abort.current = ctrl
      try {
        const res = await fetch(
          `${prefix}/api/search/suggest?q=${encodeURIComponent(q)}&locale=${locale}`,
          { signal: ctrl.signal },
        )
        if (!res.ok) return
        const data = (await res.json()) as { items: Suggestion[] }
        setItems(data.items ?? [])
        setActive(-1)
        setOpen(true)
      } catch {
        /* aborted or network — ignore */
      }
    },
    [locale, prefix],
  )

  const onChange = (next: string) => {
    setValue(next)
    if (timer.current) clearTimeout(timer.current)
    if (next.trim().length < MIN_CHARS) {
      setItems([])
      closeList()
      return
    }
    timer.current = setTimeout(() => runFetch(next.trim()), DEBOUNCE_MS)
  }

  const goSearch = useCallback(
    (q: string) => {
      const term = q.trim()
      if (!term) return
      trackSearch(term)
      closeList()
      router.push(`${prefix}/search?q=${encodeURIComponent(term)}`)
    },
    [closeList, prefix, router],
  )

  const pickItem = useCallback(
    (it: Suggestion) => {
      if (it.type === 'product')
        trackSelectSuggestion({ id: it.label, name: it.label, price: it.price })
      else trackSearch(value.trim())
      closeList()
      router.push(it.href)
    },
    [closeList, router, value],
  )

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeList()
      return
    }
    if (!open || !items.length) {
      if (e.key === 'Enter') {
        e.preventDefault()
        goSearch(value)
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (a + 1) % items.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active >= 0 && active < items.length) pickItem(items[active])
      else goSearch(value)
    }
  }

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) closeList()
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [closeList])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      abort.current?.abort()
    },
    [],
  )

  // Search is carried by the hero on the home page (PROJECT_CONTEXT §2).
  if (pathname === '/' || pathname === '/ru') return null

  const showList = open && items.length > 0

  return (
    <div ref={boxRef} className="dls-hsearch">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          goSearch(value)
        }}
        className="dls-hsearch__form"
        aria-label={dict.label}
      >
        <input
          type="search"
          aria-label={dict.label}
          placeholder={dict.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => {
            if (items.length) setOpen(true)
          }}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          className="dls-hsearch__input font-sans"
        />
        <button type="submit" aria-label={dict.submit} className="dls-hsearch__btn">
          <SearchIcon size="20" />
        </button>
      </form>

      {showList ? (
        <ul id={listId} role="listbox" aria-label={dict.label} className="dls-hsearch__list">
          {items.map((it, i) => (
            <li key={`${it.type}-${it.href}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                data-active={i === active ? 'true' : 'false'}
                onMouseEnter={() => setActive(i)}
                onClick={() => pickItem(it)}
                className="dls-hsearch__item"
              >
                {it.type === 'product' ? (
                  <span className="dls-hsearch__thumb" aria-hidden>
                    {it.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.photo} alt="" loading="lazy" />
                    ) : null}
                  </span>
                ) : (
                  <span className="dls-hsearch__kind" aria-hidden>
                    {it.type === 'model' ? dict.suggestModels : dict.suggestCategories}
                  </span>
                )}
                <span className="dls-hsearch__itemMain">
                  <span className="dls-hsearch__itemLabel">{it.label}</span>
                  {it.sub ? <span className="dls-hsearch__itemSub">OEM {it.sub}</span> : null}
                </span>
                {it.type === 'product' && it.price != null ? (
                  <span className="dls-hsearch__price">
                    {String(it.price).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₴
                  </span>
                ) : null}
              </button>
            </li>
          ))}
          <li role="option" aria-selected={false}>
            <button type="button" onClick={() => goSearch(value)} className="dls-hsearch__all">
              {dict.suggestAll.replace('{q}', value.trim())}
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  )
}
