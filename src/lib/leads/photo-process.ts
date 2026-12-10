import sharp from 'sharp'

import { LEAD_PHOTO_MAX_SIDE } from './photos'

/**
 * Re-encode a lead photo on the server (STAGE_FORMS_24B): honour the EXIF
 * orientation, shrink to {@link LEAD_PHOTO_MAX_SIDE} on the longest side, flatten
 * transparency on white and write a plain JPEG. sharp writes no metadata unless
 * asked (`withMetadata`/`keepMetadata`), so EXIF — camera, time, GPS — is gone.
 * Throws when the bytes are not a decodable image.
 */
export async function reencodeLeadPhoto(input: Buffer): Promise<Buffer> {
  return sharp(input, { failOn: 'error', limitInputPixels: 100_000_000 })
    .rotate()
    .resize({
      width: LEAD_PHOTO_MAX_SIDE,
      height: LEAD_PHOTO_MAX_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
}
