-- 只建立「收藏」資料表：整份複製貼到 Supabase → SQL Editor → Run。
-- 內容與 supabase-schema.sql 最下方的收藏段落相同，重複執行安全。

-- ============================================================
-- 收藏（favorites）：滑卡左滑收藏的景點／店家，跟著帳號存在雲端
-- 原本存在瀏覽器 localStorage，換手機或清除瀏覽器資料就會消失。
-- 一人一份清單；place_id 是卡片 id（精選卡 card-1、維基 wiki-xxx、OSM osm-node-xxx），
-- 同一個人不能重複收藏同一個地點（primary key 擋掉）。
-- 重複執行安全：create table if not exists ＋ drop policy if exists。
-- ============================================================

create table if not exists favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id text not null,
  title text not null,
  image text not null default '',
  description text,
  address text,
  tags jsonb not null default '[]'::jsonb,  -- 字串陣列，例如 ["咖啡廳"]
  lat double precision,  -- Google 地點不存座標（條款），只存 place_id，顯示時再查
  lng double precision,
  saved_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

-- 收藏頁依「最新收藏在最前面」排序
create index if not exists favorites_user_saved_idx on favorites (user_id, saved_at desc);

alter table favorites enable row level security;

-- 收藏是個人資料：只能讀、新增、修改、刪除自己的
drop policy if exists "favorites select own" on favorites;
create policy "favorites select own"
  on favorites for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "favorites insert own" on favorites;
create policy "favorites insert own"
  on favorites for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "favorites update own" on favorites;
create policy "favorites update own"
  on favorites for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "favorites delete own" on favorites;
create policy "favorites delete own"
  on favorites for delete
  to authenticated
  using (auth.uid() = user_id);
