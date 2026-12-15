import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * 店家卡片的 Google 地圖照片。
 *
 * GET /api/place-photo?name=店名&lat=25.05&lng=121.51（OpenStreetMap 店家：先搜尋店名找照片）
 * GET /api/place-photo?photo=places/…/photos/…（Google 附近搜尋的店家：已知照片名稱，直接換網址）
 * Header: Authorization: Bearer <Supabase access token>（只有登入的使用者能用，避免金鑰被拿去刷額度）
 *
 * 流程（Google Places API (New)）：
 * 1. Text Search：用「店名＋座標附近」找到這家店，取第一張照片的資源名稱（photos[0].name）
 * 2. Place Photos：用 skipHttpRedirect=true 換成可以直接放進 <img> 的 photoUri（不含金鑰）
 * 文件：https://developers.google.com/maps/documentation/places/web-service/text-search
 *       https://developers.google.com/maps/documentation/places/web-service/place-photos
 *
 * 金鑰 GOOGLE_PLACES_KEY 只放在伺服器端（沒有 VITE_ 前綴，不會被打包進前端）。
 * 依 Google Maps Platform 條款不能快取照片名稱，所以回應一律 no-store。
 */

/** 搜尋結果離卡片座標超過這個距離（公尺）就當作找錯店，不用它的照片 */
const MAX_MATCH_METERS = 300;

function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

interface PlacesSearchResponse {
  places?: Array<{
    id: string;
    displayName?: { text: string };
    location?: { latitude: number; longitude: number };
    googleMapsUri?: string;
    photos?: Array<{
      name: string;
      authorAttributions?: Array<{ displayName?: string; uri?: string }>;
    }>;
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
    // 501：前端看到就知道「沒有設定 Google 照片功能」，整個 session 不再呼叫
    res.status(501).json({ error: 'GOOGLE_PLACES_KEY 未設定' });
    return;
  }

  // ── 驗證登入：用 Supabase 檢查 access token 是否有效 ──
  // 例外：本機開發（vite.config.ts 的中介層會設定 PUZZLEME_LOCAL_API=1）且請求來自這台電腦本身，
  // 方便沒有登入也能測試。Vercel 正式環境不會有這個變數；開發伺服器開在 0.0.0.0，
  // 所以還要檢查來源 IP 是 loopback，避免同一個 Wi‑Fi 的其他裝置借用金鑰。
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

  // 已經知道照片名稱（Google 附近搜尋回傳的 places/…/photos/…）：直接換成圖片網址
  const photoName = String(req.query.photo ?? '');
  if (photoName) {
    await photoByNameAndRespond(photoName, res, placesKey);
    return;
  }

  await searchAndRespond(req, res, placesKey);
}

/** 照片名稱的格式；只接受這個格式，避免被拿來代打其他 Google API 路徑 */
const PHOTO_NAME_RE = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

async function photoByNameAndRespond(photoName: string, res: VercelResponse, placesKey: string) {
  if (!PHOTO_NAME_RE.test(photoName)) {
    res.status(400).json({ error: '照片名稱格式不正確' });
    return;
  }
  try {
    const mediaUrl = new URL(`https://places.googleapis.com/v1/${photoName}/media`);
    mediaUrl.searchParams.set('maxWidthPx', '960');
    mediaUrl.searchParams.set('skipHttpRedirect', 'true');
    mediaUrl.searchParams.set('key', placesKey);
    const mediaRes = await fetch(mediaUrl);
    if (!mediaRes.ok) {
      console.error('Places Photo 失敗', mediaRes.status, await mediaRes.text());
      res.status(mediaRes.status === 404 ? 404 : 502).json({ error: 'Google 照片讀取失敗' });
      return;
    }
    const media = (await mediaRes.json()) as { photoUri?: string };
    if (!media.photoUri) {
      res.status(404).json({ error: '找不到這張照片' });
      return;
    }
    // 作者標示由前端用附近搜尋回傳的資料顯示
    res.status(200).json({ photoUri: media.photoUri, attributions: [] });
  } catch (e) {
    console.error('place-photo（照片名稱）例外', e);
    res.status(500).json({ error: '伺服器錯誤' });
  }
}

/** 回傳錯誤訊息；登入有效時回傳 null */
async function verifyUser(authorization: string | undefined): Promise<string | null> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!supabaseUrl || !supabaseKey || !token) return '需要登入';
  const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) return '登入已失效';
  return null;
}

async function searchAndRespond(req: VercelRequest, res: VercelResponse, placesKey: string) {

  // ── 參數檢查 ──
  const name = String(req.query.name ?? '').trim().slice(0, 80);
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    res.status(400).json({ error: '缺少店名或座標' });
    return;
  }

  try {
    // ── 1. Text Search：找店、拿照片名稱 ──
    const searchRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': placesKey,
        // 只要需要的欄位（欄位越少越便宜）；places.photos 屬於 Text Search Pro SKU
        'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.googleMapsUri,places.photos',
      },
      body: JSON.stringify({
        textQuery: name,
        languageCode: 'zh-TW',
        // 多看幾筆（Text Search 依「請求次數」計費，筆數多寡不影響費用），挑離卡片最近、有照片的那家
        pageSize: 5,
        locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 200 } },
      }),
    });
    if (!searchRes.ok) {
      console.error('Places Text Search 失敗', searchRes.status, await searchRes.text());
      res.status(502).json({ error: 'Google 地點搜尋失敗' });
      return;
    }
    const search = (await searchRes.json()) as PlacesSearchResponse;
    const candidates = (search.places ?? [])
      .filter((p) => p.photos?.length && p.location)
      .map((p) => ({ p, d: distanceMeters(lat, lng, p.location!.latitude, p.location!.longitude) }))
      .filter((x) => x.d <= MAX_MATCH_METERS)
      .sort((a, b) => a.d - b.d);
    const place = candidates[0]?.p;
    const photo = place?.photos?.[0];
    if (!place || !photo) {
      // 方便除錯「為什麼這家店沒照片」：只記店名與距離，不含金鑰或使用者資料
      console.info(
        `[place-photo] 找不到「${name}」的照片，候選：`,
        (search.places ?? []).map((p) => ({
          name: p.displayName?.text,
          photos: p.photos?.length ?? 0,
          meters: p.location ? Math.round(distanceMeters(lat, lng, p.location.latitude, p.location.longitude)) : null,
        })),
      );
      res.status(404).json({ error: '找不到這家店的照片' });
      return;
    }

    // ── 2. Place Photos：換成可直接顯示的圖片網址（不含金鑰） ──
    const mediaUrl = new URL(`https://places.googleapis.com/v1/${photo.name}/media`);
    mediaUrl.searchParams.set('maxWidthPx', '960');
    mediaUrl.searchParams.set('skipHttpRedirect', 'true');
    mediaUrl.searchParams.set('key', placesKey);
    const mediaRes = await fetch(mediaUrl);
    if (!mediaRes.ok) {
      console.error('Places Photo 失敗', mediaRes.status, await mediaRes.text());
      res.status(502).json({ error: 'Google 照片讀取失敗' });
      return;
    }
    const media = (await mediaRes.json()) as { photoUri?: string };
    if (!media.photoUri) {
      res.status(404).json({ error: '找不到這家店的照片' });
      return;
    }

    res.status(200).json({
      photoUri: media.photoUri,
      // Google 規定：authorAttributions 有值時，顯示照片的地方都要附上作者名稱（與連結）
      attributions: (photo.authorAttributions ?? [])
        .filter((a) => a.displayName)
        .map((a) => ({ displayName: a.displayName, uri: a.uri })),
      googleMapsUri: place.googleMapsUri,
    });
  } catch (e) {
    console.error('place-photo 例外', e);
    res.status(500).json({ error: '伺服器錯誤' });
  }
}
