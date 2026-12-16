/**
 * 行程景點之間的步行路線與時間（拼途是「散步旅行」，所以一律用步行計算）。
 *
 * 來源：FOSSGIS 維護的 OSRM 公益路線服務（OpenStreetMap 官網「路線規劃」用的同一台），步行設定檔 foot。
 * - 免金鑰；一次請求帶入所有景點，回傳整條路線＋每一段（leg）的距離與秒數
 * - 使用規範：每秒最多 1 次請求、不保證可用 → 這裡排隊送出、結果快取在 sessionStorage
 *   https://routing.openstreetmap.de/about.html
 * - 注意：router.project-osrm.org 的示範伺服器只有汽車路線，傳 foot 也會用汽車速度算，不能用
 *
 * 服務連不上時退回「直線距離估算」：直線距離 × 1.3（街道繞路係數）÷ 時速 4.5 公里。
 * 1.3 是常見的經驗值（[ASSUMED]），時速 4.5 公里與上述服務實測的步行速度一致。
 */

/** 散步行程的單段步行上限：超過就提示路程太遠 */
export const MAX_WALK_MINUTES = 30;

const ROUTER_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const WALK_KMH = 4.5;
const DETOUR_FACTOR = 1.3;
const CACHE_PREFIX = 'puzzleme:walk:v1:';
/** 規範是每秒 1 次，多留一點緩衝 */
const MIN_REQUEST_GAP_MS = 1100;

export interface RoutePoint {
  lat: number;
  lng: number;
  /** Google 地點：座標不送給第三方路線服務（Google 條款），一律用直線距離估算 */
  google?: boolean;
}

export interface WalkLeg {
  /** 這一段的起點、終點在 points 陣列裡的位置 */
  from: number;
  to: number;
  meters: number;
  seconds: number;
  /** 這一段的路線（[緯度, 經度]）；估算模式是兩點直線 */
  path: [number, number][];
}

export interface WalkRoute {
  legs: WalkLeg[];
  /** true = 用直線距離估算（路線服務連不上，或行程裡有 Google 地點） */
  estimated: boolean;
  /** 估算的原因：offline = 路線服務連不上；google = 行程含 Google 地點 */
  reason?: 'offline' | 'google';
}

export function distanceMeters(a: RoutePoint, b: RoutePoint): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 直線距離估算的步行秒數（新增景點前的預覽、或路線服務失敗時使用） */
export function estimateWalkSeconds(a: RoutePoint, b: RoutePoint): number {
  const meters = distanceMeters(a, b) * DETOUR_FACTOR;
  return (meters / 1000 / WALK_KMH) * 3600;
}

export function walkMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

export function isTooFar(seconds: number): boolean {
  return seconds > MAX_WALK_MINUTES * 60;
}

/** 「步行約 12 分鐘」「步行約 1 小時 5 分」 */
export function formatWalkTime(seconds: number): string {
  const min = walkMinutes(seconds);
  if (min < 60) return `步行約 ${min} 分鐘`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `步行約 ${h} 小時` : `步行約 ${h} 小時 ${m} 分`;
}

function estimatedRoute(points: RoutePoint[]): WalkRoute {
  const legs: WalkLeg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    legs.push({
      from: i,
      to: i + 1,
      meters: distanceMeters(a, b) * DETOUR_FACTOR,
      seconds: estimateWalkSeconds(a, b),
      path: [
        [a.lat, a.lng],
        [b.lat, b.lng],
      ],
    });
  }
  return { legs, estimated: true };
}

// ───────────── 排隊：同一個分頁內，兩次請求至少間隔 1.1 秒 ─────────────

let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;

function throttled<T>(task: () => Promise<T>): Promise<T> {
  const run = async () => {
    const wait = lastRequestAt + MIN_REQUEST_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    return task();
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

// ───────────── 快取 ─────────────

const memoryCache = new Map<string, WalkRoute>();

function cacheKey(points: RoutePoint[]): string {
  // 小數 5 位 ≈ 1 公尺，景點座標固定，同一組景點就會命中
  return CACHE_PREFIX + points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
}

function readCache(key: string): WalkRoute | null {
  const hit = memoryCache.get(key);
  if (hit) return hit;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const route = JSON.parse(raw) as WalkRoute;
    memoryCache.set(key, route);
    return route;
  } catch {
    return null;
  }
}

function writeCache(key: string, route: WalkRoute) {
  memoryCache.set(key, route);
  try {
    sessionStorage.setItem(key, JSON.stringify(route));
  } catch {
    // 空間不足：只留記憶體快取
  }
}

// ───────────── 路線服務 ─────────────

interface OsrmResponse {
  code: string;
  routes?: Array<{
    geometry: { coordinates: [number, number][] };
    legs: Array<{ distance: number; duration: number }>;
  }>;
  waypoints?: Array<{ location: [number, number] }>;
}

/**
 * 整條路線只有一條 geometry，用「每個景點貼到路上的位置」把它切成一段一段，
 * 地圖才能把超過 30 分鐘的那一段畫成不同顏色。
 */
function splitGeometry(coords: [number, number][], waypoints: [number, number][]): [number, number][][] {
  const indexes: number[] = [0];
  let start = 0;
  for (let w = 1; w < waypoints.length - 1; w++) {
    const [wl, wa] = waypoints[w];
    let best = start;
    let bestD = Infinity;
    for (let i = start; i < coords.length; i++) {
      const d = (coords[i][0] - wl) ** 2 + (coords[i][1] - wa) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    indexes.push(best);
    start = best;
  }
  indexes.push(coords.length - 1);
  const parts: [number, number][][] = [];
  for (let k = 0; k < indexes.length - 1; k++) {
    // OSRM 是 [經度, 緯度]，Leaflet 要 [緯度, 經度]
    parts.push(coords.slice(indexes[k], indexes[k + 1] + 1).map(([lng, lat]) => [lat, lng]));
  }
  return parts;
}

async function fetchRoute(points: RoutePoint[], signal?: AbortSignal): Promise<WalkRoute> {
  const coords = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const res = await fetch(`${ROUTER_URL}/${coords}?overview=full&geometries=geojson`, { signal });
  if (!res.ok) throw new Error(`路線服務回應 ${res.status}`);
  const data = (await res.json()) as OsrmResponse;
  const route = data.routes?.[0];
  if (data.code !== 'Ok' || !route || route.legs.length !== points.length - 1) {
    throw new Error(`路線服務沒有找到路線（${data.code}）`);
  }
  const paths = splitGeometry(
    route.geometry.coordinates,
    (data.waypoints ?? []).map((w) => w.location),
  );
  return {
    estimated: false,
    legs: route.legs.map((leg, i) => ({
      from: i,
      to: i + 1,
      meters: leg.distance,
      seconds: leg.duration,
      path: paths[i]?.length >= 2 ? paths[i] : [
        [points[i].lat, points[i].lng],
        [points[i + 1].lat, points[i + 1].lng],
      ],
    })),
  };
}

/** 依序算出每兩個相鄰景點之間的步行路線；服務失敗時回傳直線估算（estimated: true） */
export async function getWalkingRoute(points: RoutePoint[], signal?: AbortSignal): Promise<WalkRoute> {
  if (points.length < 2) return { legs: [], estimated: false };
  // Google 地點的座標不能拿去搭配第三方地圖服務：整條路線改用自己算的直線估算
  if (points.some((p) => p.google)) return { ...estimatedRoute(points), reason: 'google' };
  const key = cacheKey(points);
  const cached = readCache(key);
  if (cached) return cached;
  try {
    const route = await throttled(() => fetchRoute(points, signal));
    writeCache(key, route);
    return route;
  } catch (e) {
    if (signal?.aborted) throw e;
    console.warn('步行路線服務暫時無法使用，改用直線距離估算', e);
    return { ...estimatedRoute(points), reason: 'offline' }; // 估算結果不快取，下次再試路線服務
  }
}
