import type { Endpoint, GlobalConfig } from 'payload'
import type { Pool } from 'pg'

import { isStaff } from '@/lib/feeds/platforms'
import { applyPause } from '@/lib/keycrm/price-pause'

import { isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * «Ціни з KeyCRM» (STAGE_PRICE_SYNC_1 step 2, owner 18.12) — a service global:
 * the list of a round of KeyCRM prices that changed more than 50 prices and was
 * not applied, waiting for a person. Written by the worker only; the edit view is
 * the confirmation page (`PricePauseView`): the number, the list (артикул,
 * було → стало) and «Застосувати ціни з KeyCRM». Staff (admin / manager) only.
 */
const apply: Endpoint = {
  path: '/apply',
  method: 'post',
  handler: async (req) => {
    if (!isStaff(req.user)) return Response.json({ error: 'forbidden' }, { status: 403 })
    // Product writes run their own hooks here (web process): cache dropped, the
    // Prom queue filled.
    // The pool directly (not lib/keycrm/db): the config graph stays free of the
    // KeyCRM client, which the migrate image does not configure.
    const pool = (req.payload.db as unknown as { pool: Pool }).pool
    const r = await applyPause({ payload: req.payload, pool })
    return Response.json(
      { applied: r.applied.length, skipped: r.skipped },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  },
}

export const PricePause: GlobalConfig = {
  slug: 'price-pause',
  label: 'Ціни з KeyCRM',
  access: { read: isAdminOrManager, update: () => false },
  admin: {
    group: GROUP.service,
    hideAPIURL: true,
    components: {
      views: {
        edit: {
          default: { Component: '/payload/components/prices/PricePauseView#PricePauseView' },
        },
      },
    },
  },
  fields: [
    // [{ productId, sku, offerId, from, to }] — the round's changes, by sku.
    { name: 'items', type: 'json', label: 'Зміни цін, що чекають підтвердження' },
    { name: 'foundAt', type: 'date', label: 'Знайдено' },
    { name: 'appliedAt', type: 'date', label: 'Застосовано' },
    { name: 'appliedCount', type: 'number', label: 'Застосовано цін' },
  ],
  endpoints: [apply],
}
