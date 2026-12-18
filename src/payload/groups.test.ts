import type { ClientUser } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { Banners } from './collections/Banners'
import { Brands } from './collections/Brands'
import { Categories } from './collections/Categories'
import { Donors } from './collections/Donors'
import { Leads } from './collections/Leads'
import { Media } from './collections/Media'
import { Models } from './collections/Models'
import { Orders } from './collections/Orders'
import { Pages } from './collections/Pages'
import { PartTypes } from './collections/PartTypes'
import { PickupPoints } from './collections/PickupPoints'
import { PricePushes } from './collections/PricePushes'
import { Products } from './collections/Products'
import { Reviews } from './collections/Reviews'
import { SearchSynonyms } from './collections/SearchSynonyms'
import { TelegramMessages } from './collections/TelegramMessages'
import { Users } from './collections/Users'
import { Vacancies } from './collections/Vacancies'
import { Feeds } from './globals/Feeds'
import { PricePause } from './globals/PricePause'
import { Seo } from './globals/Seo'
import { Settings } from './globals/Settings'
import { VacanciesPage } from './globals/VacanciesPage'
import { GROUP } from './groups'

// Some collections reach the data layer, which opens Payload from its config —
// not needed to read the admin options.
vi.mock('@/lib/payload', () => ({}))

const user = (role: string) => ({ id: 1, email: 'x@example.com', role }) as unknown as ClientUser

describe('admin menu (STAGE_ADMIN_SIMPLE)', () => {
  it('«Донори» are in the menu for admins only', () => {
    const hidden = Donors.admin?.hidden
    expect(typeof hidden).toBe('function')
    if (typeof hidden !== 'function') return
    expect(hidden({ user: user('admin') })).toBe(false)
    expect(hidden({ user: user('manager') })).toBe(true)
  })

  it('every menu entry sits in one of the four groups', () => {
    const groupOf = (e: { admin?: { group?: unknown } }) => e.admin?.group
    const daily = [Orders, Leads, Products, Reviews]
    const content = [Pages, Banners, Vacancies, Media, Settings, Seo, VacanciesPage]
    const refs = [Brands, Models, Categories, PartTypes, Donors, SearchSynonyms, PickupPoints]
    const service = [PricePushes, TelegramMessages, Users, Feeds, PricePause]
    expect(daily.map(groupOf)).toEqual(daily.map(() => GROUP.daily))
    expect(content.map(groupOf)).toEqual(content.map(() => GROUP.content))
    expect(refs.map(groupOf)).toEqual(refs.map(() => GROUP.refs))
    expect(service.map(groupOf)).toEqual(service.map(() => GROUP.service))
  })
})
