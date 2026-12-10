/**
 * Required delivery point (owner 10.12, DEV_CONTEXT §5 «Заказ»). Nova Poshta
 * «на відділення» / «на поштомат» and the Delivery warehouse must be PICKED from
 * the carrier list: the order carries the carrier ref of the city and the point.
 * Text typed into the field but not picked is not a choice. «До дверей» needs the
 * address fields the form has (city + address text). Pickup is not checked here.
 * Shared by the checkout form (field hint) and `placeOrder` (server guard).
 */

export type DeliveryKind = 'branch' | 'locker' | 'door'

export type DeliveryCheckInput = {
  type: 'np' | 'delivery' | 'pickup'
  /** Nova Poshta sub-type; Delivery has only warehouses (treated as 'branch'). */
  kind?: DeliveryKind
  city?: string
  cityRef?: string | null
  branch?: string
  branchRef?: string | null
}

/** The form field to flag, or null when the delivery block is complete. */
export type DeliveryField = 'city' | 'branch'

const filled = (s: string | null | undefined): boolean => Boolean(s && s.trim())

export function deliveryFieldErrors(d: DeliveryCheckInput): DeliveryField[] {
  if (d.type === 'pickup') return []
  const out: DeliveryField[] = []
  const door = d.type === 'np' && d.kind === 'door'
  if (door) {
    if (!filled(d.city)) out.push('city')
    if (!filled(d.branch)) out.push('branch')
    return out
  }
  // A point can only be picked after a city was picked from the list.
  if (!filled(d.city) || !filled(d.cityRef)) out.push('city')
  if (!filled(d.branch) || !filled(d.branchRef)) out.push('branch')
  return out
}
