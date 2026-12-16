/**
 * Google 地點資料的共用工具：辨認哪些卡片來自 Google、依 ID 查最新資料。
 *
 * Google 條款（https://developers.google.com/maps/documentation/places/web-service/policies）：
 * - 只有「地點 ID」可以永久保存；店名、地址不能存進自己的資料庫；座標最多暫存 30 天。
 * - Google 的地點資料不能畫在非 Google 的地圖上（服務條款 15.2）。
 * 所以收藏與行程只存 ID，顯示時用 fetchPlaceDetails() 查；查到的結果只放在記憶體，
 * 關掉分頁就消失。
 */
import { supabase } from './supabaseClient';

/** 卡片 id 的格式：google-<地點ID>（店家）、google-sight-<地點ID>（景點） */
const CARD_ID_RE = /^google-(?:sight-)?(.+)$/;

/** 卡片或收藏的 id 是 Google 地點時，回傳 Google 地點 ID；否則回傳 null */
export function googlePlaceIdOf(cardId: string | null | undefined): string | null {
  if (!cardId) return null;
  return CARD_ID_RE.exec(cardId)?.[1] ?? null;
}

export function isGooglePlace(cardId: string | null | undefined): boolean {
  return googlePlaceIdOf(cardId) != null;
}

export interface GooglePlaceDetail {
  name: string;
  address: string;
  lat: number;
  lng: number;
  typeLabel: string;
  mapsUri: string;
}

/** 依 Google 地點 ID 記住查詢結果（只在記憶體；null = Google 上已找不到這個地點） */
const memo = new Map<string, Promise<GooglePlaceDetail | null>>();
/** 每次最多送幾個 ID（與 api/place-details.ts 的上限相同） */
const BATCH = 20;

async function fetchBatch(ids: string[]): Promise<Map<string, GooglePlaceDetail | null>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  // 正式環境要登入；本機開發伺服器允許未登入測試
  if (!token && !import.meta.env.DEV) throw new Error('需要登入');
  const res = await fetch(`/api/place-details?${new URLSearchParams({ ids: ids.join(',') })}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`place-details ${res.status}`);
  const { places } = (await res.json()) as {
    places: Array<({ id: string; found: true } & GooglePlaceDetail) | { id: string; found: false }>;
  };
  const out = new Map<string, GooglePlaceDetail | null>();
  for (const p of places) {
    out.set(
      p.id,
      p.found ? { name: p.name, address: p.address, lat: p.lat, lng: p.lng, typeLabel: p.typeLabel, mapsUri: p.mapsUri } : null,
    );
  }
  return out;
}

/**
 * 一次查多個 Google 地點的最新資料。查過的 ID 不會重查。
 * 回傳的 Map 裡：有值 = 查到；null = Google 上找不到；沒有這個 key = 這次查詢失敗（網路、未登入）。
 */
export async function fetchPlaceDetails(placeIds: string[]): Promise<Map<string, GooglePlaceDetail | null>> {
  const unique = Array.from(new Set(placeIds));
  const missing = unique.filter((id) => !memo.has(id));

  for (let i = 0; i < missing.length; i += BATCH) {
    const chunk = missing.slice(i, i + BATCH);
    const batch = fetchBatch(chunk);
    for (const id of chunk) {
      memo.set(
        id,
        batch.then((m) => m.get(id) ?? null),
      );
      // 失敗的不要記住，下次再試
      batch.catch(() => memo.delete(id));
    }
  }

  const out = new Map<string, GooglePlaceDetail | null>();
  await Promise.all(
    unique.map(async (id) => {
      try {
        out.set(id, await memo.get(id)!);
      } catch {
        // 查詢失敗：不放進結果，呼叫端顯示「暫時無法載入」
      }
    }),
  );
  return out;
}

/** 查不到 Google 地點時顯示的名稱 */
export const UNAVAILABLE_TITLE = '（Google 地點資訊暫時無法載入）';
