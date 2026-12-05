import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * 使用者在 App 內自行刪除帳號。
 *
 * POST /api/delete-account
 * Header: Authorization: Bearer <Supabase access token>（只能刪「自己」的帳號）
 * Body:   { "confirm": true }
 *
 * 為什麼要放在伺服器端：刪除 Supabase Auth 帳號（auth.admin.deleteUser）需要 secret key，
 * 這把鑰匙不能出現在前端。帳號 id 一律從 access token 取得，不接受前端傳來的 id，
 * 所以沒辦法拿別人的 id 來刪別人的帳號。
 *
 * 刪除順序（失敗可以整個重跑，每一步都是「有就刪、沒有就跳過」）：
 * 1. 自己發的貼文（trip_posts.author_id 是 on delete set null，不先刪會變成匿名貼文留在首頁）
 * 2. Storage 裡的照片：貼文的照片／影片＋個人資料頁的頭像與照片（profiles/<uid>/）
 * 3. 留資紀錄 profile_leads（沒有 user_id 欄位，用「聯絡方式換算出的登入 email」比對）
 * 4. 最後刪 Auth 帳號：profiles、friendships、trips（連同成員與景點）、trip_members、
 *    trip_stops、favorites 都設定了 on delete cascade，會由資料庫一起刪掉
 */

const BUCKET = 'trip-media';

/** 跟 api/account.ts 的 toAuthEmail 規則一致（改一邊要記得改另一邊） */
function toAuthEmail(contact: string): string | null {
  const trimmed = contact.trim().toLowerCase();
  if (trimmed.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null;
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('886')) digits = `0${digits.slice(3)}`;
  return digits.length >= 8 ? `phone-${digits}@phone.puzzleme.local` : null;
}

/** 公開網址 → bucket 內的路徑；不是這個 bucket 的網址回傳 null */
function storagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i === -1) return null;
  return decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if ((req.body as { confirm?: unknown } | undefined)?.confirm !== true) {
    res.status(400).json({ error: '缺少刪除確認' });
    return;
  }

  // ── 確認是誰：只相信 access token，不接受前端傳 id ──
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
    await deletePostsAndMedia(admin, user.id);
    await deleteLeads(admin, user.email ?? null);

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;

    res.status(200).json({ deleted: true });
  } catch (e) {
    // 只記錯誤內容，不記使用者的聯絡方式
    console.error('刪除帳號失敗', user.id, e);
    res.status(500).json({ error: '刪除帳號失敗，請稍後再試一次' });
  }
}

async function deletePostsAndMedia(admin: SupabaseClient, userId: string) {
  // 1. 自己的貼文：先記下照片路徑再刪
  const { data: posts, error: postsError } = await admin
    .from('trip_posts')
    .select('media_url')
    .eq('author_id', userId);
  if (postsError) throw postsError;

  const paths = new Set<string>();
  for (const p of posts ?? []) {
    const path = storagePathFromUrl((p as { media_url: string | null }).media_url);
    if (path) paths.add(path);
  }

  const { error: deletePostsError } = await admin.from('trip_posts').delete().eq('author_id', userId);
  if (deletePostsError) throw deletePostsError;

  // 2. 個人資料頁的照片都在 profiles/<uid>/ 底下
  const folder = `profiles/${userId}`;
  const { data: files, error: listError } = await admin.storage.from(BUCKET).list(folder, { limit: 1000 });
  if (listError) throw listError;
  for (const f of files ?? []) paths.add(`${folder}/${f.name}`);

  if (paths.size > 0) {
    const { error: removeError } = await admin.storage.from(BUCKET).remove([...paths]);
    if (removeError) throw removeError;
  }
}

async function deleteLeads(admin: SupabaseClient, authEmail: string | null) {
  if (!authEmail) return;
  // profile_leads 存的是使用者當初「輸入的樣子」（電話可能有 - 或 +886），
  // 所以讀出來用同一套規則換算後比對。這張表只有試用者留資，筆數不多。
  const { data, error } = await admin.from('profile_leads').select('id, contact');
  if (error) throw error;
  const ids = (data ?? [])
    .filter((r) => toAuthEmail((r as { contact: string }).contact) === authEmail.toLowerCase())
    .map((r) => (r as { id: string }).id);
  if (ids.length === 0) return;
  const { error: deleteError } = await admin.from('profile_leads').delete().in('id', ids);
  if (deleteError) throw deleteError;
}
