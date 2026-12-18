'use client'

import { useFormFields } from '@payloadcms/ui'

import { OLD_PRICE_HINT, showOldPriceHint } from '@/lib/rules/discount'

/**
 * Hint under «Стара ціна» (polish 2, Г2): an old price is set but gives no
 * discount (`isOnSale` false — not ≥ 1 % above the price, e.g. after KeyCRM
 * raised it); the value is kept.
 */
export function OldPriceHint() {
  const price = useFormFields(([fields]) => fields.price?.value)
  const oldPrice = useFormFields(([fields]) => fields.oldPrice?.value)
  if (!showOldPriceHint(price, oldPrice)) return null
  return <div className="field-description">{OLD_PRICE_HINT}</div>
}
