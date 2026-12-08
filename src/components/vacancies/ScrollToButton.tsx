'use client'

import type { ReactNode } from 'react'

import { Button } from '@/components/ui/Button'

/**
 * Primary button that scrolls the page to a section (STAGE_VACANCIES: «Переглянути
 * відкриті вакансії» → the list, «Відгукнутись на вакансію» → the form). Smooth,
 * or instant under prefers-reduced-motion — as in the export.
 */
export function ScrollToButton({ targetId, children }: { targetId: string; children: ReactNode }) {
  return (
    <Button
      variant="primary"
      size="lg"
      fullWidth
      onClick={() => {
        const el = document.getElementById(targetId)
        if (!el) return
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        window.scrollTo({
          top: el.getBoundingClientRect().top + window.scrollY,
          behavior: reduce ? 'auto' : 'smooth',
        })
      }}
    >
      {children}
    </Button>
  )
}
