import { describe, expect, it } from 'vitest'

import { requisiteRows } from './requisites'

describe('requisiteRows — «Реквізити» on /oferta (polish 2, step 1)', () => {
  it('no data → no block', () => {
    expect(requisiteRows(undefined)).toEqual([])
    expect(requisiteRows(null)).toEqual([])
    expect(requisiteRows({})).toEqual([])
  })

  it('all values empty, null or whitespace → no block (heading included)', () => {
    expect(
      requisiteRows({
        name: '',
        edrpou: null,
        address: '   ',
        phone: undefined,
        email: '',
        shopAddress: '\n',
      }),
    ).toEqual([])
  })

  it('an empty ФОП field hides only its row', () => {
    const rows = requisiteRows({
      name: '',
      edrpou: '  ',
      address: null,
      phone: '+380 67 000 00 00',
      email: 'shop@example.com',
      shopAddress: '',
    })
    expect(rows.map((r) => r.key)).toEqual(['phone', 'email'])
  })

  it('keeps the 3A row order and trims values', () => {
    const rows = requisiteRows({
      shopAddress: 'Склад, вул. 1',
      email: 'e@x.ua',
      phone: '1',
      address: ' адреса ',
      edrpou: '123',
      name: 'ФОП',
    })
    expect(rows).toEqual([
      { key: 'name', value: 'ФОП' },
      { key: 'edrpou', value: '123' },
      { key: 'address', value: 'адреса' },
      { key: 'phone', value: '1' },
      { key: 'email', value: 'e@x.ua' },
      { key: 'shopAddress', value: 'Склад, вул. 1' },
    ])
  })
})
