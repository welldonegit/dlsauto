import { describe, expect, it } from 'vitest'

import type { ArchiveFile } from './archive'
import { findRowFolder, indexFolders } from './folders'
import {
  decodeCp866,
  decodeEntryName,
  isServiceEntry,
  nameKey,
  naturalCompare,
  unsafePathReason,
} from './names'

describe('names (ARCH §8)', () => {
  it('compares NFC, case-insensitive, trimmed, apostrophes as one', () => {
    expect(nameKey(' Й ')).toBe(nameKey('й'.normalize('NFD')))
    expect(nameKey('Бампер-Ranger')).toBe('бампер-ranger')
    expect(nameKey('Об’єм')).toBe(nameKey("об'єм"))
    expect(nameKey('a   b')).toBe('a b')
  })

  it('decodes CP866 (Windows Explorer) incl. Ukrainian Є/Ї', () => {
    expect(CP866_LENGTH_OK).toBe(true)
    expect(decodeCp866(Buffer.from([0x8f, 0xe0, 0xa8, 0xaa, 0xab, 0xa0, 0xa4]))).toBe('Приклад')
    expect(decodeCp866(Buffer.from([0xf2, 0xf3, 0xf4, 0xf5]))).toBe('ЄєЇї')
  })

  it('decodes names by flag, else UTF-8, else CP866', () => {
    const utf = Buffer.from('фото/1.jpg', 'utf8')
    expect(decodeEntryName(utf, 0x800).name).toBe('фото/1.jpg')
    expect(decodeEntryName(utf, 0).source).toBe('utf8')
    expect(decodeEntryName(Buffer.from([0xe4, 0xae, 0xe2, 0xae]), 0)).toEqual({
      name: 'фото',
      source: 'cp866',
    })
    expect(decodeEntryName(Buffer.from('1/a.jpg'), 0).name).toBe('1/a.jpg')
  })

  it('flags unsafe paths', () => {
    expect(unsafePathReason('1/a.jpg')).toBeNull()
    expect(unsafePathReason('1/..a.jpg')).toBeNull()
    expect(unsafePathReason('../a')).not.toBeNull()
    expect(unsafePathReason('/a')).not.toBeNull()
    expect(unsafePathReason('a\\b')).not.toBeNull()
  })

  it('skips service entries', () => {
    expect(isServiceEntry(['__MACOSX', '1', '._a.jpg'])).toBe(true)
    expect(isServiceEntry(['1', '._a.jpg'])).toBe(true)
    expect(isServiceEntry(['1', '.DS_Store'])).toBe(true)
    expect(isServiceEntry(['1', 'thumbs.db'])).toBe(true)
    expect(isServiceEntry(['1', 'a.jpg'])).toBe(false)
  })

  it('sorts naturally: 1, 2, 10', () => {
    expect(['10.jpg', '2.jpg', '1.jpg', 'IMG_10.jpg', 'IMG_2.jpg'].sort(naturalCompare)).toEqual([
      '1.jpg',
      '2.jpg',
      '10.jpg',
      'IMG_2.jpg',
      'IMG_10.jpg',
    ])
  })

  it('the guide rule: «1.jpg» or a «0_» prefix puts a phone-named photo first', () => {
    const phone = ['7914759176_w1280_h1280_photo_4_a.webp', '7914759176_w1280_h1280_photo_1_b.webp']
    expect([...phone, '0_7914759176_w1280_h1280_photo_1_b.webp'].sort(naturalCompare)[0]).toBe(
      '0_7914759176_w1280_h1280_photo_1_b.webp',
    )
    expect([...phone, '1.jpg'].sort(naturalCompare)[0]).toBe('1.jpg')
  })
})

const CP866_LENGTH_OK =
  decodeCp866(Buffer.from(Array.from({ length: 128 }, (_, i) => i + 128))).length === 128

const f = (p: string): ArchiveFile => ({ path: p, size: 1, kind: 'jpeg' })

describe('row folders (ARCH §8)', () => {
  it('main photo first in natural order; defects subfolder; nested and root files apart', () => {
    const idx = indexFolders([
      f('1/10.jpg'),
      f('1/2.jpg'),
      f('1/1.jpg'),
      f('1/Дефекти/b.jpg'),
      f('1/інше/x.jpg'),
      f('readme.jpg'),
    ])
    const one = findRowFolder(idx, '1')!
    expect(one.photos.map((p) => p.path)).toEqual(['1/1.jpg', '1/2.jpg', '1/10.jpg'])
    expect(one.defects.map((p) => p.path)).toEqual(['1/Дефекти/b.jpg'])
    expect(one.nested).toEqual(['1/інше/x.jpg'])
    expect(idx.rootFiles).toEqual(['readme.jpg'])
    expect(idx.wrapper).toBeNull()
  })

  it('looks through a single wrapper folder when no row folder is at the root', () => {
    const files = [f('Фото/1/a.jpg'), f('Фото/бампер/a.jpg')]
    expect(indexFolders(files, ['1', 'бампер']).wrapper).toBe('Фото')
    expect(findRowFolder(indexFolders(files, ['1']), '1')).not.toBeNull()
    expect(indexFolders(files, null).wrapper).toBe('Фото')
    // A row folder named like the only root folder: no look-through.
    expect(indexFolders([f('Фото/a.jpg')], ['фото']).wrapper).toBeNull()
    // A single folder with photos inside is a row folder, not a wrapper.
    expect(indexFolders([f('фара/1.jpg')], ['1']).wrapper).toBeNull()
  })

  it('a single row folder with photos and «дефекти» is found by its row, not looked through', () => {
    const files = [
      f('Бампер-Ranger/2.jpg'),
      f('Бампер-Ranger/1.jpg'),
      f('Бампер-Ranger/дефекти/d.jpg'),
    ]
    for (const wanted of [['бампер-ranger'], ['1', 'бампер-ranger'], ['інша'], null]) {
      const idx = indexFolders(files, wanted)
      expect(idx.wrapper).toBeNull()
      const row = findRowFolder(idx, ' БАМПЕР-RANGER ')!
      expect(row.photos.map((p) => p.path)).toEqual(['Бампер-Ranger/1.jpg', 'Бампер-Ranger/2.jpg'])
      expect(row.defects.map((p) => p.path)).toEqual(['Бампер-Ranger/дефекти/d.jpg'])
    }
  })

  it('reports folders that differ only by case or spaces', () => {
    const idx = indexFolders([f('Бампер/a.jpg'), f('бампер /b.jpg')])
    expect(idx.clashes.sort()).toEqual(['Бампер', 'бампер '].sort())
  })
})
