'use client'

import { useFormFields } from '@payloadcms/ui'

import { isOnSale } from '@/lib/rules/discount'

/**
 * Hint under «Стара ціна» (polish 2, Г2): an old price that is not above the
 * current one is kept but shows no discount anywhere — e.g. after KeyCRM
 * raised the price.
 */
export function OldPriceHint() {
  const price = useFormFields(([fields]) => fields.price?.value)
  const oldPrice = useFormFields(([fields]) => fields.oldPrice?.value)
  if (oldPrice == null || oldPrice === '' || isOnSale(price, oldPrice)) return null
  return (
    <div className="field-description">
      Стара ціна не більша за поточну — знижка не показується.
    </div>
  )
}
