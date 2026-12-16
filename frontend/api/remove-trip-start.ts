import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/**
 * 刪除行程的第 1 個景點（起點）。
 *
 * POST /api/remove-trip-start
 * Header: Authorization: Bearer <Supabase access token>
 * Body:   { "tripId": "<uuid>" }
 *
 * 為什麼要放在伺服器端：第 1 個景點存在 trips 這一列上（第 2 個以後才在 trip_stops），
 * 刪掉起點要把下一站「升格」寫回 trips，但 trips 沒有開放 update 的 RLS 規則。
 * 這裡用 secret key 操作，並自己檢查「只有發起人能刪起點」：使用者 id 一律從 access token 取得。
 *
 * 結果：
 * - 還有其他景點：最早新增的那一站變成新的起點（從 trip_stops 移到 trips），回傳 { promoted: true }
 * - 起點是唯一的景點：整個行程刪除（成員、景點由 on delete cascade 一起刪），回傳 { deletedTrip: true }
 */

const PLACE_COLUMNS = [
  'place_id',
  'place_title',
  'place_address',
  'place_image',
  'place_tags',
  'place_lat',
  'place_lng',
] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const tripId = (req.body as { tripId?: unknown } | undefined)?.tripId;
  if (typeof tripId !== 'string' || !UUID_RE.test(tripId)) {
    res.status(400).json({ error: '缺少行程 id' });
    return;
  }

  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!token) {
    res.status(401).json({ error: '需要登入' });
    return;
  }

  const url = process.env.VITE_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    console.error('缺少 VITE_SUPABASE_URL 或 SUPABASE_SECRET_KEY 環境變數');
    res.status(500).json({ error: '伺服器設定不完整' });
    return;
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) {
    res.status(401).json({ error: '登入已失效，請重新登入後再試一次' });
    return;
  }

  try {
    const { data: trip, error: tripError } = await admin
      .from('trips')
      .select('id, organizer_id')
      .eq('id', tripId)
      .maybeSingle();
    if (tripError) throw tripError;
    if (!trip) {
      res.status(404).json({ error: '找不到這個行程' });
      return;
    }
    if (trip.organizer_id !== user.id) {
      res.status(403).json({ error: '只有發起人可以刪除起點' });
      return;
    }

    // 下一站 = 最早新增的 trip_stops（與前端顯示順序相同）
    const { data: next, error: nextError } = await admin
      .from('trip_stops')
      .select(['id', ...PLACE_COLUMNS].join(', '))
      .eq('trip_id', tripId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (nextError) throw nextError;

    if (!next) {
      const { error } = await admin.from('trips').delete().eq('id', tripId);
      if (error) throw error;
      res.status(200).json({ deletedTrip: true });
      return;
    }

    const row = next as unknown as Record<string, unknown>;
    const patch = Object.fromEntries(PLACE_COLUMNS.map((c) => [c, row[c] ?? null]));
    // place_title、place_tags 在 trips 是 not null
    patch.place_title = (row.place_title as string | null) ?? '';
    patch.place_tags = (row.place_tags as string[] | null) ?? [];

    const { error: updateError } = await admin.from('trips').update(patch).eq('id', tripId);
    if (updateError) throw updateError;
    const { error: deleteError } = await admin.from('trip_stops').delete().eq('id', row.id as string);
    if (deleteError) throw deleteError;

    res.status(200).json({ promoted: true });
  } catch (e) {
    console.error('刪除行程起點失敗', tripId, e);
    res.status(500).json({ error: '刪除失敗，請稍後再試一次' });
  }
}
