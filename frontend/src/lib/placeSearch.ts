/**
 * 前端：滑卡頁「搜尋地區」呼叫自己的 /api/place-search（Google 金鑰只在伺服器端）。
 * 同一個關鍵字在這次開啟網頁期間只查一次（記憶體快取），省 Google 額度。
 */
import { supabase } from './supabaseClient';

export interface PlaceSearchResult {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** Google 主要類型（例如 womens_clothing_store、subway_station），舊版 API 回應可能沒有 */
  primaryType?: string;
  /** Google 主要類型的中文名稱（例如「女裝店」） */
  typeLabel?: string;
}

const memo = new Map<string, PlaceSearchResult[]>();

export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const q = query.trim();
  const cached = memo.get(q);
  if (cached) return cached;

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  // 正式環境要登入；本機開發伺服器允許未登入測試（見 api/place-search.ts）
  if (!token && !import.meta.env.DEV) throw new Error('請先登入再搜尋地區。');

  const res = await fetch(`/api/place-search?${new URLSearchParams({ q })}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = (await res.json().catch(() => ({}))) as { results?: PlaceSearchResult[]; error?: string };
  if (res.status === 501) throw new Error('搜尋地區功能尚未設定完成。');
  if (!res.ok) throw new Error(body.error ?? '搜尋失敗，請稍後再試。');
  const results = body.results ?? [];
  memo.set(q, results);
  return results;
}
