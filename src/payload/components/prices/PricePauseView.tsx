import type { DocumentViewServerProps } from 'payload'

import { isStaff } from '@/lib/feeds/platforms'
import { readPause } from '@/lib/keycrm/price-pause'
import { isPriceFromKeycrm } from '@/lib/prices/config'

import { PricePauseClient } from './PricePauseClient'

/**
 * «Ціни з KeyCRM» (STAGE_PRICE_SYNC_1 step 2) — replaces the edit view of the
 * `price-pause` global: a round of KeyCRM prices with more than 50 changes waits
 * here for a person. Staff only (the global's read access is the first gate).
 */
export async function PricePauseView({ initPageResult }: DocumentViewServerProps) {
  const { req } = initPageResult
  if (!isStaff(req.user)) return <div style={{ padding: '2rem' }}>Немає доступу.</div>
  const state = await readPause(req.payload)
  return (
    <PricePauseClient
      items={state.items}
      foundAt={state.foundAt}
      appliedAt={state.appliedAt}
      appliedCount={state.appliedCount}
      apiRoute={req.payload.config.routes.api}
      enabled={isPriceFromKeycrm()}
    />
  )
}
