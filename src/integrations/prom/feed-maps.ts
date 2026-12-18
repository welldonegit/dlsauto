import { GROUP_MODEL } from './model'

/**
 * Prom tables of the YML link (STAGE_FEEDS_2 §2). Kept in code: group numbers
 * and marketplace rubric ids are not secrets, and the data model stays as is.
 */

// ------------------------------------------------------------------ groups

/**
 * The client's groups on the Prom company site — «Номер_групи» → «Назва_групи»
 * from the «Export Groups Sheet» tab of the 18.12 export
 * (`docs/products/private/export-products-18-12-26_22-55-05.xlsx`, 32 groups),
 * names as Prom has them (ru). «Ідентифікатор_групи» is empty for every group
 * there; the owner sets it to «Номер_групи» by an XLSX import
 * (`pnpm prom:group-ids`), so the feed refers to groups by that number
 * (FEEDS_MAPPING §1.4, STAGE_PROM_FEED_GROUPS).
 */
export const PROM_GROUPS: Record<string, string> = {
  '145787767': 'Ford ranger / Mazda BT-50 06-12p',
  '145801395': 'Nissan navara pathfinder r51',
  '145820599': 'Ford Ranger / Mazda B2500 1998–2006',
  '145820601': 'Toyota Hilux 2005–2015 3.0D',
  '145820605': 'Mitsubishi L200 2005–2015 2.5 D1-D',
  '146204421': 'Диски и резина',
  '146378841': 'Volkswagen Crafter',
  '151812416': 'Nissan X-Trail T30-T31 2000-2014',
  '151812419': 'Kia Sorento 2002-2014',
  '153430925': 'Peugeot Landtrek/Fiat Titano 2020-2026',
  '153452127': 'Isuzu D-MAX',
  '153452129': 'Mitsubishi Pajero Wagon',
  '153452227': 'Mitsubishi Pajero Sport 1 1996-2008р',
  '153452228': 'Jeep Patriot|Compass 2011-2017',
  '153773157': 'Mitsubishi l200 1996-2005р',
  '153795154': 'Volkswagen T5 2003-2009',
  '154293164': 'Ssangyong Actyon 2005 – 2011р',
  '154888985': 'Volvo XC90 (2002-2015)',
  '155330673': 'Toyota RAV4 2 2.0 D 4WD 2000 - 2005',
  '155332923': 'Hyundai Terracan 2.9 Внедорожник 5 дв.: I',
  '155478730': 'Mercedes ML W163',
  '155764624': 'Volkswagen Touareg 3.0 tdi 2002 по 2010',
  '156560948': 'Huyndai Santa-Fe 1 2.0D CRDI 2004-2010',
  '156792223': 'Jeep Grand Cherokee 2004-2007 3.1d',
  '157340264': 'Toyota Land Cruiser Prado 90 (1996–2002)',
  '157340722': 'SsangYong Rexton (2001-2006)',
  '157497158': 'BMW X5 E53 3.0D M57',
  '157658579': 'Great Wall Safe 2001-2009',
  '158862808': 'АКПП/МКПП',
  '158863785': 'Двигуни',
  '158866741': 'Мосты,Редукторы',
  '158980890': 'ТНВД и Форсунки',
}

const GROUP_ID_BY_NAME = new Map(Object.entries(PROM_GROUPS).map(([id, name]) => [name, id]))

/**
 * Model slug → group number: the import's «group → model(s)» table (Р60,
 * `GROUP_MODEL`) read backwards. Twins and two-generation groups give every
 * listed model the same group (Ranger 2006 and BT-50 2006 → Ranger/BT-50).
 */
export const MODEL_PROM_GROUP: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(GROUP_MODEL).flatMap(([group, slugs]) => {
      const id = GROUP_ID_BY_NAME.get(group)
      return id ? slugs.map((slug) => [slug, id] as const) : []
    }),
  ),
)

/**
 * Part-type slug → one of the client's 5 groups by part type (owner 18.12,
 * STAGE_PROM_FEED_GROUPS): whole units and wheels, by the meaning of the group
 * name. A type here wins over the model group. Disputed types (ГБЦ, роздатка,
 * other fuel parts) are not here — they go by model until the owner decides.
 */
export const TYPE_PROM_GROUP: Readonly<Record<string, string>> = {
  'dvyhun-u-zbori': '158863785', // Двигуни
  akpp: '158862808', // АКПП/МКПП
  mkpp: '158862808',
  'mist-u-zbori': '158866741', // Мосты,Редукторы
  'reduktor-dyferentsial': '158866741',
  pnvt: '158980890', // ТНВД и Форсунки
  forsunka: '158980890',
  dysky: '146204421', // Диски и резина
  shyny: '146204421',
}

/**
 * Group of a new part: by part type (5 type groups), else by model, else null.
 * There is no group-less fallback: «Корневая группа» (145678649) is not on the
 * groups tab, so it has no «Ідентифікатор_групи», and the Prom help does not say
 * how to put a YML offer in the root — a part without a group stays out of the
 * file (`inPromFeed`), never in a new group.
 */
export function promGroupFor(
  partTypeSlug: string | null | undefined,
  modelSlug: string | null | undefined,
): { id: string; name: string } | null {
  const id =
    (partTypeSlug ? TYPE_PROM_GROUP[partTypeSlug] : undefined) ??
    (modelSlug ? MODEL_PROM_GROUP[modelSlug] : undefined)
  return id ? { id, name: PROM_GROUPS[id] } : null
}

// ------------------------------------------------------------- rubrics

/**
 * Part-type slug → Prom marketplace rubric for NEW products (Р78): column
 * «Пропозиція» of FEEDS_MAPPING §1.5 («=» there means the majority rubric).
 * «Міст у зборі» is not here — it goes by position, see {@link promPortalCategory}.
 */
export const PORTAL_CATEGORY_BY_TYPE: Readonly<Record<string, string>> = {
  // Двигуни
  'egr-klapan-radiator': '12021513',
  'bachok-rozshyriuvalnyi': '120245',
  'blok-tsylindriv-hbts': '12020410',
  'ventyliator-dyfuzor-viskomufta': '341540',
  'dvyhun-u-zbori': '341527',
  'droselna-zaslinka': '12020428',
  'katalizator-sazhovyi-filtr': '12021501',
  'kolektor-vypusknyi': '12021502',
  'kolektor-vpusknyi': '12021511',
  'kolinval-rozpodilchi-valy': '12020423',
  'korpus-maslianoho-filtra-teploobminnyk': '12021001',
  'kryshka-dvyhuna-klapanna': '12020425',
  'maslianyi-nasos': '12020421',
  makhovyk: '12020426',
  'povitrozabirnyk-patrubok': '120243',
  'podushka-dvyhuna': '12020416',
  'pompa-termostat': '12020420',
  'porshen-shatun': '12020401',
  'piddon-maslopryimach': '12020424',
  'radiator-maslianyi': '120218',
  'radiator-okholodzhennia': '120218',
  'radiator-interkulera': '120218',
  'shkiv-natiahuvach': '12020427',
  'shchup-maslianyi': '550205',
  // Кузовні деталі
  bamper: '121214',
  'bachok-omyvacha': '120221',
  'bort-kryshka-bahazhnyka': '341533',
  dveri: '341532',
  dzerkalo: '550202',
  'zamok-dveri': '341550',
  kapot: '341530',
  krylo: '341531',
  kronshtein: '341631',
  liuk: '121239',
  'likhtar-zadnii-stop': '12020602',
  petli: '341551',
  'povtoriuvach-povorotnyk': '12020605',
  'protytumanna-fara': '12020603',
  'pidsyliuvach-bampera': '120234',
  'rama-kabina-kuzov': '341624',
  'reshitka-radiatora': '121227',
  'ruchka-dveri': '341549',
  sklo: '120212',
  'skloochysnyk-trapetsiia-motorchyk': '120242',
  sklopidiomnyk: '341552',
  fara: '12020601',
  // Підвіска та ходова
  'amortyzator-stiika': '120220',
  'balka-pidramnyk': '341584',
  'bachok-hpk': '12023704',
  'bachok-halmivnoi-ridyny': '341633',
  'blok-abs': '341618',
  'vazhil-inshyi': '341600',
  'vazhil-verkhnii': '341600',
  'vazhil-nyzhnii': '341600',
  'vakuumnyi-pidsyliuvach-halm': '341581',
  'halmivnyi-dysk-baraban': '120228',
  'halmivnyi-tsylindr': '120231',
  kermo: '121216',
  'resora-pruzhyna': '341599',
  'rulova-kolonka-kardan': '12023703',
  'rulova-reika-reduktor': '12023703',
  'rulova-tiaha': '12023701',
  stabilizator: '341536',
  suport: '120239',
  torsion: '120232',
  'tsapfa-stupytsia': '341583',
  // Навісні агрегати
  'vakuumnyi-nasos': '12020418',
  henerator: '12020302',
  'kompresor-kondytsionera': '12021603',
  'nasos-hpk': '12023704',
  starter: '12020301',
  turbina: '341524',
  // КПП та роздатки
  akpp: '12023816',
  mkpp: '12023816',
  zcheplennia: '120213',
  kardan: '12023804',
  'kulisa-selektor': '341564',
  pivvis: '12023803',
  'reduktor-dyferentsial': '12023818',
  rozdatka: '12023809',
  // Паливна апаратура
  pnvt: '341505',
  'palyvna-reika-rozpodilnyk': '341598',
  'palyvnyi-bak': '341578',
  'palyvnyi-nasos-pidkachka': '12020419',
  forsunka: '12020414',
  'filtr-korpus-filtra-palyvnyi-povitrianyi': '341632',
  // Навісне обладнання
  'obvis-zakhyst-aksesuary': '120225',
  // Шини та диски
  dysky: '801220',
  shyny: '801227',
  // Інше
  'blok-zapobizhnykiv': '12020307',
  'blok-keruvannia': '12020306',
  datchyk: '12020304',
  'dverni-karty-obbyvka-dverei': '341553',
  'kondytsioner-trubky-osushuvach': '12021606',
  'mahnitola-dysplei': '340415',
  'panel-pryladiv': '120211',
  pedal: '12023707',
  'peremykach-knopky': '12020311',
  plafon: '12020606',
  'podushka-bezpeky': '341547',
  'pichka-korpus-motorchyk-radiator': '12021605',
  'radiator-kondytsionera': '12021602',
  'syhnal-antena': '340409',
  sydinnia: '120233',
  'torpedo-obshyvka-nakladky': '341597',
  'shleif-kerma-provodka': '12020310',
}

export const AXLE_TYPE_SLUG = 'mist-u-zbori'
/** «Міст у зборі» (Р78): front → «Передній міст», rear → «Задній міст». */
export const AXLE_FRONT_CATEGORY = '341570'
export const AXLE_REAR_CATEGORY = '341572'

/**
 * Rubric of a new part, or null for a type not in the table (then the tag is
 * not sent). «Міст у зборі» without a front/rear position takes the rear-axle
 * rubric — where most of the client's axles already stand (15/23, §1.5).
 */
export function promPortalCategory(
  partTypeSlug: string | null | undefined,
  position: string | null | undefined,
): string | null {
  if (!partTypeSlug) return null
  if (partTypeSlug === AXLE_TYPE_SLUG) {
    return position?.startsWith('front') ? AXLE_FRONT_CATEGORY : AXLE_REAR_CATEGORY
  }
  return PORTAL_CATEGORY_BY_TYPE[partTypeSlug] ?? null
}
