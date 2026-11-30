import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * Seed fixtures must satisfy the same required-field invariants as the Payload
 * product form, so a seeded product can be re-saved in the admin without a
 * validation error (DEV_CONTEXT §4; Р6). specValues.label / specValues.value are
 * `required` + localized — an empty one fails the form on any later save.
 *
 * This is the cheap, DB-less half of the guard (runs in CI). The write-side half
 * — that the seed actually persists both locales — is covered by the DB-backed
 * `pnpm check:seed` probe, which needs a running Postgres and is not in CI.
 */
const FIXTURE = fileURLToPath(new URL('../scripts/seed/fixtures/prom-sample.json', import.meta.url))

type SpecValue = { key?: string; label?: string; value?: string }
type FixtureProduct = { sku: string; specValues?: SpecValue[] }

const products: FixtureProduct[] = JSON.parse(readFileSync(FIXTURE, 'utf8'))

const nonEmpty = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0

describe('seed fixtures — product spec values', () => {
  it('has products', () => {
    expect(products.length).toBeGreaterThan(0)
  })

  for (const p of products) {
    for (const [i, sv] of (p.specValues ?? []).entries()) {
      it(`${p.sku} specValues[${i}] has a non-empty required label and value`, () => {
        expect(nonEmpty(sv.label), `label of ${p.sku} specValues[${i}]`).toBe(true)
        expect(nonEmpty(sv.value), `value of ${p.sku} specValues[${i}]`).toBe(true)
      })
    }
  }
})
