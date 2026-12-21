# 「拼途」試用 DEMO 部署指南

把專案從「只能本機終端機跑」變成「開連結就能用、資料集中收集」的兩個雲端服務：

- **Supabase**：資料庫（行程貼文、留資表單）+ 媒體檔案儲存
- **Vercel**：前端（React/Vite）靜態站

> 原本規劃的 Socket.IO 後端（配對/投票即時功能）已經整個移除——投票房功能已下架，`server/` 資料夾不存在了，DEMO 只需要前端 + Supabase 兩個服務。
>
> **留資表單的寫入路徑跟行程貼文不一樣**：行程貼文（`trip_posts`）由瀏覽器直接用 anon key 寫入 Supabase，靠 RLS policy 限制權限；留資表單（`profile_leads`）改成先送到 [`frontend/api/account.ts`](../frontend/api/account.ts) 這個 Vercel 伺服器端函式（第 8 步之後，它同時負責建立登入帳號），由它用 secret key 寫入（繞過 RLS）。這是因為除錯 `profile_leads` 的 RLS policy 時遇到 Supabase Studio 介面跟資料庫狀態卡住不同步的問題，改用伺服器端寫入更穩定，也更安全（secret key 完全不會出現在瀏覽器端）。

以下每一步都需要你自己動手（帳號註冊、按鈕點擊），因為 Claude 不能替你建立帳號。凡是需要你回填給我的值，我都會用「**→ 回填**」標出來，貼給我之後我幫你接上程式碼設定。

## 1. Supabase（資料庫）

1. 到 https://supabase.com 註冊帳號，建立一個新專案（New Project），資料庫密碼自己保管好。
2. 專案建好後，左側選單 **SQL Editor**，貼上 [docs/supabase-schema.sql](supabase-schema.sql) 整段內容並執行（會建立 `trip_posts`、`profile_leads` 兩張表與對應權限）。
3. 左側選單 **Storage** → New bucket → 名稱填 `trip-media`，勾選 **Public bucket** → 建立。
4. 回到 **SQL Editor**，把 `docs/supabase-schema.sql` 檔案最下面「Storage：trip-media bucket」那兩段 policy SQL 再執行一次（bucket 建立後才能設定它的 policy）。
5. 左側選單 **Settings → API**，複製：
   - Project URL → 回填 `VITE_SUPABASE_URL`
   - `anon` / `publishable` key → 回填 `VITE_SUPABASE_ANON_KEY`
   - `secret` key（`sb_secret_...`）→ 回填 `SUPABASE_SECRET_KEY`（**這把絕對不能加 `VITE_` 前綴**，只會在 Vercel 的伺服器端函式使用，不會被打包進瀏覽器）

## 2. Vercel（前端）

1. 到 https://vercel.com 註冊帳號。
2. New Project → 選 GitHub repo（見下方「3. Git / GitHub」），Root Directory 選 `frontend`（Vercel 會自動偵測是 Vite 專案）。
3. Environment Variables 加三個（用上面回填的值，記得 **Environment 要勾 Production**）：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SECRET_KEY`（`/api/account` 這個伺服器端函式專用：建立登入帳號＋留資表單，前端程式碼完全不會碰到它）
4. Deploy。完成後會拿到一個網址，例如 `https://pintu-demo.vercel.app`，這就是你可以直接分享給試用者的 DEMO 連結。

## 3. Git / GitHub

目前資料夾已經在本機做了 `git init` 並完成 commit（只包含 `frontend/`、`docs/` 等專案相關檔案，`node_modules`、`.env` 等已排除）。

若要讓 Vercel 接 GitHub 自動部署，需要：
1. 你在 GitHub 建立一個新的空 repo（public 或 private 皆可，Vercel 免費方案兩者都支援）。
2. 把本機 repo push 上去。

**這一步屬於「公開發布內容」，需要你明確同意後我才會執行 push**（或者你也可以自己執行）：

```bash
git remote add origin <你的 GitHub repo 網址>
git branch -M main
git push -u origin main
```

## 4. 本機測試（正式部署前先確認）

在 `frontend/` 建立 `.env.local`（複製 `.env.example` 改真實的值），執行：

```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

打開瀏覽器測試：進站應跳出留資表單、發一篇行程貼文（含照片）、重新整理後貼文仍在（代表資料真的存進 Supabase，不是只存在瀏覽器）。

## 5. Street View 街景照片（選用，可跳過）

滑卡目前用的是 `cardData.json` 裡策展好的 Wikimedia Commons 真實照片，不接這個也完全正常。想再進一步換成「該座標真正的 Google 街景」才需要做這步——這一步全部要在你自己的 Google 帳號操作（含綁信用卡），Claude 沒辦法替你建立帳號或輸入卡號。

1. 到 https://console.cloud.google.com/ 用你的 Google 帳號登入，右上角建立一個新專案（或選現有的）。
2. 左側選單 **Billing**，綁一張信用卡啟用帳單（沒綁卡 API 打不通；Demo 用量落在每月免費額度內，正常不會被扣款，但**建議順手在 Billing → Budgets & alerts 設一個小額預算警報**，例如 5 美元，超過會寄信通知你）。
3. 左側選單 **APIs & Services → Library**，搜尋 **Street View Static API**，點進去按 **Enable**。
4. 左側選單 **APIs & Services → Credentials** → **Create Credentials → API key**，會產生一組金鑰。
5. 產生後點進去該金鑰設定：
   - **Application restrictions** 選 **HTTP referrers**，加入：
     - `https://puzzleme-swart.vercel.app/*`（正式站）
     - `https://*.vercel.app/*`（Vercel 預覽部署）
     - `http://localhost:5173/*`（本機開發）
   - **API restrictions** 選 **Restrict key**，只勾 **Street View Static API**（避免這把金鑰被拿去打別的付費 API）
6. 複製這把金鑰 → **回填** `VITE_GOOGLE_STREETVIEW_KEY`（本機 `frontend/.env.local` 和 Vercel 的 Environment Variables 都要加，跟 `VITE_SUPABASE_ANON_KEY` 一樣是可以放前端的 key，因為已經用 referrer 限制過了）。

接上以後行為：程式會先查該座標有沒有街景涵蓋（`metadata` 端點完全免費、不計費），有的話换成真實街景並在卡片標「© Google 街景」，沒有涵蓋就維持原本策展的照片，不會出現破圖。程式碼在 [`frontend/src/lib/streetView.ts`](../frontend/src/lib/streetView.ts)、[`frontend/src/hooks/useCardPhoto.ts`](../frontend/src/hooks/useCardPhoto.ts)。

## 5-1. 店家卡片的 Google 地圖照片（選用，可跳過）

滑卡的「附近推薦」裡，咖啡廳、餐廳等店家來自 OpenStreetMap，本身沒有照片。設定這步之後，店家卡片會改用**該店在 Google 地圖上的照片**（第一張），並在照片右下角標示作者（Google 規定，可點開作者頁面）。沒設定也能正常使用：店家卡片依序退回 Google 街景（有設定第 5 步時）→ 類別圖示。

跟第 5 步不同：**這把金鑰只能放在伺服器端**（Vercel Function），不能加 `VITE_` 前綴，也不能直接用第 5 步那把（那把已經限制成只能打 Street View）。

1. Google Cloud Console → **APIs & Services → Library**，搜尋 **Places API (New)**，按 **Enable**（注意是 New，不是舊版 Places API）。
2. **Credentials → Create Credentials → API key**，建立一把新的金鑰：
   - **Application restrictions** 選 **None**（金鑰只在 Vercel 伺服器上使用，不會出現在網頁原始碼）
   - **API restrictions** 選 **Restrict key**，只勾 **Places API (New)**
3. 把金鑰加到環境變數 **`GOOGLE_PLACES_KEY`**（沒有 `VITE_` 前綴）：
   - Vercel → Project → Settings → **Environment Variables**
   - 本機開發：`frontend/.env.local`（`npm run dev` 時由 vite.config.ts 的本機 API 中介層讀取）
4. 建議在 **Billing → Budgets & alerts** 設預算警報，並在 **APIs & Services → Places API (New) → Quotas** 把每日請求數上限調低（例如每天 300 次），避免意外暴增。

**費用（2026-12 查詢 Google 官方價目表，實際以 Google 帳單頁為準）**：每張店家卡片 = 1 次 Text Search（含照片欄位屬 Pro SKU）＋ 1 次 Place Photo。Google 價目表上 Place Details Photos 每月有 1,000 次免費額度，之後每 1,000 次 7 美元；Text Search Pro 的免費額度與單價請到 [價目表](https://developers.google.com/maps/billing-and-pricing/pricing) 確認。程式只對「畫面上這張和下一張」卡片查照片，用量 ≈ 使用者實際看過的店家數。

安全設計：`/api/place-photo` 只接受**已登入使用者**（帶 Supabase access token）的請求；回應不快取（Google 條款禁止快取照片名稱）。程式碼在 [`frontend/api/place-photo.ts`](../frontend/api/place-photo.ts)、[`frontend/src/lib/googlePlacePhoto.ts`](../frontend/src/lib/googlePlacePhoto.ts)、[`frontend/src/hooks/useCardPhoto.ts`](../frontend/src/hooks/useCardPhoto.ts)。

**同一把 `GOOGLE_PLACES_KEY` 也用在滑卡頁的「附近店家與景點」**（`api/nearby-shops.ts`，Nearby Search：每次換位置／換地區送 3 個請求＝咖啡甜點、餐廳、景點各最多 20 筆，含完整地址與照片名稱；照片再由 `api/place-photo.ts?photo=` 換成網址）。計費為 Nearby Search Pro，每月 5,000 次免費、與 Text Search 分開算；約等於每月 1,600 次換地區。沒設定金鑰、沒登入或 Google 失敗時，自動退回 OpenStreetMap。

**同一把 `GOOGLE_PLACES_KEY` 也用在滑卡頁的「搜尋地區」**（`api/place-search.ts`，Text Search 查地名→座標）。不需要另外設定；沒設定金鑰時搜尋欄會顯示「搜尋地區功能尚未設定完成」。照片與搜尋共用 Text Search Pro 每月 5,000 次免費額度。

### Google 地點資料的條款限制（務必遵守）

依 [Google Places 政策](https://developers.google.com/maps/documentation/places/web-service/policies) 與 [服務條款第 15 節](https://cloud.google.com/maps-platform/terms/maps-service-terms)：

- **只有地點 ID 可以永久保存**；店名、地址不能存進資料庫，座標最多暫存 30 天。所以 `favorites`、`trips`、`trip_stops` 對 Google 地點只存 `place_id`（`google-…`），名稱、地址、座標留空，顯示時由 `api/place-details.ts` 查（Place Details Pro，每月 5,000 次免費，每個地點 ID 算一次）。
- **Google 地點不能畫在非 Google 地圖上**：行程地圖與月底拼圖地圖遇到 Google 地點時改用 Google 嵌入地圖（Maps Embed API，免費不限次數）；步行時間改用直線距離估算，不把 Google 座標送給第三方路線服務。
- **畫面要標示「Google Maps」**（英文、不可翻譯），已做成 `GoogleMapsAttribution` 元件。

**升級既有資料庫**：先在 SQL Editor 執行 `docs/supabase-google-places-compliance.sql` 第 1 段（加欄位），再部署前端；接著跑第 2 段預覽、第 3 段清理。

**嵌入地圖金鑰**：Google Cloud → 憑證 → 瀏覽器金鑰（可沿用街景那把）→「API 限制」加入 **Maps Embed API**，「應用程式限制」設 **HTTP 參照網址**：`https://puzzleme-swart.vercel.app/*`、`http://localhost:5173/*`。另開一把時填入 Vercel 環境變數 `VITE_GOOGLE_EMBED_KEY`。

## 6. 好友系統的地基：Supabase Auth 匿名登入（必做，好友功能的前提）

原本的登入只是把暱稱存在瀏覽器 `localStorage`，換裝置就是另一個人、任何人都能打一樣的暱稱冒充，沒辦法在這之上蓋好友、聊天這種需要「穩定指認出同一個人」的功能。現在改成呼叫 Supabase Auth 的**匿名登入**（`signInAnonymously`）：畫面上使用者體感完全不變（一樣只要打暱稱），但背後會拿到一個真正的帳號 `auth.uid()`，之後加好友、貼文按讚都能直接用它做權限判斷。

這一步只有一個地方要你去 Supabase Dashboard 點開關，其餘我都寫好了：

1. 到你的 Supabase 專案 → 左側選單 **Authentication → Sign In / Providers**，找到 **Anonymous**，打開 **Enable Anonymous Sign-ins**。
2. 左側選單 **SQL Editor**，重新貼上整份 [docs/supabase-schema.sql](supabase-schema.sql) 執行一次（新增了 `profiles` 表，其餘表用 `create table if not exists` / `drop policy if exists` 包過，重複執行不會出錯）。

做完這兩步，正式站重新整理後：新使用者打暱稱送出即可（背後自動建立匿名帳號），**先前只用舊版裝置 ID 登入過的使用者，這次會需要重新輸入一次暱稱**（帳號機制整個換掉了，這是一次性的，之後就會持續記住）。

程式碼在 [`frontend/src/hooks/useProfile.ts`](../frontend/src/hooks/useProfile.ts)（取代原本的 `useDeviceId`）。

## 7. 好友關係（加好友、接受邀請）

在第 6 步的帳號基礎上，新增了「好友代碼加好友」的完整功能：**好友**分頁現在會顯示自己的 6 碼代碼，輸入朋友的代碼即可送出邀請，對方在同一個分頁接受後就會出現在雙方的好友列表。用代碼而不是搜尋暱稱，是因為暱稱可能重複、也不想讓任何登入者能翻看所有人的暱稱清單。

只需要**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（新增了 `profiles.friend_code` 欄位和 `friendships` 表，一樣是重複執行也不會壞掉既有資料的寫法）。不用再動 Dashboard 的任何開關。

程式碼在 [`frontend/src/hooks/useFriends.ts`](../frontend/src/hooks/useFriends.ts)、[`frontend/src/components/FriendTrip.tsx`](../frontend/src/components/FriendTrip.tsx)。

**目前的範圍**：好友列表本身還沒接回行程貼文動態（「好友」分頁不會顯示好友發的貼文），純粹是加好友／管理好友關係。要接上「看得到好友動態」是下一步。

## 8. 帳號密碼登入＋個人資料上雲（重新登入後資料還在）

第 6 步的匿名帳號只要換瀏覽器、清資料、開無痕視窗就會變成另一個新帳號，個人資料頁的內容也只存在該瀏覽器的 `localStorage`，所以「重新登入」後資料都不見。現在改成：

- **登入畫面的「Gmail/Phone number + Password」就是帳號**。第一次登入會建立帳號（並留資一次），之後用同一組帳密登入（不管哪台裝置）都會回到同一個 `auth.uid()`；密碼打錯會提示。暱稱欄位只在第一次建立帳號時使用，之後以雲端上的暱稱為準。
- 帳號由 [`frontend/api/account.ts`](../frontend/api/account.ts)（取代原本的 `submit-lead.ts`）用 secret key 建立，設定 `email_confirm: true`，**不會寄驗證信**，所以 Supabase 的「Confirm email」開關不用動。電話號碼會換算成固定的內部 email（`phone-09xxxxxxxx@phone.puzzleme.local`），`0912-345-678`、`+886912345678` 都算同一支。
- **個人資料頁（頭像、名字、狀態、3 張貼文）改存 `profiles` 表**，圖片上傳到既有的 `trip-media` bucket 底下 `profiles/<uid>/`。首頁與發文視窗的「我的頭像」也統一用同一個頭像。
- 右上角 ⚙ 設定新增 **登出**，方便測試「登出 → 再登入 → 資料還在」。

你要做的只有一件事：**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（新增 `profiles.status`、`profiles.profile_posts` 兩個欄位，重複執行不會壞掉既有資料）。Vercel 環境變數沿用第 2 步的 `SUPABASE_SECRET_KEY`，不用新增。

**注意**：
- 先前用匿名帳號登入的試用者，在同一個瀏覽器仍可繼續使用，但匿名帳號沒有帳密，**登出後就找不回來**；請他們登出後用帳密重新登入一次（會是新帳號）。舊版存在 `localStorage` 的個人資料頁內容不會自動搬到雲端。
- `/api/account` 是 Vercel 伺服器端函式。`npm run dev` 會透過 `vite.config.ts` 的本機 API 中介層執行 `frontend/api/*.ts`（需要 `.env.local` 裡有對應的伺服器端金鑰），也可以用 `vercel dev` 或 Vercel 預覽部署測試。

程式碼在 [`frontend/src/hooks/useProfile.ts`](../frontend/src/hooks/useProfile.ts)、[`frontend/src/components/ProfilePage.tsx`](../frontend/src/components/ProfilePage.tsx)。

## 9. 登入後的「建立個人資料」頁

登入後，還沒填過所在地點的帳號會先看到「建立個人資料」頁（依 Figma 設計稿）：上傳大頭貼、輸入名字（預設帶入登入時的暱稱）、選擇所在地點（台灣 22 縣市＋海外），三項都填好按 **Done!** 才會進入 App。這個功能上線前就建立的帳號，下次登入也會看到一次。

你要做的：**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（新增 `profiles.location` 欄位）。

程式碼在 [`frontend/src/components/ProfileSetup.tsx`](../frontend/src/components/ProfileSetup.tsx)。

## 10. 編輯／刪除自己的貼文

打開自己發的貼文，右上角 ☰ 會出現「編輯貼文」（改文案、行程地點）和「刪除貼文」。別人的貼文、以及對不回作者的舊貼文不會出現這個選單。

你要做的：**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（新增 `trip_posts` 的 update／delete 權限，只允許 `author_id = auth.uid()` 的作者本人）。沒執行的話，按儲存或刪除會跳出「只能編輯／刪除自己發的貼文」的錯誤。

程式碼在 [`frontend/src/components/PostDetail.tsx`](../frontend/src/components/PostDetail.tsx)、[`frontend/src/hooks/usePosts.ts`](../frontend/src/hooks/usePosts.ts)。

## 11. 好友行程邀請

流程：在「收藏」點進一個景點 → 按「👥 邀請好友同行」→ 勾選好友 → 送出。被邀請的好友打開「好友」分頁，最上面會出現「行程邀請」，點進去就是邀請畫面（依 Figma 設計稿），按 **Join!** 加入、紅色 ✕ 婉拒。加入後右上角會出現他的頭像，發起人和已加入的人在「我的行程」都看得到。

你要做的：**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（新增 `trips`、`trip_members` 兩張表和權限）。

權限設計：行程只有發起人和被邀請的人看得到；只能邀請已經是好友的人；被邀請的人只能改自己的狀態。

「距離你 X km」需要瀏覽器允許定位，拒絕的話就不顯示。設計稿上的 SNS／TEL 目前景點資料裡沒有，所以先不顯示。

程式碼在 [`frontend/src/components/TripInvite.tsx`](../frontend/src/components/TripInvite.tsx)、[`frontend/src/hooks/useTrips.ts`](../frontend/src/hooks/useTrips.ts)。

## 12. 行程設定（公開範圍、人數上限、景點數上限、成員新增景點）

發起行程時（收藏 → 景點 → 👥 邀請好友同行）可以設定：

- **誰可以看到**：🔒 僅限好友（只有被邀請的好友看得到、能加入）或 🌏 公開（所有用戶在「好友」分頁的「公開行程」都看得到，可以直接 Join!）。公開行程可以不邀請任何好友。
- **人數上限**（含發起人，2～10 人）：邀請中＋已加入＋發起人不能超過上限，婉拒的人會讓出名額。
- **景點數上限**（含第一個景點，1～10 個）。
- **讓受邀者新增下一個景點**：開啟後，已加入的人可以在行程畫面按「＋ 新增下一個景點」，從自己的收藏挑景點加進去。發起人一律可以新增。

人數和景點上限在資料庫用 trigger 檢查，就算有人繞過前端也不會超過。

你要做的：**再重新執行一次** [docs/supabase-schema.sql](supabase-schema.sql)（trips 加 4 個設定欄位、新增 `trip_stops` 表、更新權限與 trigger）。舊的行程會套用預設值：僅限好友、4 人、3 個景點、不開放成員新增景點。

## 13. 忘記密碼（Gmail 帳號用重設密碼信）

登入頁的「忘記密碼？」會呼叫 Supabase 的 `resetPasswordForEmail` 寄出重設連結，使用者點連結回到網站後，會先看到「設定新密碼」畫面。程式在 `frontend/src/hooks/usePasswordRecovery.ts`。

**電話號碼註冊的帳號不能用**：電話帳號背後是收不到信的內部信箱（`phone-…@phone.puzzleme.local`），畫面會請使用者寫信聯絡。

上線前要在 Supabase Dashboard 做兩件事：

1. **設定自己的寄信伺服器（SMTP）**：Supabase 內建的寄信服務只會寄給「專案組織成員」的信箱，而且每小時只能寄 2 封，一般使用者會收不到信（錯誤碼 `email_address_not_authorized`）。
   - 位置：Authentication → Emails → SMTP Settings → 開啟 Custom SMTP
   - 用 Gmail 寄的話：Host `smtp.gmail.com`、Port `465`、Username 填寄件 Gmail、Password 填 Google 帳戶的「應用程式密碼」（需先開兩步驟驗證），Sender email 填同一個 Gmail
   - **Username 一定要填完整的 Gmail 地址**（例如 `xxx@gmail.com`），不是「Sender name」。填成 `PuzzleME` 這類名稱時 Gmail 會拒絕登入，重設密碼信與註冊驗證碼都會寄不出去（2026-12-21 曾發生）
   - 密碼只填在 Supabase Dashboard，**不要**寫進專案檔案
   - 設好之後也可以到 Authentication → Emails → Templates →「Reset Password」把信件內容改成中文
2. **允許重設連結回到網站**：Authentication → URL Configuration
   - Site URL：`https://puzzleme-swart.vercel.app`
   - Redirect URLs 加入 `https://puzzleme-swart.vercel.app/**` 與 `http://localhost:5173/**`（本機測試用）；結尾的 `/**` 讓有沒有斜線、任何路徑都比對得到
   - 改完要按頁面下方的 Save
   - 常見錯誤：點信裡的連結跑到 `localhost:3000`（打不開）＝ Site URL 還是預設值，或 Redirect URLs 沒比對到，Supabase 退回 Site URL
   - 信件範本裡的連結要用 `{{ .ConfirmationURL }}`，不要改成 `{{ .SiteURL }}`

參考：<https://supabase.com/docs/guides/auth/auth-smtp>、<https://supabase.com/docs/guides/auth/passwords>

## 14. 刪除帳號（設定 → 刪除帳號）

使用者在設定選單按「刪除帳號」，輸入「刪除帳號」確認後，前端呼叫 Vercel Function `api/delete-account.ts`。這支程式用 `SUPABASE_SECRET_KEY`（跟 `api/account.ts` 同一把，已經設定過，不用另外加）依序刪除：

1. 自己發的貼文（`trip_posts` 的作者欄位是 `on delete set null`，不先刪會變成匿名貼文留在首頁）
2. Storage `trip-media` 裡的貼文照片／影片，以及 `profiles/<uid>/` 底下的頭像與照片
3. `profile_leads` 留資紀錄（沒有 user_id，用聯絡方式換算出的登入 email 比對）
4. Supabase Auth 帳號：`profiles`、`friendships`、`trips`（連同成員與景點）、`trip_members`、`trip_stops`、`favorites` 都是 `on delete cascade`，資料庫會一起刪掉

帳號 id 只從登入 token 取得，不接受前端傳 id，所以不能刪別人的帳號。不需要另外跑 SQL。

限制：帳號密碼登入上線前發的舊貼文（`author_id` 是空值）對應不到帳號，刪除帳號時不會被刪，需要時請在 Supabase Table Editor 手動刪除。

## 15. Gmail 註冊驗證碼（2026-12-16 起，新帳號必填）

新帳號只能用 Gmail（或其他信箱）註冊，必須輸入寄到信箱的 6 位數驗證碼；電話號碼只能登入以前註冊的帳號。寄信沿用第 13 節設定的 Gmail SMTP。**以下設定要在部署新版前完成**，否則新註冊的人會收不到驗證碼。

1. **開啟信箱驗證**：Supabase → Authentication → Sign In / Providers → **Email** → 打開 **Confirm email** → Save。
2. **信件改成驗證碼**：Authentication → **Emails**（Email Templates）→ **Confirm sign up**：
   - Subject：`拼途 PuzzleME 註冊驗證碼`
   - Body（整段取代，**不要留連結**，否則別人可以直接點連結完成驗證）：
     ```html
     <h2>歡迎加入拼途 PuzzleME</h2>
     <p>你的註冊驗證碼是：</p>
     <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
     <p>請回到拼途輸入這 6 位數字完成註冊，驗證碼 1 小時內有效。</p>
     <p>如果你沒有註冊拼途，請忽略這封信。</p>
     ```
3. **寄信數量上限**（展覽前檢查）：Authentication → **Rate Limits** →「Rate limit for sending emails」。使用自訂 SMTP 時可以調整，展場多人同時註冊時建議調高；Gmail 本身也有每日寄信上限。

流程：按「登入／註冊」→ `/api/account` 以 secret key 建立**尚未驗證**的帳號（已存在就略過，電話號碼不建立）→ 前端 `supabase.auth.resend({ type: 'signup' })` 寄驗證碼 → `verifyOtp({ type: 'email' })` 驗證成功即登入。已註冊但沒輸入驗證碼的人，下次登入會自動重寄一封。

## 已知限制

- `trip_posts` 的新增權限對所有人開放（demo 階段的合理取捨），任何拿到 anon key 的人理論上都能塞資料進去。`profile_leads` 因為改走伺服器端 API，前端不再直接握有寫入權限，相對安全一些，`/api/account` 仍是公開端點，但新帳號必須通過信箱驗證碼才能登入（第 15 節）；未驗證的帳號可能殘留，需要時在 Authentication → Users 篩選未確認的帳號刪除。
