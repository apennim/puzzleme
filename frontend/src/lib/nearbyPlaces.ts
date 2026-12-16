/**
 * 依使用者目前座標，抓附近的「景點」與「店家」，轉成滑卡用的 SwipeCardData。
 *
 * 資料來源：
 * 1. 中文維基百科 GeoSearch API —— 附近有條目的景點／古蹟，通常附 Wikimedia Commons 照片。
 *    https://www.mediawiki.org/wiki/API:Geosearch
 * 2. 店家：優先用 Google 地圖附近搜尋（自己的 /api/nearby-shops，需登入），
 *    店名、完整地址、類型、照片都有，約 1 秒內回應。
 * 3. 店家備援：OpenStreetMap Overpass API（Google 沒設定、沒登入或失敗時）。
 *    https://wiki.openstreetmap.org/wiki/Overpass_API
 *    資料授權 ODbL，畫面上需標示「© OpenStreetMap contributors」。
 *    實測板橋 40 家只有 15 家有地址，公開伺服器也常要 10 秒以上，所以只當備援。
 *
 * 任一來源失敗都不會讓整體失敗：拿得到多少就回傳多少，全部失敗則回傳空陣列，
 * 呼叫端會退回 cardData.json 的預設卡片。
 */

// @ts-ignore
import * as turf from '@turf/turf';
import type { SwipeCardData } from '../components/SwipeDeck';
import { supabase } from './supabaseClient';
import type { PlaceSearchResult } from './placeSearch';

/** 維基景點搜尋半徑（公尺，API 上限 10000） */
const WIKI_RADIUS = 2000;
/** 店家搜尋半徑（公尺）—— 走路可到的範圍 */
const SHOP_RADIUS = 800;

/** 公開 Overpass 伺服器常常滿載，依序嘗試，有一台成功就好 */
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

/** 全部伺服器都失敗時，隔多久再整批重試（毫秒）；陣列長度 = 重試次數 */
const OSM_RETRY_DELAYS_MS = [3000, 8000];

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

/** 單一 Overpass 伺服器最多等幾毫秒，逾時就換下一台（公開伺服器滿載時常常卡很久） */
const OVERPASS_TIMEOUT_MS = 15000;

/** 座標只取到小數第 3 位（約 100 公尺）：保護隱私，也讓快取比較容易命中 */
function roundCoord(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  return turf.distance(turf.point([aLng, aLat]), turf.point([bLng, bLat]), { units: 'meters' });
}

export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

// ───────────── 沒有照片時的替代圖：依類別產生漸層 + 圖示的 SVG ─────────────

interface Category {
  label: string;
  emoji: string;
  colors: [string, string];
}

const CATEGORIES: Record<string, Category> = {
  cafe: { label: '咖啡廳', emoji: '☕', colors: ['#8f5c69', '#c29c8f'] },
  restaurant: { label: '餐廳', emoji: '🍜', colors: ['#c0613f', '#e8a87c'] },
  fast_food: { label: '小吃', emoji: '🥟', colors: ['#d08a3c', '#f2c879'] },
  ice_cream: { label: '冰品', emoji: '🍧', colors: ['#5f9ea0', '#a8d8d8'] },
  food_court: { label: '美食廣場', emoji: '🍱', colors: ['#c0613f', '#f2c879'] },
  bakery: { label: '麵包店', emoji: '🥐', colors: ['#b5835a', '#ecd2a8'] },
  confectionery: { label: '甜點', emoji: '🍰', colors: ['#c76b8f', '#f3c1d3'] },
  fashion: { label: '服飾店', emoji: '👕', colors: ['#a0526d', '#e8b4c8'] },
  womens_fashion: { label: '女裝店', emoji: '👗', colors: ['#c76b8f', '#f3c1d3'] },
  books: { label: '書店', emoji: '📚', colors: ['#4f6d7a', '#a9c4cf'] },
  gift: { label: '選物店', emoji: '🎁', colors: ['#7a5c8f', '#c9b3dc'] },
  craft: { label: '手作', emoji: '🧵', colors: ['#7a5c8f', '#e0c3a8'] },
  tea: { label: '茶飲', emoji: '🧋', colors: ['#6b8f5c', '#c2d6a8'] },
  attraction: { label: '景點', emoji: '📸', colors: ['#3f7cac', '#9cc3e0'] },
  museum: { label: '博物館', emoji: '🏛️', colors: ['#5c6b8f', '#b3bfdc'] },
  gallery: { label: '藝廊', emoji: '🖼️', colors: ['#8f5c7a', '#dcb3c9'] },
  viewpoint: { label: '觀景點', emoji: '🌅', colors: ['#e07a5f', '#f2cc8f'] },
  park: { label: '公園', emoji: '🌳', colors: ['#4f8f5c', '#a8d6b3'] },
  historic: { label: '古蹟', emoji: '🏯', colors: ['#8f6b4f', '#d6bfa8'] },
  place: { label: '景點', emoji: '📍', colors: ['#8f5c69', '#c29c8f'] },
  transit: { label: '捷運站', emoji: '🚇', colors: ['#315a66', '#94acb6'] },
};

const placeholderCache = new Map<string, string>();

function placeholderImage(cat: Category): string {
  const cached = placeholderCache.get(cat.label);
  if (cached) return cached;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${cat.colors[0]}"/><stop offset="1" stop-color="${cat.colors[1]}"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><text x="320" y="270" font-size="150" text-anchor="middle">${cat.emoji}</text></svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  placeholderCache.set(cat.label, uri);
  return uri;
}

// ───────────── 來源 1：維基百科附近條目（景點） ─────────────

interface WikiPage {
  pageid: number;
  title: string;
  description?: string;
  coordinates?: Array<{ lat: number; lon: number }>;
  thumbnail?: { source: string };
}

/**
 * 行政區、車站、學校這類條目不太算「可以去逛的景點」，過濾掉。
 * 維基標題常帶消歧義括號，例如「中山站 (臺北市)」，所以先去掉括號再比對結尾。
 */
const WIKI_EXCLUDE_SUFFIX = /(站|村|里|區|鄉|鎮|市|路|街道|國民小學|國小|國中|中學|高中|大學|學院|醫院|大樓|公司|銀行|交易所|酒店|飯店|展|線|號誌|隧道|橋|交流道|出口)$/;
const WIKI_EXCLUDE_ANY = /(捷運|車站|機廠|變電所|地下街|停車場|事件|選區|行政|郵局|便利商店|超商|超市|連鎖)/;

function isWikiSight(title: string): boolean {
  const base = title.replace(/\s*[（(][^）)]*[）)]\s*$/, '');
  return !WIKI_EXCLUDE_SUFFIX.test(base) && !WIKI_EXCLUDE_ANY.test(title);
}

async function fetchWikipediaPlaces(lat: number, lng: number, signal: AbortSignal): Promise<SwipeCardData[]> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'geosearch',
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(WIKI_RADIUS),
    ggslimit: '30',
    prop: 'pageimages|coordinates|description',
    piprop: 'thumbnail',
    pithumbsize: '960',
    format: 'json',
    formatversion: '2',
    origin: '*', // 允許跨來源（CORS）匿名請求
    variant: 'zh-tw', // 繁簡轉換：輸出台灣正體
  });
  // 維基搜尋忙碌時會回 HTTP 200 但內容是 { error: cirrussearch-too-busy-error }，要當失敗處理並重試一次
  let data: { query?: { pages?: WikiPage[] }; error?: { code: string } } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`https://zh.wikipedia.org/w/api.php?${params}`, { signal });
      if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
      data = await res.json();
      if (data?.error) throw new Error(`Wikipedia ${data.error.code}`);
      break;
    } catch (e) {
      if (signal.aborted || attempt === 1) throw e;
      await sleep(2000, signal);
    }
  }
  const pages: WikiPage[] = data?.query?.pages ?? [];

  return pages
    .filter((p) => p.coordinates?.[0] && isWikiSight(p.title))
    .map((p) => {
      const c = p.coordinates![0];
      const cat = CATEGORIES.place;
      return {
        id: `wiki-${p.pageid}`,
        title: p.title,
        description: p.description ?? '維基百科上的附近景點',
        lat: c.lat,
        lng: c.lon,
        image: p.thumbnail?.source ?? placeholderImage(cat),
        photoCredit: p.thumbnail ? `${p.title} · 維基百科 / Wikimedia Commons` : undefined,
        tags: [cat.label],
        source: 'wikipedia' as const,
      };
    });
}

// ───────────── 來源 2：Google 地圖附近店家（優先） ─────────────

interface GoogleShop {
  id: string;
  group: 'cafe' | 'food' | 'fashion' | 'sight';
  name: string;
  address: string;
  lat: number;
  lng: number;
  primaryType: string;
  typeLabel: string;
  mapsUri: string;
  photoName: string;
  photoAuthor: string;
  photoAuthorUri: string;
}

/** Google 的主要類型 → 卡片類別（決定標籤、替代圖，以及「前 3 張保證 2 家咖啡廳＋1 家餐廳」） */
function googleCategory(shop: GoogleShop): Category {
  const t = shop.primaryType;
  if (shop.group === 'sight') {
    if (t === 'museum') return CATEGORIES.museum;
    if (t === 'art_gallery') return CATEGORIES.gallery;
    if (t.includes('park')) return CATEGORIES.park;
    if (t === 'observation_deck') return CATEGORIES.viewpoint;
    if (/historic|temple|shrine|worship|church|monument/.test(t)) return CATEGORIES.historic;
    return CATEGORIES.attraction;
  }
  if (shop.group === 'fashion') return t === 'womens_clothing_store' ? CATEGORIES.womens_fashion : CATEGORIES.fashion;
  if (t === 'cafe' || t.includes('coffee')) return CATEGORIES.cafe;
  if (t === 'tea_house' || t.includes('tea')) return CATEGORIES.tea;
  if (t === 'bakery') return CATEGORIES.bakery;
  if (t === 'ice_cream_shop') return CATEGORIES.ice_cream;
  if (t.includes('dessert') || t === 'cake_shop' || t === 'confectionery' || t === 'donut_shop') return CATEGORIES.confectionery;
  if (t === 'fast_food_restaurant' || t === 'food_court') return CATEGORIES.fast_food;
  if (t.includes('restaurant') || t.includes('bistro') || t.includes('diner') || t.includes('food') || t.includes('meal')) {
    return CATEGORIES.restaurant;
  }
  return shop.group === 'cafe' ? CATEGORIES.cafe : CATEGORIES.restaurant;
}

/**
 * 「搜尋地區」的結果直接收藏用：轉成跟滑卡一樣的卡片（id 用 google-<place id>，
 * 收藏與行程只存 ID，名稱地址顯示時再查，與滑卡的 Google 店家相同）。
 */
export function searchResultToCard(r: PlaceSearchResult): SwipeCardData {
  const t = r.primaryType ?? '';
  let cat: Category;
  if (/subway|train|transit|light_rail|bus_station/.test(t)) cat = CATEGORIES.transit;
  else if (t === 'womens_clothing_store') cat = CATEGORIES.womens_fashion;
  else if (/clothing|apparel|fashion/.test(t)) cat = CATEGORIES.fashion;
  else if (/museum|art_gallery|park|tourist|historic|landmark|temple|church/.test(t)) {
    cat = googleCategory({ group: 'sight', primaryType: t } as GoogleShop);
  } else if (/cafe|coffee|tea|bakery|dessert|ice_cream|restaurant|food|bistro|diner|meal|bar$/.test(t)) {
    cat = googleCategory({ group: 'food', primaryType: t } as GoogleShop);
  } else cat = { ...CATEGORIES.place, label: r.typeLabel || CATEGORIES.place.label };
  return {
    id: `google-${r.id}`,
    title: r.name,
    description: r.typeLabel ? `${r.typeLabel}・從搜尋加入的地點` : '從搜尋加入的地點',
    lat: r.lat,
    lng: r.lng,
    image: placeholderImage(cat),
    photoCredit: 'Google Maps',
    address: r.address || undefined,
    tags: [cat.label],
    source: 'google',
  };
}

/**
 * 回傳 null 代表「這次不用 Google」（沒設定金鑰、沒登入、或服務失敗），呼叫端改用 OpenStreetMap。
 */
async function fetchGoogleShops(lat: number, lng: number, signal: AbortSignal): Promise<SwipeCardData[] | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    // 正式環境要登入；本機開發伺服器允許未登入測試（見 api/nearby-shops.ts）
    if (!token && !import.meta.env.DEV) return null;
    const res = await fetch(`/api/nearby-shops?${new URLSearchParams({ lat: String(lat), lng: String(lng) })}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
    });
    if (!res.ok) return null;
    const { places } = (await res.json()) as { places?: GoogleShop[] };
    if (!places || places.length === 0) return null;
    return places.map((shop) => {
      const cat = googleCategory(shop);
      return {
        id: shop.group === 'sight' ? `google-sight-${shop.id}` : `google-${shop.id}`,
        title: shop.name,
        description: shop.typeLabel
          ? `${shop.typeLabel}・Google 地圖上的附近${shop.group === 'sight' ? '景點' : '店家'}`
          : `附近的${cat.label}`,
        lat: shop.lat,
        lng: shop.lng,
        image: placeholderImage(cat),
        photoCredit: 'Google Maps',
        address: shop.address || undefined,
        tags: [cat.label],
        source: 'google' as const,
        googlePhotoName: shop.photoName || undefined,
        googlePhotoAuthor: shop.photoAuthor || undefined,
        googlePhotoAuthorUri: shop.photoAuthorUri || undefined,
        mapsUri: shop.mapsUri || undefined,
      };
    });
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn('Google 附近店家暫時無法使用，改用 OpenStreetMap', e);
    return null;
  }
}

/** 店家：先問 Google，拿不到才用 OpenStreetMap */
async function fetchShops(
  lat: number,
  lng: number,
  signal: AbortSignal,
): Promise<{ cards: SwipeCardData[]; sights: SwipeCardData[]; fashion: SwipeCardData[]; source: 'google' | 'osm' }> {
  const google = await fetchGoogleShops(lat, lng, signal);
  if (google) {
    // Google 也會回傳附近景點，跟維基的景點放在一起
    const isSight = (c: SwipeCardData) => c.id.startsWith('google-sight-');
    // 服飾店另外一組，牌堆裡固定穿插，才不會被距離更近的大量餐廳擠出前 40 張
    const fashionLabels = [CATEGORIES.fashion.label, CATEGORIES.womens_fashion.label];
    const isFashion = (c: SwipeCardData) => !isSight(c) && Boolean(c.tags?.some((t) => fashionLabels.includes(t)));
    return {
      cards: google.filter((c) => !isSight(c) && !isFashion(c)),
      sights: google.filter(isSight),
      fashion: google.filter(isFashion),
      source: 'google',
    };
  }
  return { cards: await fetchOsmPlaces(lat, lng, signal), sights: [], fashion: [], source: 'osm' };
}

// ───────────── 來源 3：OpenStreetMap 附近店家（備援） ─────────────

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function osmCategory(tags: Record<string, string>): Category {
  if (tags.cuisine && /bubble_tea|tea/.test(tags.cuisine)) return CATEGORIES.tea;
  const key = tags.amenity ?? tags.shop ?? tags.tourism ?? tags.leisure ?? (tags.historic ? 'historic' : '');
  return CATEGORIES[key] ?? CATEGORIES.place;
}

function osmAddress(tags: Record<string, string>): string | undefined {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [tags['addr:city'], tags['addr:district'], tags['addr:street'], tags['addr:housenumber'] && `${tags['addr:housenumber']} 號`];
  const s = parts.filter(Boolean).join('');
  return s || undefined;
}

async function fetchOsmPlaces(lat: number, lng: number, signal: AbortSignal): Promise<SwipeCardData[]> {
  const around = `around:${SHOP_RADIUS},${lat},${lng}`;
  const query = `[out:json][timeout:20];
(
  nwr(${around})["amenity"~"^(cafe|restaurant|fast_food|ice_cream|food_court)$"]["name"];
  nwr(${around})["shop"~"^(bakery|confectionery|books|gift|craft|tea)$"]["name"];
  nwr(${around})["tourism"~"^(attraction|museum|gallery|viewpoint)$"]["name"];
  nwr(${around})["leisure"="park"]["name"];
  nwr(${around})["historic"]["name"];
);
out center tags 80;`;

  // 同時向所有伺服器發請求，誰先回傳有效 JSON 就用誰（Promise.any），其他的立刻取消。
  // 公開伺服器滿載時常回 502／504，或回 HTTP 200 的 XML 錯誤頁（res.json() 會失敗），都算這台失敗。
  const tryAllEndpoints = async (): Promise<OsmElement[]> => {
    const race = new AbortController();
    const onAbort = () => race.abort();
    signal.addEventListener('abort', onAbort);
    const timer = window.setTimeout(() => race.abort(), OVERPASS_TIMEOUT_MS);
    try {
      return await Promise.any(
        OVERPASS_ENDPOINTS.map(async (endpoint) => {
          const res = await fetch(endpoint, {
            method: 'POST',
            body: new URLSearchParams({ data: query }),
            signal: race.signal,
          });
          if (!res.ok) throw new Error(`Overpass ${res.status}`);
          const data = await res.json();
          if (!Array.isArray(data?.elements)) throw new Error('Overpass bad response');
          return data.elements as OsmElement[];
        }),
      );
    } finally {
      window.clearTimeout(timer);
      race.abort(); // 取消其他還在跑的請求
      signal.removeEventListener('abort', onAbort);
    }
  };

  let elements: OsmElement[] | null = null;
  for (let attempt = 0; attempt <= OSM_RETRY_DELAYS_MS.length; attempt++) {
    try {
      elements = await tryAllEndpoints();
      break;
    } catch (e) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (attempt === OSM_RETRY_DELAYS_MS.length) throw e;
      await sleep(OSM_RETRY_DELAYS_MS[attempt], signal);
    }
  }

  return (elements ?? [])
    .map((el): SwipeCardData | null => {
      const tags = el.tags ?? {};
      const name = tags['name:zh-Hant'] ?? tags['name:zh_Hant'] ?? tags['name:zh'] ?? tags.name;
      const pLat = el.lat ?? el.center?.lat;
      const pLng = el.lon ?? el.center?.lon;
      if (!name || pLat == null || pLng == null) return null;
      const cat = osmCategory(tags);
      // OSM 的 image 標籤偶爾會有 Wikimedia 照片，有就用
      const photo = tags.image?.startsWith('https://upload.wikimedia.org/') ? tags.image : undefined;
      return {
        id: `osm-${el.type}-${el.id}`,
        title: name,
        description: tags.description ?? `附近的${cat.label}`,
        lat: pLat,
        lng: pLng,
        image: photo ?? placeholderImage(cat),
        photoCredit: '© OpenStreetMap contributors',
        address: osmAddress(tags),
        tags: [cat.label],
        source: 'osm',
      };
    })
    .filter((c): c is SwipeCardData => c !== null);
}

// ───────────── 合併、去重、依距離排序 ─────────────

const CACHE_PREFIX = 'puzzleme:nearby:v2:';
const CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Google 地圖的店家資料依條款不能長期存放，只放在記憶體（關掉分頁就消失）；
 * 只有維基＋OpenStreetMap 的結果才存 sessionStorage。
 */
const memoryCache = new Map<string, { at: number; cards: SwipeCardData[] }>();

function readCache(key: string): SwipeCardData[] | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.at < CACHE_TTL_MS) return mem.cards;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const { at, cards } = JSON.parse(raw) as { at: number; cards: SwipeCardData[] };
    return Date.now() - at < CACHE_TTL_MS ? cards : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, cards: SwipeCardData[]) {
  memoryCache.set(key, { at: Date.now(), cards });
  if (cards.some((c) => c.source === 'google')) return;
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), cards }));
  } catch {
    // 隱私模式或空間不足：不快取也沒關係
  }
}

export interface NearbyResult {
  cards: SwipeCardData[];
  /** 有哪些來源成功，用來在畫面上標示資料出處 */
  sources: Array<'wikipedia' | 'osm' | 'google'>;
}

/**
 * 取得附近推薦卡片：景點（維基）與店家（OSM）交錯排列，各自由近到遠，
 * 讓滑卡時不會連續一大串都是餐廳。每張卡會帶 distance（公尺）。
 */
export async function fetchNearbyPlaces(
  rawLat: number,
  rawLng: number,
  signal: AbortSignal,
  /** 維基結果通常比 Overpass 快很多：先回傳一次部分結果，讓使用者不用乾等 */
  onPartial?: (partial: NearbyResult) => void,
): Promise<NearbyResult> {
  const lat = roundCoord(rawLat);
  const lng = roundCoord(rawLng);
  const cacheKey = `${lat},${lng}`;
  const cached = readCache(cacheKey);
  if (cached) {
    const sources = Array.from(new Set(cached.map((c) => c.source).filter(Boolean))) as NearbyResult['sources'];
    return { cards: cached, sources };
  }

  const withDistance = (cards: SwipeCardData[]) =>
    cards
      .map((c) => ({ ...c, distance: distanceMeters(lat, lng, c.lat, c.lng) }))
      .sort((a, b) => a.distance - b.distance);

  const wikiPromise = fetchWikipediaPlaces(lat, lng, signal);
  const shopsPromise = fetchShops(lat, lng, signal);
  let shopsDone = false;
  shopsPromise.then(
    () => (shopsDone = true),
    () => (shopsDone = true),
  );
  wikiPromise
    .then((cards) => {
      if (!shopsDone && !signal.aborted && cards.length > 0) {
        onPartial?.({ cards: withDistance(cards), sources: ['wikipedia'] });
      }
    })
    .catch(() => {});

  const [wiki, shopsResult] = await Promise.allSettled([wikiPromise, shopsPromise]);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

  const wikiCards = wiki.status === 'fulfilled' ? withDistance(wiki.value) : [];
  const osmCards = shopsResult.status === 'fulfilled' ? withDistance(shopsResult.value.cards) : [];
  // 景點：維基＋Google 合在一起依距離排序，同名的只留較近的那一筆
  const googleSights = shopsResult.status === 'fulfilled' ? shopsResult.value.sights : [];
  const fashionCards = shopsResult.status === 'fulfilled' ? withDistance(shopsResult.value.fashion) : [];
  const allSights = withDistance([...wikiCards, ...googleSights]);

  // 同名去重（維基與 OSM 常常同時有同一個景點，保留有照片的維基版本）
  const seen = new Set<string>();
  const dedupe = (c: SwipeCardData) => {
    const key = c.title.replace(/\s/g, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  // 店家先去重：同名時保留店家版本（有類別、地址），維基的同名景點就不重複出現
  const shops = osmCards.filter(dedupe);
  const sights = allSights.filter(dedupe);
  const fashion = fashionCards.filter(dedupe);

  // 交錯：店家、店家、景點、服飾店、店家、店家、景點、服飾店……（以吃喝為主，穿插景點與服飾店）
  const cards: SwipeCardData[] = [];
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < sights.length || j < shops.length || k < fashion.length) {
    if (j < shops.length) cards.push(shops[j++]);
    if (j < shops.length) cards.push(shops[j++]);
    if (i < sights.length) cards.push(sights[i++]);
    if (k < fashion.length) cards.push(fashion[k++]);
  }

  const sources: NearbyResult['sources'] = [];
  if (wiki.status === 'fulfilled') sources.push('wikipedia');
  if (shopsResult.status === 'fulfilled') sources.push(shopsResult.value.source);

  const limited = cards.slice(0, 40);
  // 兩個來源都成功才快取，避免把「Overpass 剛好滿載」的殘缺結果存 30 分鐘
  if (sources.length === 2 && limited.length > 0) writeCache(cacheKey, limited);
  return { cards: limited, sources };
}
