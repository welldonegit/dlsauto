import path from 'path'

import type { CollectionConfig } from 'payload'

import { isAdmin, isAdminOrManager } from '../access'
import { GROUP } from '../groups'

/**
 * Lead photos (DEV_CONTEXT §4, STAGE_FORMS_24B): photos attached to «Запитати
 * про деталь». Not public — every operation is staff-only, so the files are
 * served by Payload's own access check at `/api/lead-photos/file/<name>`, never
 * through `/api/media`. The public form uploads through `POST /api/lead-photo`
 * (src/app/api/lead-photo), which re-encodes the image (sharp: ≤2048 px, JPEG,
 * no EXIF) and writes here with the Local API. `submitLead` links the photo to
 * its lead; unattached photos are deleted by the worker after an hour.
 *
 * Files live in `private/lead-photos` inside the media directory (same server
 * volume and backups as media), but outside the `media` collection's records —
 * `/api/media/file/…` serves only files that have a `media` record.
 */
const staticDir = path.join(
  process.env.MEDIA_DIR || path.resolve(process.cwd(), 'data/media'),
  'private/lead-photos',
)

export const LeadPhotos: CollectionConfig = {
  slug: 'lead-photos',
  labels: { singular: 'Фото заявки', plural: 'Фото заявок' },
  access: {
    read: isAdminOrManager,
    create: isAdminOrManager,
    update: isAdminOrManager,
    delete: isAdmin,
  },
  admin: { group: GROUP.service, hidden: true },
  upload: {
    staticDir,
    mimeTypes: ['image/jpeg'],
  },
  fields: [
    {
      // Random id of the form session that uploaded the photo (STAGE_FORMS_24B):
      // only a lead sent with the same token may claim it.
      name: 'formToken',
      type: 'text',
      index: true,
      admin: { hidden: true },
    },
    {
      name: 'lead',
      type: 'relationship',
      relationTo: 'leads',
      index: true,
      label: 'Заявка',
      admin: { readOnly: true },
    },
  ],
}
