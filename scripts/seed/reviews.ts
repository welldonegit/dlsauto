/**
 * Sample reviews of the demo seed (`db:seed --demo`, dev/tests only). One list
 * for the seed and for `apply:client-1412`, which recognises the reviews the seed
 * wrote by author + text and takes them off the site (client 14.12: only real
 * reviews from the form). The seed writes them unpublished for the same reason.
 * A `productSku` ties the review to one product (DLS-3C-125 — the Toyota Hilux
 * disks); the rest are site-wide. `photo` — a key of the seed's review photos.
 */
export type SeedReview = {
  author: string
  rating: number
  text: string
  photo: 'hub' | 'engine' | 'bumper' | null
  date: string
  productSku?: string
}

export const SEED_REVIEWS: readonly SeedReview[] = [
  {
    author: 'Олександр',
    rating: 5,
    text: 'Замовляв фару на Ranger, переживав через стан — на фото маркером були позначені дві подряпини, у реалі так і є, нічого зайвого. Поставив, працює. Відправили в той же день.',
    photo: 'hub',
    date: '2026-09-28',
  },
  {
    author: 'Віталій, СТО «АвтоМайстер»',
    rating: 5,
    text: 'СТО з Дніпра, беремо запчастини для клієнтів регулярно. Привозять самі, якщо деталь не підходить — міняють без питань. Це головне.',
    photo: null,
    date: '2026-09-21',
  },
  {
    author: 'Андрій',
    rating: 4,
    text: 'Двигун на Навару приїхав з відео запуску і пробігом донора. Один мінус — довго погоджували передплату, але це моя обережність, не їхня.',
    photo: 'engine',
    date: '2026-09-14',
  },
  {
    author: 'Дмитро',
    rating: 5,
    text: 'Шукав дзеркало на Grand Cherokee по всій Україні, тут було в наявності. Менеджер за 5 хвилин перевірив, чи підійде на мій рік.',
    photo: null,
    date: '2026-09-09',
  },
  {
    author: 'Сергій',
    rating: 5,
    text: 'Забирав самовивозом, показали деталь до оплати, дали оглянути. Нормальні люди, не перший раз вже.',
    photo: null,
    date: '2026-09-02',
  },
  {
    author: 'Ігор',
    rating: 5,
    text: 'Бампер прийшов у плівці, без нових пошкоджень. Ціна в півтора рази нижча за нову копію, стан кращий.',
    photo: 'bumper',
    date: '2026-08-27',
  },
  {
    author: 'Руслан',
    rating: 5,
    text: 'Диски прийшли в описаному стані, без прихованих тріщин. Віддав на шиномонтаж — баланс тримають, биття немає. За ці гроші дуже добре.',
    photo: null,
    date: '2026-10-02',
    productSku: 'DLS-3C-125',
  },
  {
    author: 'Тарас',
    rating: 4,
    text: 'Комплект дисків під мій розмір, резина ще жива. Одне колесо трохи брудніше за інші, але це дрібниця — відмив. Самовивозом забрав у Запоріжжі.',
    photo: null,
    date: '2026-09-30',
    productSku: 'DLS-3C-125',
  },
  {
    author: 'Богдан',
    rating: 5,
    text: 'Питав про сумісність по телефону — підказали PCD і виліт, усе зійшлось. Прикрутив без перехідників. Дякую за консультацію.',
    photo: null,
    date: '2026-09-25',
    productSku: 'DLS-3C-125',
  },
]
