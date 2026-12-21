/**
 * GA4 `item_list_name` values for the product lists. Analytics names, not UI
 * text: they stay the same on every site language so the reports do not split
 * by locale (STAGE_RU_4). Lists that pass their visible heading keep doing so.
 */
export const LIST_NAME = {
  products: 'Товари',
  catalog: 'Каталог',
  search: 'Результати пошуку',
  favorites: 'Обране',
  favoritesMore: 'Ще на ваше авто',
  recommend: 'Може знадобитися',
  recent: 'Ви дивилися',
} as const
