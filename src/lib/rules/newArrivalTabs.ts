/**
 * «Нові надходження» tabs (owner 07.12): «Усі» (`allLabel`, from the dictionary) plus one tab per category that
 * has at least one of the shown cards, in first-seen order — so no tab is ever
 * empty. No cards at all → no tabs: the block is not rendered (heading and
 * «Усі надходження» included). The selected car does not filter the block.
 */
export type NewArrivalTab = { key: string; label: string }

export function newArrivalTabs(
  cards: readonly { cat?: string | null }[],
  allLabel: string,
): NewArrivalTab[] {
  if (!cards.length) return []
  const seen = new Set<string>()
  const tabs: NewArrivalTab[] = [{ key: 'all', label: allLabel }]
  for (const c of cards) {
    if (c.cat && !seen.has(c.cat)) {
      seen.add(c.cat)
      tabs.push({ key: c.cat, label: c.cat })
    }
  }
  return tabs
}
