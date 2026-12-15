/**
 * 前端：向自己的 /api/place-photo 要店家在 Google 地圖上的照片。
 * Google 金鑰只在伺服器端，前端只帶 Supabase 登入 token。
 *
 * - 伺服器回 501（沒設定 GOOGLE_PLACES_KEY）時，這次開啟網頁期間都不再呼叫，直接用其他照片。
 * - 同一張卡只問一次（記憶體快取，關掉分頁就消失；Google 條款不允許長期快取照片資料）。
 */

import { supabase } from './supabaseClient';

export interface GooglePlacePhoto {
  photoUri: string;
  attributions: Array<{ displayName: string; uri?: string }>;
  googleMapsUri?: string;
}

let disabled = false;
const memo = new Map<string, Promise<GooglePlacePhoto | null>>();

export function fetchGooglePlacePhoto(id: string, name: string, lat: number, lng: number): Promise<GooglePlacePhoto | null> {
  if (disabled) return Promise.resolve(null);
  const cached = memo.get(id);
  if (cached) return cached;

  const p = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      // 正式環境沒登入就不呼叫；本機開發伺服器允許未登入測試（見 api/place-photo.ts）
      if (!token && !import.meta.env.DEV) return null;

      const params = new URLSearchParams({ name, lat: String(lat), lng: String(lng) });
      const res = await fetch(`/api/place-photo?${params}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.status === 501) {
        disabled = true;
        return null;
      }
      if (!res.ok) return null;
      return (await res.json()) as GooglePlacePhoto;
    } catch {
      memo.delete(id); // 網路錯誤不記住，下次再試
      return null;
    }
  })();

  memo.set(id, p);
  return p;
}

const memoByName = new Map<string, Promise<string | null>>();

/**
 * Google 附近搜尋已經回傳照片名稱（places/…/photos/…）時，直接換成可顯示的圖片網址，
 * 不用再為了找照片做一次 Text Search。
 */
export function fetchGooglePhotoByName(cardId: string, photoName: string): Promise<string | null> {
  if (disabled) return Promise.resolve(null);
  const cached = memoByName.get(cardId);
  if (cached) return cached;

  const p = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token && !import.meta.env.DEV) return null;
      const res = await fetch(`/api/place-photo?${new URLSearchParams({ photo: photoName })}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.status === 501) {
        disabled = true;
        return null;
      }
      if (!res.ok) return null;
      return ((await res.json()) as GooglePlacePhoto).photoUri ?? null;
    } catch {
      memoByName.delete(cardId);
      return null;
    }
  })();

  memoByName.set(cardId, p);
  return p;
}
