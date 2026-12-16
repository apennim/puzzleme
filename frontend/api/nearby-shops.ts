import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * 滑卡用的「附近店家與景點」：Google Places Nearby Search (New)。
 *
 * GET /api/nearby-shops?lat=25.011&lng=121.462
 * Header: Authorization: Bearer <Supabase access token>（只有登入的使用者能用，避免金鑰被拿去刷額度）
 *
 * 為什麼不只用 OpenStreetMap：實測板橋 40 家店只有 15 家有地址，公開的 Overpass 伺服器
 * 也常要 10 秒以上才回應（甚至失敗）。Google 一次回傳店名、完整地址、類型與照片，約 1 秒。
 *
 * 一次搜尋送 4 個請求（咖啡甜點類、餐廳類、服飾店各 20 家依距離排序；景點 20 個依熱門程度），合併後回傳。
 * 服飾店（含 Google 的女裝店 womens_clothing_store 等子類型）半徑 1.2 公里約步行 15 分鐘，
 * 但同樣只取最近的 20 家；商圈裡通常都在幾百公尺內，要找別處的店可用滑卡的「搜尋地區」。
 * 計費：Nearby Search Pro，每月前 5,000 次免費（與 Text Search 分開計算）。
 * 照片只回傳「照片名稱」，卡片真的要顯示時才由 /api/place-photo 換成圖片網址，
 * 不用再為每張卡做一次 Text Search。
 * 文件：https://developers.google.com/maps/documentation/places/web-service/nearby-search
 */

type Group = 'cafe' | 'food' | 'fashion' | 'sight';

/** 要搜尋的類型（Google Places 類型表 Table A）與半徑（公尺）：店家走路可到，景點與維基相同 2 公里 */
const GROUPS: Record<Group, { types: string[]; radius: number }> = {
  cafe: { types: ['cafe', 'coffee_shop', 'tea_house', 'dessert_shop', 'bakery', 'ice_cream_shop'], radius: 800 },
  food: { types: ['restaurant'], radius: 800 },
  fashion: { types: ['clothing_store'], radius: 1200 },
  sight: {
    types: ['tourist_attraction', 'museum', 'art_gallery', 'historical_landmark', 'cultural_landmark', 'park'],
    radius: 2000,
  },
};

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.photos',
  'places.googleMapsUri',
  'places.businessStatus',
].join(',');

interface NearbyResponse {
  places?: Array<{
    id: string;
    displayName?: { text: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    primaryType?: string;
    primaryTypeDisplayName?: { text: string };
    googleMapsUri?: string;
    businessStatus?: string;
    photos?: Array<{ name: string; authorAttributions?: Array<{ displayName?: string; uri?: string }> }>;
  }>;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Google 條款不允許長期快取地點內容，一律不讓瀏覽器或 CDN 快取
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

  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    res.status(400).json({ error: '缺少座標' });
    return;
  }

  const searchGroup = async (group: Group) => {
    const r = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': placesKey, 'X-Goog-FieldMask': FIELD_MASK },
      body: JSON.stringify({
        includedTypes: GROUPS[group].types,
        maxResultCount: 20,
        // 店家照距離排；景點照熱門程度排（2 公里內最近的常是小公園）
        rankPreference: group === 'sight' ? 'POPULARITY' : 'DISTANCE',
        languageCode: 'zh-TW',
        regionCode: 'TW',
        locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: GROUPS[group].radius } },
      }),
    });
    if (!r.ok) throw new Error(`Nearby Search ${group} ${r.status}: ${await r.text()}`);
    const data = (await r.json()) as NearbyResponse;
    return (data.places ?? [])
      .filter((p) => p.location && p.displayName?.text && (p.businessStatus ?? 'OPERATIONAL') === 'OPERATIONAL')
      .map((p) => {
        const photo = p.photos?.[0];
        const author = photo?.authorAttributions?.find((a) => a.displayName);
        return {
          id: p.id,
          group,
          name: p.displayName!.text,
          address: p.formattedAddress ?? '',
          lat: p.location!.latitude,
          lng: p.location!.longitude,
          primaryType: p.primaryType ?? '',
          typeLabel: p.primaryTypeDisplayName?.text ?? '',
          mapsUri: p.googleMapsUri ?? '',
          photoName: photo?.name ?? '',
          photoAuthor: author?.displayName ?? '',
          photoAuthorUri: author?.uri ?? '',
        };
      });
  };

  const results = await Promise.allSettled([
    searchGroup('cafe'),
    searchGroup('food'),
    searchGroup('fashion'),
    searchGroup('sight'),
  ]);
  results.forEach((r) => r.status === 'rejected' && console.error('nearby-shops', r.reason));
  if (results.every((r) => r.status === 'rejected')) {
    res.status(502).json({ error: 'Google 附近搜尋失敗' });
    return;
  }

  // 不同組可能有同一家店（例如咖啡廳同時是餐廳），用 id 去重
  const seen = new Set<string>();
  const places = results
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));

  res.status(200).json({ places });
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
