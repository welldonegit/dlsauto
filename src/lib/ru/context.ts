/**
 * `context` flag of a system ru write (STAGE_RU_1): `apply:ru-products` and the
 * worker job «ru-auto». With it the product hooks keep the «авто / вручну» marks
 * as the writer sets them, never mark «вручну», and skip the Prom price queue.
 */
export const RU_SYSTEM_WRITE = 'ruSystemWrite'
