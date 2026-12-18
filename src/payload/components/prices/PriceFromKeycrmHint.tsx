'use client'

import { useFormFields } from '@payloadcms/ui'

/**
 * Hint under «Ціна, ₴» of a product linked with KeyCRM while prices come from
 * KeyCRM (Р92, STAGE_PRICE_SYNC_1 step 3): the field is read-only there
 * (field access), the price is changed in the KeyCRM card. `enabled` —
 * PRICE_FROM_KEYCRM of the web process, passed by the field config.
 */
export function PriceFromKeycrmHint({ enabled }: { enabled?: boolean }) {
  const offerId = useFormFields(([fields]) => fields.keycrmOfferId?.value)
  if (!enabled || offerId == null || offerId === '') return null
  return (
    <div className="field-description">
      Ціну веде KeyCRM — змініть «Вартість» у картці KeyCRM, сайт підхопить протягом 20 хв.
    </div>
  )
}
