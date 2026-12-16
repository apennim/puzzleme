import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * 滑卡頁的「搜尋地區」：輸入地名（九份、寧夏夜市、台南赤崁樓…），回傳候選地點與座標，
 * 前端選定後就用那個座標推薦附近的景點與店家。
 *
 * GET /api/place-search?q=寧夏夜市
 * Header: Authorization: Bearer <Supabase access token>（只有登入的使用者能用，避免金鑰被拿去刷額度）
 *
 * 為什麼用 Google Places Text Search 而不是免費的 OpenStreetMap Nominatim：
 * 實測 Nominatim 查「寧夏夜市」「中正紀念堂」「淡水老街」都找不到（限定台灣也一樣），
 * Google 的中文地名比對好很多。金鑰沿用店家照片的 GOOGLE_PLACES_KEY（只在伺服器端）。
 * 計費：displayName／location／formattedAddress 屬 Text Search Pro，每月前 5,000 次免費，
 * 與 /api/place-photo 共用同一個額度。前端只在按「搜尋」時才呼叫（不做邊打字邊查）。
 * 文件：https://developers.google.com/maps/documentation/places/web-service/text-search
 */

interface PlacesSearchResponse {
  places?: Array<{
    id: string;
    displayName?: { text: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    primaryType?: string;
    primaryTypeDisplayName?: { text: string };
  }>;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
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

  // 本機開發（vite.config.ts 中介層設定 PUZZLEME_LOCAL_API=1）且來自這台電腦本身時可免登入測試，
  // 規則與 api/place-photo.ts 相同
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

  const q = String(req.query.q ?? '').trim().slice(0, 60);
  if (!q) {
    res.status(400).json({ error: '請輸入要搜尋的地區' });
    return;
  }

  try {
    const searchRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': placesKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName',
      },
      body: JSON.stringify({
        textQuery: q,
        languageCode: 'zh-TW',
        // primaryType／primaryTypeDisplayName 與上面幾個欄位同屬 Text Search Pro，不會多收費；
        // 用來讓搜尋結果直接收藏時有類別標籤（例如「女裝店」「地鐵站」）
        // 偏好台灣的結果（只是排序偏好，搜國外地名仍然找得到）
        regionCode: 'TW',
        pageSize: 5,
      }),
    });
    if (!searchRes.ok) {
      console.error('Places Text Search 失敗', searchRes.status, await searchRes.text());
      res.status(502).json({ error: '地點搜尋失敗，請稍後再試' });
      return;
    }
    const data = (await searchRes.json()) as PlacesSearchResponse;
    const results = (data.places ?? [])
      .filter((p) => p.location && p.displayName?.text)
      .map((p) => ({
        id: p.id,
        name: p.displayName!.text,
        address: p.formattedAddress ?? '',
        lat: p.location!.latitude,
        lng: p.location!.longitude,
        primaryType: p.primaryType ?? '',
        typeLabel: p.primaryTypeDisplayName?.text ?? '',
      }));
    res.status(200).json({ results });
  } catch (e) {
    console.error('place-search 例外', e);
    res.status(500).json({ error: '伺服器錯誤' });
  }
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
