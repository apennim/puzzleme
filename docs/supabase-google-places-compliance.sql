-- ============================================================
-- Google 地點資料合規：收藏與行程只保存 Google 地點 ID
--
-- 原因：Google Maps Platform 條款只允許永久保存「地點 ID」，
-- 店名、地址不能存進自己的資料庫，座標最多暫存 30 天。
-- https://developers.google.com/maps/documentation/places/web-service/policies
-- 程式改成顯示時才用 /api/place-details 向 Google 查最新資料。
--
-- 執行方式：Supabase → SQL Editor，分三段依序執行（每段選起來按 Run）。
-- 全部重複執行都安全（if not exists、只更新還沒處理過的資料列）。
-- ⚠️ 一定要先跑完這份 SQL，再部署新版前端，否則新版收藏、建立行程會寫入失敗。
-- ============================================================


-- ─────────── 第 1 段：調整欄位（不會改動任何資料） ───────────

-- Google 地點不存座標，收藏的 lat／lng 改成可以是空的
alter table favorites alter column lat drop not null;
alter table favorites alter column lng drop not null;

-- 行程與行程景點記下「收藏時的卡片 id」（google-… 表示 Google 地點），之後才查得回最新資料
alter table trips add column if not exists place_id text;
alter table trip_stops add column if not exists place_id text;


-- ─────────── 第 2 段：預覽（只讀，不改資料）───────────
-- 先看看會被處理的資料，確認沒問題再跑第 3 段。

-- 2-1 會被清掉店名、地址、座標的 Google 收藏（地點 ID 會保留，畫面上看起來不會變）
select user_id, place_id, title, saved_at
from favorites
where place_id like 'google-%' and title <> ''
order by saved_at desc;

-- 2-2 能對回發起人收藏、補上地點 ID 的行程（第一站）
select t.id, t.place_title, t.created_at, f.place_id as matched_place_id
from trips t
join favorites f on f.user_id = t.organizer_id and f.title = t.place_title and t.place_title <> ''
where t.place_id is null
order by t.created_at desc;

-- 2-3 能對回新增者收藏、補上地點 ID 的行程景點（第 2 站以後）
select s.id, s.place_title, s.created_at, f.place_id as matched_place_id
from trip_stops s
join favorites f on f.user_id = s.added_by and f.title = s.place_title and s.place_title <> ''
where s.place_id is null
order by s.created_at desc;

-- 2-4 12/15 改用 Google 之後建立、但對不回收藏的行程與景點（收藏已被刪掉）。
--     這些無法判斷是不是 Google 地點，第 3 段不會動它們，請看過後決定是否手動刪除。
select 'trip' as kind, t.id, t.place_title, t.created_at
from trips t
where t.place_id is null and t.created_at >= '2026-12-15'
  and not exists (select 1 from favorites f where f.user_id = t.organizer_id and f.title = t.place_title)
union all
select 'stop', s.id, s.place_title, s.created_at
from trip_stops s
where s.place_id is null and s.created_at >= '2026-12-15'
  and not exists (select 1 from favorites f where f.user_id = s.added_by and f.title = s.place_title)
order by created_at desc;


-- ─────────── 第 3 段：補上地點 ID，再清掉 Google 內容 ───────────
-- 順序很重要：要先用「收藏裡的店名」對回行程，最後才清掉收藏的店名。

begin;

-- 3-1 行程第一站：用發起人收藏裡同名的地點補上 place_id
update trips t
set place_id = f.place_id
from favorites f
where t.place_id is null
  and t.place_title <> ''
  and f.user_id = t.organizer_id
  and f.title = t.place_title;

-- 3-2 行程景點：用新增者收藏裡同名的地點補上 place_id
update trip_stops s
set place_id = f.place_id
from favorites f
where s.place_id is null
  and s.place_title <> ''
  and f.user_id = s.added_by
  and f.title = s.place_title;

-- 3-3 Google 地點只留 ID：清掉店名、地址、座標（類別標籤與替代圖是我們自己產生的，保留）
update trips
set place_title = '', place_address = null, place_lat = null, place_lng = null
where place_id like 'google-%' and place_title <> '';

update trip_stops
set place_title = '', place_address = null, place_lat = null, place_lng = null
where place_id like 'google-%' and place_title <> '';

update favorites
set title = '', description = null, address = null, lat = null, lng = null
where place_id like 'google-%' and title <> '';

commit;

-- 3-4 確認：下面三個數字都應該是 0
select
  (select count(*) from favorites where place_id like 'google-%' and title <> '') as favorites_left,
  (select count(*) from trips where place_id like 'google-%' and place_title <> '') as trips_left,
  (select count(*) from trip_stops where place_id like 'google-%' and place_title <> '') as stops_left;
