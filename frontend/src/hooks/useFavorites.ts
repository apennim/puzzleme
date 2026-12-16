import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabaseClient';
import { fetchPlaceDetails, googlePlaceIdOf, UNAVAILABLE_TITLE } from '../lib/googlePlaces';

/**
 * 收藏（滑卡左滑收藏的景點／店家），跟著帳號存在 Supabase 的 favorites 表，
 * 換手機、清除瀏覽器資料後重新登入都還在。資料表與權限見 docs/supabase-schema.sql 最下方。
 *
 * 設計重點：
 * - 共用一份狀態（模組層級的 store + useSyncExternalStore）：App 和 TripInvite 都會呼叫
 *   useFavorites()，共用同一份資料，只向資料庫讀一次。
 * - 樂觀更新：按收藏時畫面立刻更新，寫入失敗才還原。
 * - 舊資料搬家：以前存在 localStorage 的收藏，第一次登入時自動上傳到雲端，成功後才刪除本機那份。
 * - 退路：如果雲端讀不到（例如 favorites 表還沒建立），自動改回 localStorage 模式，功能照常。
 * - Google 地點：依 Google 條款只存地點 ID（place_id），店名、地址、座標不寫進資料庫或 localStorage，
 *   讀出來後再用 fetchPlaceDetails() 向 Google 查最新資料（見 lib/googlePlaces.ts）。
 */

/** 舊版存在瀏覽器裡的收藏（也是雲端失敗時的退路） */
const LOCAL_KEY = 'pintu-favorites';

export interface FavoriteCard {
  id: string;
  title: string;
  image: string;
  description?: string;
  address?: string;
  tags?: string[];
  lat: number;
  lng: number;
  savedAt: number;
  /** Google 地點這次查不到資料（網路、未登入或店家已移除）：名稱與座標都不可用 */
  unavailable?: boolean;
}

interface FavoriteRow {
  place_id: string;
  title: string;
  image: string;
  description: string | null;
  address: string | null;
  tags: string[] | null;
  lat: number | null;
  lng: number | null;
  saved_at: string;
}

interface FavoritesState {
  userId: string | null;
  favorites: FavoriteCard[];
  loading: boolean;
  /** cloud = 存在 Supabase；local = 退回瀏覽器 localStorage */
  mode: 'cloud' | 'local';
}

// ───────────── 本機 localStorage（舊資料與退路） ─────────────

function readLocal(): FavoriteCard[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as FavoriteCard[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: FavoriteCard[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.map(stripGoogle)));
  } catch {
    // 空間不足或隱私模式：只維持記憶體內狀態
  }
}

// ───────────── Google 地點：存之前拿掉內容、讀出來再補回 ─────────────

/** Google 地點只留 ID（與我們自己產生的類別標籤、替代圖），店名、地址、座標都拿掉 */
function stripGoogle(f: FavoriteCard): FavoriteCard {
  if (!googlePlaceIdOf(f.id)) return f;
  return { ...f, title: '', description: undefined, address: undefined, lat: 0, lng: 0, unavailable: undefined };
}

/** 把清單裡的 Google 地點補上最新的店名、地址、座標（只放在記憶體） */
async function hydrate(list: FavoriteCard[]): Promise<FavoriteCard[]> {
  const ids = list.map((f) => googlePlaceIdOf(f.id)).filter((id): id is string => id != null);
  if (ids.length === 0) return list;
  const details = await fetchPlaceDetails(ids);
  return list.map((f) => {
    const id = googlePlaceIdOf(f.id);
    if (!id) return f;
    const d = details.get(id);
    if (!d) return { ...f, title: UNAVAILABLE_TITLE, address: undefined, lat: 0, lng: 0, unavailable: true };
    return {
      ...f,
      title: d.name,
      address: d.address,
      description: d.typeLabel ? `${d.typeLabel}・Google Maps` : f.description,
      lat: d.lat,
      lng: d.lng,
      unavailable: undefined,
    };
  });
}

// ───────────── 資料列 ↔ 卡片 ─────────────

function fromRow(r: FavoriteRow): FavoriteCard {
  return {
    id: r.place_id,
    title: r.title,
    image: r.image,
    description: r.description ?? undefined,
    address: r.address ?? undefined,
    tags: r.tags ?? [],
    lat: r.lat ?? 0,
    lng: r.lng ?? 0,
    savedAt: new Date(r.saved_at).getTime(),
  };
}

function toRow(userId: string, f: FavoriteCard) {
  const google = googlePlaceIdOf(f.id) != null;
  return {
    user_id: userId,
    place_id: f.id,
    // Google 地點：店名、地址、座標不存（條款只允許永久保存地點 ID）
    title: google ? '' : f.title,
    image: f.image ?? '',
    description: google ? null : (f.description ?? null),
    address: google ? null : (f.address ?? null),
    tags: f.tags ?? [],
    lat: google ? null : f.lat,
    lng: google ? null : f.lng,
    saved_at: new Date(f.savedAt).toISOString(),
  };
}

// ───────────── 共用狀態 ─────────────

let state: FavoritesState = { userId: null, favorites: [], loading: true, mode: 'cloud' };
const listeners = new Set<() => void>();

function setState(patch: Partial<FavoritesState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 以前存在這台裝置的收藏，上傳到雲端（已經有的地點不覆蓋），成功才刪本機那份 */
async function migrateLocal(userId: string) {
  const local = readLocal();
  if (local.length === 0) return;
  const { error } = await supabase
    .from('favorites')
    .upsert(local.map((f) => toRow(userId, f)), { onConflict: 'user_id,place_id', ignoreDuplicates: true });
  if (error) throw error;
  try {
    localStorage.removeItem(LOCAL_KEY);
  } catch {
    // 刪不掉也沒關係：下次 upsert 會因為 ignoreDuplicates 不重複
  }
}

async function loadFor(userId: string) {
  try {
    await migrateLocal(userId);
    const { data, error } = await supabase
      .from('favorites')
      .select('place_id, title, image, description, address, tags, lat, lng, saved_at')
      .eq('user_id', userId)
      .order('saved_at', { ascending: false });
    if (error) throw error;
    const favorites = await hydrate((data as FavoriteRow[]).map(fromRow));
    if (state.userId !== userId) return; // 讀取期間換了帳號
    setState({ favorites, loading: false, mode: 'cloud' });
  } catch (e) {
    console.warn('讀取雲端收藏失敗，暫時改用這台裝置上的收藏（favorites 表是否已建立？）', e);
    const favorites = await hydrate(readLocal());
    if (state.userId !== userId) return;
    setState({ favorites, loading: false, mode: 'local' });
  }
}

function onUser(userId: string | null) {
  // getSession 和 onAuthStateChange 一開始都會通知同一個使用者，同一人只載入一次
  if (userId && userId === state.userId) return;
  if (!userId) {
    if (state.userId === null && !state.loading) return;
    setState({ userId: null, favorites: [], loading: false });
    return;
  }
  setState({ userId, favorites: [], loading: true });
  void loadFor(userId);
}

let started = false;
function start() {
  if (started) return;
  started = true;
  void supabase.auth.getSession().then(({ data }) => onUser(data.session?.user.id ?? null));
  supabase.auth.onAuthStateChange((_event, session) => {
    // Supabase 建議不要在這個 callback 裡直接 await 其他 supabase 呼叫，延到下一輪再做
    window.setTimeout(() => onUser(session?.user.id ?? null), 0);
  });
}

// ───────────── 對外的動作 ─────────────

async function addFavorite(card: Omit<FavoriteCard, 'savedAt'>) {
  if (state.favorites.some((f) => f.id === card.id)) return;
  const item: FavoriteCard = { ...card, savedAt: Date.now() };
  const before = state.favorites;
  setState({ favorites: [item, ...before] }); // 樂觀更新：先讓畫面立刻出現

  if (state.mode === 'local' || !state.userId) {
    writeLocal(state.favorites);
    return;
  }
  const { error } = await supabase
    .from('favorites')
    .upsert(toRow(state.userId, item), { onConflict: 'user_id,place_id', ignoreDuplicates: true });
  if (error) {
    console.error('收藏寫入雲端失敗', error);
    setState({ favorites: state.favorites.filter((f) => f.id !== item.id) });
  }
}

async function removeFavorite(id: string) {
  const removed = state.favorites.find((f) => f.id === id);
  if (!removed) return;
  setState({ favorites: state.favorites.filter((f) => f.id !== id) });

  if (state.mode === 'local' || !state.userId) {
    writeLocal(state.favorites);
    return;
  }
  const { error } = await supabase.from('favorites').delete().eq('user_id', state.userId).eq('place_id', id);
  if (error) {
    console.error('刪除收藏失敗', error);
    setState({ favorites: [removed, ...state.favorites].sort((a, b) => b.savedAt - a.savedAt) });
  }
}

/** 滑卡左滑收藏的景點，最新收藏排最前面 */
export function useFavorites() {
  start();
  const snap = useSyncExternalStore(subscribe, () => state);
  return {
    favorites: snap.favorites,
    loading: snap.loading,
    /** 'local' 代表目前沒有連上雲端，收藏只存在這台裝置 */
    mode: snap.mode,
    addFavorite,
    removeFavorite,
  };
}
