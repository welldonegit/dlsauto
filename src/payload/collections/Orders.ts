import type { CollectionConfig } from 'payload'

import { cancelOrder } from '@/lib/order-cancel'

import { isAdmin, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Orders (DEV_CONTEXT §4, §6): a mirror of KeyCRM. In the admin they are
 * read-only with a link out to KeyCRM (built from settings.keycrmBaseUrl +
 * keycrmId). Created by the checkout server action in stage 5; here the shape
 * is modeled and locked to read-only for staff.
 */
export const Orders: CollectionConfig = {
  slug: 'orders',
  labels: { singular: 'Замовлення', plural: 'Замовлення' },
  access: { read: isAdminOrManager, create: isAdmin, update: isAdmin, delete: isAdmin },
  admin: {
    useAsTitle: 'number',
    defaultColumns: ['number', 'status', 'syncStatus', 'createdAt'],
    group: GROUP.daily,
    // Everything is a mirror — managers read, no one edits by hand.
    description: 'Замовлення з сайту. Змінюйте їх у KeyCRM — тут лише перегляд.',
  },
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'number', type: 'text', required: true, label: 'Номер' },
        { name: 'keycrmId', type: 'text', label: 'Номер у KeyCRM' },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'status',
          type: 'text',
          label: 'Статус (з KeyCRM)',
        },
        {
          name: 'syncStatus',
          type: 'select',
          defaultValue: 'pending',
          label: 'Передано в KeyCRM',
          options: [
            { label: 'Очікує', value: 'pending' },
            { label: 'Передано', value: 'synced' },
            { label: 'Помилка', value: 'failed' },
          ],
        },
      ],
    },
    {
      // KeyCRM sync state (stage 6, KEYCRM_PLAN §3.4 п. 3–4). The worker retries
      // pending/failed orders with a growing pause; the last error is shown here.
      // `keycrmStatusChangedAt` = status_changed_at of the last applied status
      // webhook — an older retry is ignored (Р87).
      type: 'row',
      fields: [
        { name: 'syncAttempts', type: 'number', defaultValue: 0, label: 'Спроб передати в KeyCRM' },
        { name: 'syncedAt', type: 'date', label: 'Передано в KeyCRM (дата)' },
        { name: 'keycrmStatusId', type: 'number', label: 'Код статусу в KeyCRM' },
        {
          name: 'keycrmStatusChangedAt',
          type: 'date',
          admin: { hidden: true },
          label: 'KeyCRM — час останньої зміни статусу',
        },
      ],
    },
    { name: 'syncError', type: 'text', label: 'Помилка передачі в KeyCRM' },
    {
      name: 'items',
      type: 'array',
      label: 'Позиції',
      labels: { singular: 'Позиція', plural: 'Позиції' },
      fields: [
        { name: 'product', type: 'relationship', relationTo: 'products', label: 'Товар' },
        { name: 'price', type: 'number', label: 'Ціна за одиницю на момент замовлення' },
        { name: 'qty', type: 'number', defaultValue: 1, label: 'Кількість' },
      ],
    },
    {
      name: 'customer',
      type: 'group',
      label: 'Покупець',
      fields: [
        { name: 'name', type: 'text', label: 'Імʼя' },
        { name: 'phone', type: 'text', label: 'Телефон' },
        { name: 'email', type: 'email', label: 'Електронна пошта' },
      ],
    },
    {
      name: 'delivery',
      type: 'group',
      label: 'Доставка',
      fields: [
        {
          name: 'type',
          type: 'select',
          label: 'Спосіб',
          options: [
            { label: 'Нова Пошта', value: 'np' },
            { label: 'Delivery', value: 'delivery' },
            { label: 'Самовивіз', value: 'pickup' },
          ],
        },
        { name: 'warehouse', type: 'text', label: 'Відділення' },
        {
          name: 'point',
          type: 'relationship',
          relationTo: 'pickup-points',
          label: 'Пункт самовивозу',
        },
        { name: 'address', type: 'text', label: 'Адреса' },
        // Carrier refs from the checkout autocomplete (stage 6, KEYCRM_PLAN §3.4 п. 2):
        // a Nova Poshta warehouse ref goes to KeyCRM as `shipping.warehouse_ref`.
        { name: 'cityRef', type: 'text', label: 'Код міста у перевізника' },
        { name: 'warehouseRef', type: 'text', label: 'Код відділення у перевізника' },
      ],
    },
    {
      name: 'payment',
      type: 'group',
      label: 'Оплата',
      fields: [
        { name: 'type', type: 'text', label: 'Тип' },
        { name: 'prepaymentAmount', type: 'number', label: 'Сума передоплати, ₴' },
        { name: 'monopayInvoiceId', type: 'text', label: 'Номер рахунку monoPay' },
        { name: 'paid', type: 'checkbox', defaultValue: false, label: 'Оплачено' },
        // monoPay invoice lifecycle (STAGE_MONOPAY). One invoice per order: the URL
        // and validity are stored so a repeat click / reload / back returns the same
        // link until it expires or is paid. `monopayModifiedDate` is the webhook's own
        // timestamp — the webhook handler applies an event only if it is newer than the
        // one on record (out-of-order protection; a refund/cancel may arrive after
        // «success»). `monopayStatusChecks`/`monopayLastCheckAt` drive the worker's
        // safety status check (at most a few tries, growing pause) when no webhook came.
        { name: 'monopayPageUrl', type: 'text', label: 'Посилання на оплату monoPay' },
        { name: 'monopayValidUntil', type: 'date', label: 'Рахунок дійсний до' },
        { name: 'monopayModifiedDate', type: 'date', label: 'monoPay: остання зміна' },
        {
          name: 'monopayStatus',
          type: 'select',
          label: 'Статус оплати monoPay',
          options: [
            { label: 'Створено', value: 'created' },
            { label: 'Обробка', value: 'processing' },
            { label: 'Заморожено', value: 'hold' },
            { label: 'Успішно', value: 'success' },
            { label: 'Відмова', value: 'failure' },
            { label: 'Повернено', value: 'reversed' },
            { label: 'Протерміновано', value: 'expired' },
          ],
        },
        {
          name: 'monopayStatusChecks',
          type: 'number',
          defaultValue: 0,
          label: 'Скільки разів сайт перепитав статус оплати',
        },
        {
          name: 'monopayLastCheckAt',
          type: 'date',
          label: 'Коли сайт востаннє перепитав статус оплати',
        },
      ],
    },
    {
      name: 'totals',
      type: 'group',
      label: 'Суми',
      fields: [
        { name: 'subtotal', type: 'number', label: 'Сума товарів, ₴' },
        { name: 'total', type: 'number', label: 'Разом, ₴' },
      ],
    },
    {
      name: 'utm',
      type: 'group',
      label: 'Звідки прийшов покупець (UTM)',
      admin: { description: 'Реклама або сайт, з якого покупець прийшов уперше.' },
      fields: [
        { name: 'source', type: 'text', label: 'Джерело' },
        { name: 'medium', type: 'text', label: 'Канал' },
        { name: 'campaign', type: 'text', label: 'Кампанія' },
        { name: 'content', type: 'text', label: 'Оголошення' },
        { name: 'term', type: 'text', label: 'Ключове слово' },
      ],
    },
    { name: 'comment', type: 'textarea', label: 'Коментар' },
    {
      name: 'idempotencyKey',
      type: 'text',
      unique: true,
      index: true,
      admin: { hidden: true, readOnly: true },
      label: 'Ключ ідемпотентності',
    },
    {
      // «Скасувати замовлення» action (owner 30.11). Not a stored field — a UI
      // control that calls the cancel endpoint; manager+ may use it.
      name: 'cancel',
      type: 'ui',
      admin: {
        components: { Field: '/payload/components/CancelOrderButton#CancelOrderButton' },
      },
    },
  ],
  endpoints: [
    {
      path: '/:id/cancel',
      method: 'post',
      handler: async (req) => {
        const user = req.user
        if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
          return Response.json({ error: 'forbidden' }, { status: 403 })
        }
        const id = (req.routeParams as { id?: string } | undefined)?.id
        if (!id) return Response.json({ error: 'bad request' }, { status: 400 })
        const result = await cancelOrder(req.payload, id)
        if (result === 'notfound') return Response.json({ error: 'not found' }, { status: 404 })
        // Р82: an order KeyCRM already has is cancelled there, not on the site.
        if (result === 'synced') return Response.json({ error: 'synced' }, { status: 409 })
        return Response.json({ ok: true, result })
      },
    },
  ],
}
