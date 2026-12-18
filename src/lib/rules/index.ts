/**
 * Business rules (DEV_CONTEXT §5) — pure, unit-tested functions used by the data
 * layer, collection hooks, seed and the frontend. Timezone-sensitive rules are
 * evaluated in Europe/Kyiv over an injected `now`.
 */
export { slugify, transliterate } from './slug'
export { normalizeOem, normalizeOemList } from './oem'
export {
  SKU_PREFIX_TD,
  SKU_PREFIX_UNI,
  TIRES_WHEELS_CATEGORY,
  SKU_PREFIX_RE,
  SKU_RE,
  isValidSkuPrefix,
  isValidSku,
  formatSku,
  parseSku,
  skuPrefixFor,
  maxSkuSeq,
  nextSkuSeq,
  mergePreviousSkus,
  SKIP_PREVIOUS_SKU,
} from './sku'
export {
  REVIEW_REASONS,
  REVIEW_REASON_OPTIONS,
  reviewReasonLabel,
  hidesUntilReview,
  type ReviewReason,
} from './review'
export { pluralUk, partsWord, partsLabel } from './plural'
export {
  catalogCarFilter,
  facetCountBySlug,
  railCategoryCount,
  railCategoryHref,
  railIsScoped,
  type RailCategory,
} from './railCounts'
export { conditionOptions } from './conditionFacet'
export { modelDisplayName, modelYears, modelLabel } from './modelName'
export {
  isNew,
  NEW_WINDOW_DAYS,
  compareNewArrivals,
  newArrivalTier,
  receivedAtOnCreate,
  SKIP_RECEIVED_AT,
  type NewArrivalRow,
  type NewnessInput,
} from './isNew'
export {
  POSITIONS,
  POSITION_OPTIONS,
  POSITION_RULES,
  positionLabel,
  positionMatch,
  decompose,
  oppositePosition,
  type Position,
  type PositionRule,
} from './position'
export {
  availability,
  isAvailable,
  AVAILABILITY_LABEL,
  IN_STOCK_WHERE,
  VISIBLE_WHERE,
  PUBLIC_LIFECYCLES,
  PUBLIC_LIFECYCLE_SQL,
  isPublicLifecycle,
  type Availability,
  type AvailabilityInput,
  type Lifecycle,
} from './availability'
export {
  alternatives,
  boughtTogether,
  fromSameCar,
  sameCarMode,
  sameCarTitle,
  type RecoProduct,
  type RelatedType,
  type SameCarMode,
  type SideCond,
} from './recommend'
export { dispatchDay, dispatchLabel, DISPATCH_LABEL_UK, type Dispatch } from './shipping'
export { isBulky, paymentMethods, type BulkyOverride, type PaymentConfig } from './bulky'
export {
  autoFillOrder,
  vehicleTabItems,
  type VehicleTabModel,
  type VehicleTabPinned,
  type VehicleTabResult,
} from './vehicleTabs'
export { pickupStatus, DEFAULT_SCHEDULE, type Schedule, type OpenStatus } from '@/lib/hours'
export {
  BLOCKING_ISSUES,
  ISSUES_CLEARED_BY_STOCK,
  KEYCRM_ISSUE_LABEL,
  KEYCRM_ISSUE_OPTIONS,
  KEYCRM_ISSUES,
  type KeycrmIssue,
} from './keycrm-issue'
