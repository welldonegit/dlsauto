import { describe, expect, it } from 'vitest'

import { resolveAvailability, parseQuantity } from './availability'
import { cleanDescriptionLines } from './description'
import { resolveModel, type ModelLite } from './model'
import { buildCodeTypeIndex, isSharedCode, oemCandidates, positionFromLabel } from './parse'
import { countCodes, resolveSku } from './sku'

import { normalizeOem } from '@/lib/rules'

// A minimal slice of the reference models (scripts/seed/catalog-reference.ts).
const MODELS: ModelLite[] = [
  { brand: 'Nissan', name: 'Navara', slug: 'navara-d22-1997', gen: 'D22', from: 1997, to: 2005 },
  { brand: 'Nissan', name: 'Navara', slug: 'navara-d40-2005', gen: 'D40', from: 2005, to: 2015 },
  {
    brand: 'Nissan',
    name: 'Pathfinder',
    slug: 'pathfinder-r51-2005',
    gen: 'R51',
    from: 2005,
    to: 2015,
  },
  { brand: 'Nissan', name: 'X-Trail', slug: 'x-trail-t30-2001', gen: 'T30', from: 2001, to: 2007 },
  { brand: 'Nissan', name: 'X-Trail', slug: 'x-trail-t31-2007', gen: 'T31', from: 2007, to: 2014 },
  { brand: 'Ford', name: 'Ranger', slug: 'ranger-1998', from: 1998, to: 2006, twin: 'b2500-1998' },
  { brand: 'Ford', name: 'Ranger', slug: 'ranger-2006', from: 2006, to: 2012, twin: 'bt-50-2006' },
  { brand: 'Mazda', name: 'B2500', slug: 'b2500-1998', from: 1998, to: 2006, twin: 'ranger-1998' },
  { brand: 'Mazda', name: 'BT-50', slug: 'bt-50-2006', from: 2006, to: 2012, twin: 'ranger-2006' },
  { brand: 'Mitsubishi', name: 'L200', slug: 'l200-iii-1996', gen: 'III', from: 1996, to: 2005 },
  { brand: 'Mitsubishi', name: 'L200', slug: 'l200-iv-2005', gen: 'IV', from: 2005, to: 2015 },
]
// Twins as in the reference (Р11): D40 ↔ Pathfinder R51.
MODELS[1].twin = 'pathfinder-r51-2005'
MODELS[2].twin = 'navara-d40-2005'

describe('resolveAvailability (Р57/Р58)', () => {
  it('«+» and «!» are in stock', () => {
    expect(resolveAvailability('+', '').status).toBe('in_stock')
    expect(resolveAvailability('!', '1').status).toBe('in_stock')
  })
  it('«−» is sold (page stays)', () => {
    expect(resolveAvailability('-', '1').status).toBe('sold')
    expect(resolveAvailability('−', '1').status).toBe('sold') // unicode minus
  })
  it('a bare digit is in stock but under-order → review', () => {
    const r = resolveAvailability('2', '2')
    expect(r.status).toBe('in_stock')
    expect(r.reasons).toContain('on_order')
  })
  it('quantity follows Prom; blank/0 → 1', () => {
    expect(parseQuantity('')).toBe(1)
    expect(parseQuantity('0')).toBe(1)
    expect(parseQuantity('30')).toBe(30)
    expect(resolveAvailability('+', '30').quantity).toBe(30)
  })
})

describe('resolveSku (Р59)', () => {
  // On Prom «5155373» is five different bonnets → duplicate code.
  const counts = countCodes(['5155373', '5155373', '80101EB330', 'MR#554 321', ''])
  it('unique safe code becomes the sku', () => {
    expect(resolveSku('80101EB330', '2703834567', counts)).toMatchObject({
      sku: '80101EB330',
      generated: false,
      reason: 'kod_unique',
    })
  })
  it('duplicate code is generated from promId', () => {
    expect(resolveSku('5155373', '111', counts)).toMatchObject({
      sku: 'PROM-111',
      reason: 'kod_duplicate',
    })
  })
  it('special chars force a generated sku', () => {
    expect(resolveSku('MR#554 321', '222', counts)).toMatchObject({
      sku: 'PROM-222',
      reason: 'kod_invalid',
    })
  })
  it('blank code → generated', () => {
    expect(resolveSku('', '333', counts)).toMatchObject({ sku: 'PROM-333', reason: 'kod_blank' })
  })
})

describe('resolveModel (Р60)', () => {
  it('twin group → primary model + twin in alsoFits', () => {
    const r = resolveModel(
      'Nissan navara pathfinder r51',
      'Двигун у зборі Navara d40 Pathfinder r51',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('navara-d40-2005')
    expect(r.alsoFitsSlugs).toEqual(['pathfinder-r51-2005'])
    expect(r.reasons).toEqual([])
  })
  it('two-generation group pins by gen token in the name', () => {
    const r = resolveModel(
      'Nissan X-Trail T30-T31 2000-2014',
      'Турбіна Nissan X-Trail T31 2008',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('x-trail-t31-2007')
  })
  it('two-generation group pins by a year range inside one gen', () => {
    const r = resolveModel(
      'Nissan X-Trail T30-T31 2000-2014',
      'Колектор впускний Nissan X-Trail 2001-2007',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('x-trail-t30-2001')
  })
  it('ambiguous span → primary gen + other gen in alsoFits, no review', () => {
    const r = resolveModel(
      'Nissan X-Trail T30-T31 2000-2014',
      'Капот Nissan X-Trail T30-T31 2000-2014',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('x-trail-t30-2001')
    expect(r.alsoFitsSlugs).toEqual(['x-trail-t31-2007'])
  })
  it('category-group resolves from compatibility, flagged for review (Р48)', () => {
    const r = resolveModel(
      'Двигуни',
      'Задній міст Nissan Navara D40 2.5 2008',
      'Navara|Pathfinder',
      MODELS,
    )
    expect(r.modelSlug).toBe('navara-d40-2005') // D40 pinned by year 2008
    expect(r.alsoFitsSlugs).toContain('pathfinder-r51-2005')
    expect(r.reasons).toContain('model')
  })
  it('tyres/disks need no model (Р49)', () => {
    const r = resolveModel('Диски и резина', 'Диски R16 6x139.7 Toyota Hilux', '', MODELS, 'Диски')
    expect(r.modelSlug).toBeNull()
    expect(r.reasons).toEqual([])
  })
  it('no group and no compatibility → undetermined → review', () => {
    const r = resolveModel('Корневая группа', 'Якась деталь', '', MODELS)
    expect(r.modelSlug).toBeNull()
    expect(r.reasons).toContain('model')
  })
})

describe('resolveModel — generation from the name (Р79, owner 03.12)', () => {
  it('body index beats years: «D22» with D40 years → D22', () => {
    const r = resolveModel(
      'Nissan navara pathfinder r51',
      'Капот Nissan NAVARA D22 2005-2015',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('navara-d22-1997')
  })
  it('a single boundary year decides nothing (2005 is both D22 and D40)', () => {
    const r = resolveModel('Мосты,Редукторы', 'Міст задній Nissan Navara 2005', 'Navara', MODELS)
    expect(r.modelSlug).toBe('navara-d22-1997') // the compat default, not «by year»
    expect(r.alsoFitsSlugs).toEqual(['navara-d40-2005'])
  })
  it('two-digit years count: «L-200 05-15» → L200 IV', () => {
    const r = resolveModel('АКПП/МКПП', 'КПП механічна Mitsubishi L-200 05-15', 'L200', MODELS)
    expect(r.modelSlug).toBe('l200-iv-2005')
    expect(r.alsoFitsSlugs).toEqual([])
  })
  it('the name beats the Prom model-group; alsoFits follows the new generation', () => {
    const r = resolveModel(
      'Nissan navara pathfinder r51',
      'Рульовий редуктор Nissan NAVARA D22 49200VK91B',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('navara-d22-1997')
    expect(r.alsoFitsSlugs).toEqual([]) // no Pathfinder R51 on a D22
    expect(r.reasons).toEqual([])
  })
  it('mixed signs (B2500 = old, 2006–2012 = new) keep the group model → review', () => {
    const r = resolveModel(
      'Ford Ranger / Mazda B2500 1998–2006',
      'Маточина передня Ford Ranger Mazda B2500 2.5 DTi 2006-2012 3666526',
      '',
      MODELS,
    )
    expect(r.modelSlug).toBe('ranger-1998')
    expect(r.alsoFitsSlugs).toEqual(['b2500-1998'])
    expect(r.reasons).toEqual(['model'])
  })
  it('uk and ru names pointing to different generations → mixed', () => {
    const r = resolveModel(
      'Ford Ranger / Mazda B2500 1998–2006',
      'Фара ліва Ford Ranger Mazda BT-50 2006-2012',
      '',
      MODELS,
      '',
      'Фара левая Ford Ranger Mazda B2500 2.5 DTi 1998-2006',
    )
    expect(r.modelSlug).toBe('ranger-1998')
    expect(r.reasons).toEqual(['model'])
  })
  it('no signs (or signs for both generations) → as before', () => {
    const plain = resolveModel(
      'Ford Ranger / Mazda B2500 1998–2006',
      'Стартер Ford Ranger',
      '',
      MODELS,
    )
    expect(plain).toEqual({
      modelSlug: 'ranger-1998',
      alsoFitsSlugs: ['b2500-1998'],
      reasons: [],
    })
    const both = resolveModel(
      'Ford Ranger / Mazda B2500 1998–2006',
      'Стартер Ford Ranger Mazda B2500 BT-50 2.5D 1998–2012 4348654',
      '',
      MODELS,
    )
    expect(both).toEqual(plain)
  })
  it('ND22-0001 (investigation 03.12): D40 axle in «Мосты,Редукторы» → D40, not D22', () => {
    const r = resolveModel(
      'Мосты,Редукторы',
      'Задній міст Nissan Navara D40 2.5 YD25DDTi 2005–2015 3.692 46/13 сумісний з Nissan Pathfinder R51',
      'Navara|Pathfinder',
      MODELS,
    )
    expect(r.modelSlug).toBe('navara-d40-2005')
    expect(r.alsoFitsSlugs).toEqual(['pathfinder-r51-2005'])
    expect(r.reasons).toEqual(['model']) // category group stays on review (Р48)
  })
  it('FR98-0001 (investigation 03.12): 2006–2012 gearbox → new Ranger + BT-50', () => {
    const r = resolveModel(
      'АКПП/МКПП',
      'Механічна КПП Ford Ranger 2.5 DiTDCi / Mazda BT-50 2.5D 2006–2012 1490758',
      'Ranger',
      MODELS,
    )
    expect(r.modelSlug).toBe('ranger-2006')
    expect(r.alsoFitsSlugs).toEqual(['bt-50-2006'])
  })
})

describe('shared OEM code across types (Р47)', () => {
  // YD25DDTi sits on an engine AND a cabin in the client data — must not be OEM.
  const index = buildCodeTypeIndex([
    { oem: ['YD25DDTi'], type: 'Двигун у зборі' },
    { oem: ['yd25 ddti'], type: 'Рама / кабіна / кузов' },
    { oem: ['80101EB330'], type: 'Двері' },
  ])
  it('a code on ≥2 distinct types is shared', () => {
    expect(isSharedCode(normalizeOem('YD25DDTi'), index)).toBe(true)
  })
  it('a code on a single type is not shared', () => {
    expect(isSharedCode(normalizeOem('80101EB330'), index)).toBe(false)
  })
})

describe('oemCandidates + positionFromLabel', () => {
  it('splits «Код запчастини» and MPN, drops Код_товару', () => {
    const row = {
      mpn: '1447185',
      chars: [{ name: 'Код запчастини', unit: '', value: '80101EB330; 80100EB330' }],
    }
    expect(oemCandidates(row as never)).toEqual(['80101EB330', '80100EB330', '1447185'])
  })
  it('maps uk markup labels to position values', () => {
    expect(positionFromLabel('передня ліва')).toBe('front-left')
    expect(positionFromLabel('задня')).toBe('rear')
    expect(positionFromLabel('')).toBeNull()
  })
})

describe('cleanDescriptionLines (§14.3)', () => {
  const html =
    `<p><span style="font-size:14px">Маємо в наявності двигун до Nissan Navara D40</span></p>
<p><span style="font-size:14px"><strong>Перед замовленням зв` +
    '`' +
    `яжіться з нами для уточнення наявності</strong></span></p>
<p>Наші переваги</p><ul><li>Гарантія 14 діб</li><li>Відправка по всій Україні</li></ul>`
  it('strips tags, the contact line and the boilerplate footer', () => {
    const lines = cleanDescriptionLines(html)
    expect(lines).toEqual(['Маємо в наявності двигун до Nissan Navara D40'])
  })
})
