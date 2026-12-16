import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * 依 Google 地點 ID 查「現在」的店名、地址、座標：Places API (New) Place Details。
 *
 * GET /api/place-details?ids=ChIJ...,ChIJ...（最多 20 個）
 * Header: Authorization: Bearer <Supabase access token>
 *
 * 為什麼需要：Google 條款只允許永久保存「地點 ID」，店名、地址不能存進自己的資料庫，
 * 座標最多暫存 30 天。所以收藏與行程只存 ID，每次顯示時用這支 API 重新查。
 * https://developers.google.com/maps/documentation/places/web-service/policies
 *
 * 計費：欄位含 displayName → Place Details Pro，每月前 5,000 次免費（每個 ID 算一次）。
 */

const MAX_IDS = 20;
/** Google 地點 ID 只會有英數、底線、連字號；只接受這個格式，避免被拿來代打其他 API 路徑 */
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

const FIELD_MASK = 'id,displayName,formattedAddress,location,primaryTypeDisplayName,googleMapsUri';

interface DetailsResponse {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  primaryTypeDisplayName?: { text: string };
  googleMapsUri?: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // 條款不允許快取地點內容：不讓瀏覽器或 CDN 存
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const placesKey = process.env.GOOGLE_PLACES_KEY;
  if (!placesKey) {
    res.status(501).json({ error: 'GOOGLE_PLACES_KEY 未設定' });
    return;
  }

  // 本機開發且來自這台電腦本身時可免登入測試（規則與 api/place-photo.ts 相同）
  const remote = req.socket?.remoteAddress ?? '';
  const isLocalDev =
    process.env.PUZZLEME_LOCAL_API === '1' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
  if (!isLocalDev) {
    const authError = await verifyUser(req.headers.authorization);
    if (authError) {
      res.status(401).json({ error: authError });
      return;
    }
  }

  const ids = Array.from(new Set(String(req.query.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean)));
  if (ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => PLACE_ID_RE.test(id))) {
    res.status(400).json({ error: `請提供 1～${MAX_IDS} 個地點 ID` });
    return;
  }

  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`https://places.googleapis.com/v1/places/${id}?languageCode=zh-TW&regionCode=TW`, {
          headers: { 'X-Goog-Api-Key': placesKey, 'X-Goog-FieldMask': FIELD_MASK },
        });
        if (!r.ok) {
          // 404 = 店家已從 Google 地圖移除；其他錯誤記 log
          if (r.status !== 404) console.error('Place Details 失敗', id, r.status, await r.text());
          return { id, found: false as const };
        }
        const p = (await r.json()) as DetailsResponse;
        if (!p.location) return { id, found: false as const };
        return {
          id,
          found: true as const,
          name: p.displayName?.text ?? '',
          address: p.formattedAddress ?? '',
          lat: p.location.latitude,
          lng: p.location.longitude,
          typeLabel: p.primaryTypeDisplayName?.text ?? '',
          mapsUri: p.googleMapsUri ?? '',
        };
      } catch (e) {
        console.error('Place Details 例外', id, e);
        return { id, found: false as const };
      }
    }),
  );

  res.status(200).json({ places: results });
}

/** 回傳錯誤訊息；登入有效時回傳 null（與 api/place-photo.ts 相同） */
async function verifyUser(authorization: string | undefined): Promise<string | null> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!supabaseUrl || !supabaseKey || !token) return '需要登入';
  const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return '登入已失效';
  return null;
}
