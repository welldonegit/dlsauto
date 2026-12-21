import * as migration_20261123_113831_initial from './20261123_113831_initial';
import * as migration_20261126_110531_crossnumbers from './20261126_110531_crossnumbers';
import * as migration_20261126_130537_hotoffers from './20261126_130537_hotoffers';
import * as migration_20261126_132259_drop_quickview_warranty from './20261126_132259_drop_quickview_warranty';
import * as migration_20261126_134617_delivery_settings from './20261126_134617_delivery_settings';
import * as migration_20261127_115341_drop_settings_accept_prepayment from './20261127_115341_drop_settings_accept_prepayment';
import * as migration_20261130_103904_settings_header_accept from './20261130_103904_settings_header_accept';
import * as migration_20261130_124227_search_synonyms from './20261130_124227_search_synonyms';
import * as migration_20261130_124500_search_indexes from './20261130_124500_search_indexes';
import * as migration_20261130_140000_fix_normalize_number from './20261130_140000_fix_normalize_number';
import * as migration_20261130_191523_shipping_cache from './20261130_191523_shipping_cache';
import * as migration_20261130_192447_settings_payment from './20261130_192447_settings_payment';
import * as migration_20261130_194331_order_idempotency from './20261130_194331_order_idempotency';
import * as migration_20261130_202301_order_item_qty from './20261130_202301_order_item_qty';
import * as migration_20261130_203648_settings_notify_email from './20261130_203648_settings_notify_email';
import * as migration_20261201_084618_seo_templates from './20261201_084618_seo_templates';
import * as migration_20261201_094546_seo_sku_title from './20261201_094546_seo_sku_title';
import * as migration_20261201_151141_pickup_point_published from './20261201_151141_pickup_point_published';
import * as migration_20261201_151823_bulky_prepayment from './20261201_151823_bulky_prepayment';
import * as migration_20261201_154232_part_type_slug from './20261201_154232_part_type_slug';
import * as migration_20261201_154509_seo_part_type_model from './20261201_154509_seo_part_type_model';
import * as migration_20261202_082129_monopay_invoice_fields from './20261202_082129_monopay_invoice_fields';
import * as migration_20261202_113410_sku_prefix from './20261202_113410_sku_prefix';
import * as migration_20261202_163232_drop_product_slug_unique from './20261202_163232_drop_product_slug_unique';
import * as migration_20261203_082124_auto_description from './20261203_082124_auto_description';
import * as migration_20261203_122910_desc_name_fallback from './20261203_122910_desc_name_fallback';
import * as migration_20261203_161022_feeds_global from './20261203_161022_feeds_global';
import * as migration_20261203_203829_keycrm_sync_fields from './20261203_203829_keycrm_sync_fields';
import * as migration_20261206_140516_language_switcher from './20261206_140516_language_switcher';
import * as migration_20261207_134640_hero_mobile_background from './20261207_134640_hero_mobile_background';
import * as migration_20261207_180321_leads_service_types from './20261207_180321_leads_service_types';
import * as migration_20261207_180833_hot_offers_open_dialog from './20261207_180833_hot_offers_open_dialog';
import * as migration_20261207_182411_what_else_open_dialog from './20261207_182411_what_else_open_dialog';
import * as migration_20261207_191120_pickup_map_embed from './20261207_191120_pickup_map_embed';
import * as migration_20261208_190000_shipping_cache_drop_old_keys from './20261208_190000_shipping_cache_drop_old_keys';
import * as migration_20261208_204959_vacancies from './20261208_204959_vacancies';
import * as migration_20261208_210000_shipping_cache_drop_cities2 from './20261208_210000_shipping_cache_drop_cities2';
import * as migration_20261208_220000_shipping_cache_drop_wh2 from './20261208_220000_shipping_cache_drop_wh2';
import * as migration_20261210_180352_telegram_block from './20261210_180352_telegram_block';
import * as migration_20261210_202837_lead_photos from './20261210_202837_lead_photos';
import * as migration_20261210_205247_review_phone from './20261210_205247_review_phone';
import * as migration_20261210_211738_telegram_messages from './20261210_211738_telegram_messages';
import * as migration_20261213_162132_import_batches from './20261213_162132_import_batches';
import * as migration_20261213_212704_product_lifecycle from './20261213_212704_product_lifecycle';
import * as migration_20261214_081745_keycrm_issue_auto_transfer from './20261214_081745_keycrm_issue_auto_transfer';
import * as migration_20261214_092304_keycrm_path_b from './20261214_092304_keycrm_path_b';
import * as migration_20261214_203216_telegram_lead_photos from './20261214_203216_telegram_lead_photos';
import * as migration_20261215_091550_seo_c1_product_description from './20261215_091550_seo_c1_product_description';
import * as migration_20261216_154824_pickup_schedule_rows from './20261216_154824_pickup_schedule_rows';
import * as migration_20261218_115756_price_sync_telegram_kind from './20261218_115756_price_sync_telegram_kind';
import * as migration_20261218_120046_price_sync_pause from './20261218_120046_price_sync_pause';
import * as migration_20261218_120414_price_sync_pushes from './20261218_120414_price_sync_pushes';
import * as migration_20261218_163111_settings_gtm_id from './20261218_163111_settings_gtm_id';
import * as migration_20261218_175813_discount_old_price from './20261218_175813_discount_old_price';
import * as migration_20261220_152247_ru_dictionary from './20261220_152247_ru_dictionary';
import * as migration_20261220_152505_ru_product_marks from './20261220_152505_ru_product_marks';
import * as migration_20261221_073608_part_types_name_locales from './20261221_073608_part_types_name_locales';

export const migrations = [
  {
    up: migration_20261123_113831_initial.up,
    down: migration_20261123_113831_initial.down,
    name: '20261123_113831_initial',
  },
  {
    up: migration_20261126_110531_crossnumbers.up,
    down: migration_20261126_110531_crossnumbers.down,
    name: '20261126_110531_crossnumbers',
  },
  {
    up: migration_20261126_130537_hotoffers.up,
    down: migration_20261126_130537_hotoffers.down,
    name: '20261126_130537_hotoffers',
  },
  {
    up: migration_20261126_132259_drop_quickview_warranty.up,
    down: migration_20261126_132259_drop_quickview_warranty.down,
    name: '20261126_132259_drop_quickview_warranty',
  },
  {
    up: migration_20261126_134617_delivery_settings.up,
    down: migration_20261126_134617_delivery_settings.down,
    name: '20261126_134617_delivery_settings',
  },
  {
    up: migration_20261127_115341_drop_settings_accept_prepayment.up,
    down: migration_20261127_115341_drop_settings_accept_prepayment.down,
    name: '20261127_115341_drop_settings_accept_prepayment',
  },
  {
    up: migration_20261130_103904_settings_header_accept.up,
    down: migration_20261130_103904_settings_header_accept.down,
    name: '20261130_103904_settings_header_accept',
  },
  {
    up: migration_20261130_124227_search_synonyms.up,
    down: migration_20261130_124227_search_synonyms.down,
    name: '20261130_124227_search_synonyms',
  },
  {
    up: migration_20261130_124500_search_indexes.up,
    down: migration_20261130_124500_search_indexes.down,
    name: '20261130_124500_search_indexes',
  },
  {
    up: migration_20261130_140000_fix_normalize_number.up,
    down: migration_20261130_140000_fix_normalize_number.down,
    name: '20261130_140000_fix_normalize_number',
  },
  {
    up: migration_20261130_191523_shipping_cache.up,
    down: migration_20261130_191523_shipping_cache.down,
    name: '20261130_191523_shipping_cache',
  },
  {
    up: migration_20261130_192447_settings_payment.up,
    down: migration_20261130_192447_settings_payment.down,
    name: '20261130_192447_settings_payment',
  },
  {
    up: migration_20261130_194331_order_idempotency.up,
    down: migration_20261130_194331_order_idempotency.down,
    name: '20261130_194331_order_idempotency',
  },
  {
    up: migration_20261130_202301_order_item_qty.up,
    down: migration_20261130_202301_order_item_qty.down,
    name: '20261130_202301_order_item_qty',
  },
  {
    up: migration_20261130_203648_settings_notify_email.up,
    down: migration_20261130_203648_settings_notify_email.down,
    name: '20261130_203648_settings_notify_email',
  },
  {
    up: migration_20261201_084618_seo_templates.up,
    down: migration_20261201_084618_seo_templates.down,
    name: '20261201_084618_seo_templates',
  },
  {
    up: migration_20261201_094546_seo_sku_title.up,
    down: migration_20261201_094546_seo_sku_title.down,
    name: '20261201_094546_seo_sku_title',
  },
  {
    up: migration_20261201_151141_pickup_point_published.up,
    down: migration_20261201_151141_pickup_point_published.down,
    name: '20261201_151141_pickup_point_published',
  },
  {
    up: migration_20261201_151823_bulky_prepayment.up,
    down: migration_20261201_151823_bulky_prepayment.down,
    name: '20261201_151823_bulky_prepayment',
  },
  {
    up: migration_20261201_154232_part_type_slug.up,
    down: migration_20261201_154232_part_type_slug.down,
    name: '20261201_154232_part_type_slug',
  },
  {
    up: migration_20261201_154509_seo_part_type_model.up,
    down: migration_20261201_154509_seo_part_type_model.down,
    name: '20261201_154509_seo_part_type_model',
  },
  {
    up: migration_20261202_082129_monopay_invoice_fields.up,
    down: migration_20261202_082129_monopay_invoice_fields.down,
    name: '20261202_082129_monopay_invoice_fields',
  },
  {
    up: migration_20261202_113410_sku_prefix.up,
    down: migration_20261202_113410_sku_prefix.down,
    name: '20261202_113410_sku_prefix',
  },
  {
    up: migration_20261202_163232_drop_product_slug_unique.up,
    down: migration_20261202_163232_drop_product_slug_unique.down,
    name: '20261202_163232_drop_product_slug_unique',
  },
  {
    up: migration_20261203_082124_auto_description.up,
    down: migration_20261203_082124_auto_description.down,
    name: '20261203_082124_auto_description',
  },
  {
    up: migration_20261203_122910_desc_name_fallback.up,
    down: migration_20261203_122910_desc_name_fallback.down,
    name: '20261203_122910_desc_name_fallback',
  },
  {
    up: migration_20261203_161022_feeds_global.up,
    down: migration_20261203_161022_feeds_global.down,
    name: '20261203_161022_feeds_global',
  },
  {
    up: migration_20261203_203829_keycrm_sync_fields.up,
    down: migration_20261203_203829_keycrm_sync_fields.down,
    name: '20261203_203829_keycrm_sync_fields',
  },
  {
    up: migration_20261206_140516_language_switcher.up,
    down: migration_20261206_140516_language_switcher.down,
    name: '20261206_140516_language_switcher',
  },
  {
    up: migration_20261207_134640_hero_mobile_background.up,
    down: migration_20261207_134640_hero_mobile_background.down,
    name: '20261207_134640_hero_mobile_background',
  },
  {
    up: migration_20261207_180321_leads_service_types.up,
    down: migration_20261207_180321_leads_service_types.down,
    name: '20261207_180321_leads_service_types',
  },
  {
    up: migration_20261207_180833_hot_offers_open_dialog.up,
    down: migration_20261207_180833_hot_offers_open_dialog.down,
    name: '20261207_180833_hot_offers_open_dialog',
  },
  {
    up: migration_20261207_182411_what_else_open_dialog.up,
    down: migration_20261207_182411_what_else_open_dialog.down,
    name: '20261207_182411_what_else_open_dialog',
  },
  {
    up: migration_20261207_191120_pickup_map_embed.up,
    down: migration_20261207_191120_pickup_map_embed.down,
    name: '20261207_191120_pickup_map_embed',
  },
  {
    up: migration_20261208_190000_shipping_cache_drop_old_keys.up,
    down: migration_20261208_190000_shipping_cache_drop_old_keys.down,
    name: '20261208_190000_shipping_cache_drop_old_keys',
  },
  {
    up: migration_20261208_204959_vacancies.up,
    down: migration_20261208_204959_vacancies.down,
    name: '20261208_204959_vacancies',
  },
  {
    up: migration_20261208_210000_shipping_cache_drop_cities2.up,
    down: migration_20261208_210000_shipping_cache_drop_cities2.down,
    name: '20261208_210000_shipping_cache_drop_cities2',
  },
  {
    up: migration_20261208_220000_shipping_cache_drop_wh2.up,
    down: migration_20261208_220000_shipping_cache_drop_wh2.down,
    name: '20261208_220000_shipping_cache_drop_wh2',
  },
  {
    up: migration_20261210_180352_telegram_block.up,
    down: migration_20261210_180352_telegram_block.down,
    name: '20261210_180352_telegram_block',
  },
  {
    up: migration_20261210_202837_lead_photos.up,
    down: migration_20261210_202837_lead_photos.down,
    name: '20261210_202837_lead_photos',
  },
  {
    up: migration_20261210_205247_review_phone.up,
    down: migration_20261210_205247_review_phone.down,
    name: '20261210_205247_review_phone',
  },
  {
    up: migration_20261210_211738_telegram_messages.up,
    down: migration_20261210_211738_telegram_messages.down,
    name: '20261210_211738_telegram_messages',
  },
  {
    up: migration_20261213_162132_import_batches.up,
    down: migration_20261213_162132_import_batches.down,
    name: '20261213_162132_import_batches',
  },
  {
    up: migration_20261213_212704_product_lifecycle.up,
    down: migration_20261213_212704_product_lifecycle.down,
    name: '20261213_212704_product_lifecycle',
  },
  {
    up: migration_20261214_081745_keycrm_issue_auto_transfer.up,
    down: migration_20261214_081745_keycrm_issue_auto_transfer.down,
    name: '20261214_081745_keycrm_issue_auto_transfer',
  },
  {
    up: migration_20261214_092304_keycrm_path_b.up,
    down: migration_20261214_092304_keycrm_path_b.down,
    name: '20261214_092304_keycrm_path_b',
  },
  {
    up: migration_20261214_203216_telegram_lead_photos.up,
    down: migration_20261214_203216_telegram_lead_photos.down,
    name: '20261214_203216_telegram_lead_photos',
  },
  {
    up: migration_20261215_091550_seo_c1_product_description.up,
    down: migration_20261215_091550_seo_c1_product_description.down,
    name: '20261215_091550_seo_c1_product_description',
  },
  {
    up: migration_20261216_154824_pickup_schedule_rows.up,
    down: migration_20261216_154824_pickup_schedule_rows.down,
    name: '20261216_154824_pickup_schedule_rows',
  },
  {
    up: migration_20261218_115756_price_sync_telegram_kind.up,
    down: migration_20261218_115756_price_sync_telegram_kind.down,
    name: '20261218_115756_price_sync_telegram_kind',
  },
  {
    up: migration_20261218_120046_price_sync_pause.up,
    down: migration_20261218_120046_price_sync_pause.down,
    name: '20261218_120046_price_sync_pause',
  },
  {
    up: migration_20261218_120414_price_sync_pushes.up,
    down: migration_20261218_120414_price_sync_pushes.down,
    name: '20261218_120414_price_sync_pushes',
  },
  {
    up: migration_20261218_163111_settings_gtm_id.up,
    down: migration_20261218_163111_settings_gtm_id.down,
    name: '20261218_163111_settings_gtm_id',
  },
  {
    up: migration_20261218_175813_discount_old_price.up,
    down: migration_20261218_175813_discount_old_price.down,
    name: '20261218_175813_discount_old_price',
  },
  {
    up: migration_20261220_152247_ru_dictionary.up,
    down: migration_20261220_152247_ru_dictionary.down,
    name: '20261220_152247_ru_dictionary',
  },
  {
    up: migration_20261220_152505_ru_product_marks.up,
    down: migration_20261220_152505_ru_product_marks.down,
    name: '20261220_152505_ru_product_marks',
  },
  {
    up: migration_20261221_073608_part_types_name_locales.up,
    down: migration_20261221_073608_part_types_name_locales.down,
    name: '20261221_073608_part_types_name_locales'
  },
];
