/**
 * monoPay integration (DEV_CONTEXT §6, prompt §Б). Creates a payment invoice
 * (prepayment or full) and verifies the payment webhook signature. Token from
 * env (`MONOPAY_TOKEN`); with no token `isConfigured()` is false and the checkout
 * treats «Карткою онлайн» as "manager sends a payment link after confirmation" —
 * the order is still placed (prompt §Б). Server-side only; the token never
 * reaches the browser.
 *
 * Webhook signature: monoPay signs the raw body with ECDSA (SHA-256); the base64
 * signature arrives in `X-Sign`. We verify it against the merchant public key
 * (base64-encoded PEM) from env (`MONOPAY_WEBHOOK_PUBKEY`) or fetched from the
 * API. Verify BEFORE trusting the body (DEV_CONTEXT §6).
 */
import { createVerify } from 'node:crypto'

import { type FetchLike, requestJson } from '@/integrations/http'

const API_BASE = 'https://api.monobank.ua/api/merchant'
const CCY_UAH = 980

export type InvoiceBasketItem = { name: string; qty: number; sum: number; code?: string }

export type CreateInvoiceInput = {
  /** Amount in UAH (hryvnias) — converted to kopecks for the API. */
  amount: number
  /** Order reference (our order number). */
  reference: string
  /** Human description shown on the payment page. */
  destination?: string
  redirectUrl?: string
  webHookUrl?: string
  basket?: InvoiceBasketItem[]
  /** Invoice validity in seconds (default 24h). */
  validity?: number
}

export type CreateInvoiceResult = { invoiceId: string; pageUrl: string }

/** monoPay webhook body (subset we use). `status` drives order.payment.paid. */
export type MonopayWebhook = {
  invoiceId: string
  status: 'created' | 'processing' | 'hold' | 'success' | 'failure' | 'reversed' | 'expired'
  amount?: number
  ccy?: number
  reference?: string
  modifiedDate?: string
}

function token(override?: string): string {
  return override ?? process.env.MONOPAY_TOKEN ?? ''
}

export function isConfigured(override?: string): boolean {
  return token(override).length > 0
}

export async function createInvoice(
  input: CreateInvoiceInput,
  opts: { token?: string; fetchImpl?: FetchLike } = {},
): Promise<CreateInvoiceResult> {
  const key = token(opts.token)
  const body = {
    amount: Math.round(input.amount * 100),
    ccy: CCY_UAH,
    merchantPaymInfo: {
      reference: input.reference,
      destination: input.destination ?? `Замовлення ${input.reference}`,
      ...(input.basket ? { basketOrder: input.basket } : {}),
    },
    ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
    ...(input.webHookUrl ? { webHookUrl: input.webHookUrl } : {}),
    validity: input.validity ?? 24 * 60 * 60,
  }
  return requestJson<CreateInvoiceResult>('monopay', `${API_BASE}/invoice/create`, {
    method: 'POST',
    headers: { 'X-Token': key },
    body,
    fetchImpl: opts.fetchImpl,
  })
}

/** Fetch the merchant public key (base64 PEM) — used when the env key is absent. */
export async function fetchPublicKey(
  opts: {
    token?: string
    fetchImpl?: FetchLike
  } = {},
): Promise<string> {
  const res = await requestJson<{ key: string }>('monopay', `${API_BASE}/pubkey`, {
    headers: { 'X-Token': token(opts.token) },
    fetchImpl: opts.fetchImpl,
  })
  return res.key
}

/**
 * Verify a webhook. `rawBody` MUST be the exact bytes received (not re-serialized
 * JSON). `xSign` is the base64 `X-Sign` header. `pubKeyBase64` defaults to
 * `MONOPAY_WEBHOOK_PUBKEY`. Returns false on any error (never throws), so a bad
 * signature is simply rejected.
 */
export function verifyWebhookSignature(
  rawBody: string,
  xSign: string,
  pubKeyBase64?: string,
): boolean {
  const keyB64 = pubKeyBase64 ?? process.env.MONOPAY_WEBHOOK_PUBKEY ?? ''
  if (!keyB64 || !xSign) return false
  try {
    const pubKeyPem = Buffer.from(keyB64, 'base64').toString('utf8')
    const verifier = createVerify('SHA256')
    verifier.update(rawBody)
    verifier.end()
    return verifier.verify(pubKeyPem, Buffer.from(xSign, 'base64'))
  } catch {
    return false
  }
}
