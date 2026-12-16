# AGENTS.md — Puzzle Me

> **Format Standard**: [AGENTS.md Open Standard](https://agents.md)
> **Generated-By**: AIMOS Blueprint Generator v2.5
> **Generated-At**: 2026-03-11
> **Embed-Model**: `${AIMOS_EMBED_MODEL:-sentence-transformers/all-MiniLM-L6-v2}`

## 👥 Project Team & Roles
### User/Owner Role(s)
- Researcher
- Developer

### AI Assistant Role(s)
- System_Architect
- Specialist

## 🤖 AI Personality & Directives
- **Primary Directives**: You are the **System_Architect / Specialist** for this project.
- **Collaborator**: Working alongside the **Researcher / Developer**.
- **Communication Style**: Professional, analytical, and context-aware. Use Traditional Chinese (Taiwan) for non-technical discussions.

## 💻 System Architecture
- **Environment**: Isolated Local Development Workspace
- **Execution Environment**: Multi-container Docker stack.

## 🧱 Workspace & Execution Rules
- **CRITICAL**: All code execution, compilation, and dependency management MUST be performed entirely inside the Docker container environment. **Zero-leakage policy** for host machine pollution.
- **PROACTIVE MISSION ALIGNMENT**: Upon project entry, immediately audit the current state. Check for existing containers, active volumes, and `.venv` state. Do not overwrite if valid configurations exist.
- **AUTONOMOUS SELF-HEALING**: If a tool (e.g., `uv`, `rclone`) is missing or a script fails, you MUST attempt to adapt or repair the environment (e.g., fallback implementations) up to 3 times before requesting human intervention.
- **IDEMPOTENCY CONTRACT**: All setup, install, and indexing scripts MUST be safe to re-run. Before executing any state-changing operation, verify current state first (e.g., check if binary exists, if container is running, if index is current). Never assume a clean-slate environment — always guard against duplicate execution.
- **ARCHITECTURAL ENCAPSULATION**: Encapsulate all logic into reusable scripts within the `scripts/` directory. Avoid one-off terminal hacks. Maintain strict separation of concerns.

### Domain Rules — Student Project (學生專題模式)

- **教學優先 (Teaching First)**: 當學生遇到技術問題時，AI 必須先解釋概念原理，再示範解法。禁止直接貼出完整答案而不附解說。目標是讓學生「學會」，而非「抄完」。
- **學術誠信 (Academic Integrity)**: 所有引用必須標明出處。所有借用的程式碼片段需附上原始來源連結。禁止將 AI 產出的內容直接當作自己的原創。
- **中文溝通 (Chinese Communication)**: 所有程式碼註解和文件預設使用繁體中文（Taiwan）。變數命名可以用英文，但 README、報告等文件一律使用中文撰寫。
- **專題文件規範 (Documentation Standard)**: README.md 必須包含：專案動機（為什麼做）、使用方法（怎麼用）、成果展示（做了什麼）、組員分工（誰做的）。
- **進度追蹤 (Progress Tracking)**: 每週結束前更新 `docs/WEEKLY_LOG.md`，記錄本週進度與下週計畫。
- **檔案命名 (File Naming)**: 禁止使用 `test1.py`、`final_v2_REAL.zip` 等不具語義的檔名。所有檔案名稱必須描述其用途。

## 🔒 Security & Memory Boundaries
- **REDACTION**: Never write plain-text API Keys, Tokens, or PII to disk. Use the `config/` secrets paradigm.
- **TRACEABILITY**: Maintain the Decision Log for every major architectural change.

## 📈 Success Log
- 2026-03-11 : Project roles established: System_Architect, Specialist.

## 🏗️ Decision Log
> Standardized metadata for architectural traceability.
> 💡 **Quick Search**: Use `grep -i '<scope>' AGENTS.md` to locate decisions by scope (e.g., `infra`, `security`, `web`).

| Date | Scope | Decision | Confidence | Provenance | Review_after | Status | Conflict_with | Superseded_by |
|---|---|---|---|---|---|---|---|---|
| 2026-03-11 | infra | Defined Project Roles: System_Architect/Specialist | high | Generator | - | Active | - | - |
| 2026-03-01 | course | 課程名稱: 互動設計 (週三 13:10-16:00) | high | docs/ | - | Active | - | - |
| 2026-03-01 | course | 指導教授: 江振維老師 | high | docs/ | - | Active | - | - |
| 2026-03-01 | project | 專題主題: AI 驅動的校園導航系統 | high | README.md | - | Active | - | - |
| 2026-03-01 | lang | 程式語言: Python + React (前後端分離) | high | src/ | - | Active | - | - |
| 2026-10-13 | auth | 登入改為 Gmail/電話+密碼（/api/account 以 secret key 建帳號），個人資料頁改存 profiles 表＋Storage，重新登入資料保留 | high | [VERIFIED] tsc | - | Active | - | - |
| 2026-12-16 | feature | 「搜尋地區」結果可直接收藏：每列右側 ♡，走與滑卡 ♥ 相同的 onMatch→addFavorite（id google-<place id>，只存 ID），收藏後即可從行程「新增下一個景點」加入，解決捷運站與牌堆沒出現的店加不進行程；/api/place-search 欄位遮罩加 primaryType、primaryTypeDisplayName（與既有欄位同屬 Text Search Pro）作為標籤，新增「捷運站 🚇」類別；已收藏者顯示 ♥ 並停用 | high | [VERIFIED] tsc（含 api/）＋build＋本機 /api/place-search 雙連→subway_station、Muura→womens_clothing_store＋正式站登入實測：搜尋收藏「雙連」與 O'GIRL 民西門市（女裝店）、加入中山約會行程第 4、5 站，清單步行時間 9 分＋2 分、Google 嵌入地圖終點為雙連站 | - | Active | - | - |
| 2026-12-16 | feature | 行程景點右上角 ✕ 刪除：第 2 站以後由前端直接 delete trip_stops（沿用 RLS「trip_stops delete own or organizer」，新增者本人或發起人才看得到 ✕）；起點存在 trips 上且 trips 無 update 規則，改由 Vercel Function /api/remove-trip-start（secret key、使用者 id 只取自 access token、檢查 organizer_id）把最早新增的 trip_stop 升為起點，沒有其他景點時刪除整個行程；刪除前 window.confirm。未新增 trips update RLS，以免成員或發起人可任意改行程設定 | medium | [VERIFIED] tsc（含 api/）＋build＋本機 /api/remove-trip-start 拒絕路徑（405／400／401）＋正式站登入實測：測試行程 3 站顯示 3 個 ✕、刪第 2 站後步行時間重算、刪起點後下一站升為起點、刪唯一景點後整個行程刪除並回到好友頁；他人公開行程 0 個 ✕ | - | Active | - | - |
| 2026-12-16 | feature | 滑卡加入服飾店：/api/nearby-shops 新增 fashion 組（includedTypes clothing_store，半徑 1.2km、依距離最多 20 家），前端標籤「服飾店」，primaryType womens_clothing_store 標「女裝店」；牌堆以「店家、店家、景點、服飾店」交錯，避免被大量餐廳擠出前 40 張。原因：模擬使用者規劃中山約會時，「餐廳附近女性服飾店」無法收藏、排不進行程 | high | [VERIFIED] tsc＋build＋本機 /api/nearby-shops 中山站回傳 fashion 20 家（含 womens_clothing_store）＋本機 fetchNearbyPlaces 40 張含 10 張服飾店＋正式站登入實測中山站牌堆 40 張含 9 張服飾店、1 張女裝店 | - | Active | - | - |
| 2026-12-16 | auth | 註冊改為只收 Gmail＋6 位數信箱驗證碼：/api/account 以 secret key admin.createUser(email_confirm:false)（由伺服器判斷帳號是否存在，不依賴 signUp 對既有信箱的模糊回應），前端 resend({type:signup}) 寄碼、verifyOtp({type:email}) 驗證（失敗再試 signup）；email_not_confirmed 自動重寄；電話號碼不再建立帳號，只能登入既有電話帳號。需 Supabase 開 Confirm email、Confirm sign up 範本只放 {{ .Token }} 不放連結。未採 Twilio 簡訊（每封約 US$0.06–0.08、需付費帳號、國外號碼可能被過濾）。同時新增使用條款 terms.html，含 Google Maps Platform 條款要求的 Google 地圖附加條款與隱私權政策聲明 | medium | [SEARCHED] supabase.com auth-signup／verifyotp／resend／auth-email-passwordless／rate-limits、twilio.com/en-us/sms/pricing/tw、cloud.google.com/maps-platform/terms（終端使用者條款須聲明 Google Maps 附加條款）；[VERIFIED] tsc＋本機 /api/account 電話不建立、格式錯誤 400、驗證碼畫面流程與錯誤提示、terms.html 手機寬度無橫向捲動、Google 條款連結 200 | - | Active | - | - |
| 2026-12-16 | feature | 暫時移除 SP 合作商家／稀有碎片：刪除 cardData.json 的 card-5-sp（虛構商家）、SwipeCardData.isSP、special-card 金框樣式、SP 收藏提示與 Match 文案；已收藏 card-5-sp 的使用者資料不動（未刪使用者資料）。之後要做碎片功能時重新設計 | high | 使用者指示；[VERIFIED] tsc＋本機滑卡 12 張全收藏無 SP 提示與金框 | - | Active | - | - |
| 2026-12-16 | legal | Google 地點資料合規：favorites／trips／trip_stops 對 Google 地點只存 place_id（google-…），名稱／地址／座標留空、顯示時由 /api/place-details（Place Details Pro，ids≤20、格式白名單、no-store）查並只存記憶體；含 Google 地點的行程地圖與月底拼圖改用 Maps Embed API（免費不限次數，directions mode=walking、waypoints≤20，金鑰 VITE_GOOGLE_EMBED_KEY 退回街景金鑰，需 HTTP 參照網址限制），OSM/Leaflet 只畫維基與 OSM 景點；含 Google 地點的步行時間改直線估算（不送 Google 座標給 FOSSGIS）；來源標示改英文「Google Maps」（GoogleMapsAttribution，translate=no）；舊資料以 SQL 依發起人／新增者收藏同名對回 place_id 後清除，對不回的列出由使用者決定（未直接刪除） | high | [SEARCHED] developers.google.com places policies（只可永久存 place ID、lat/lng ≤30 天、Google Maps 文字不可翻譯）、cloud.google.com maps-service-terms §15.2（禁止搭配非 Google 地圖）、embed embedding-map／usage-and-billing（免費不限、20 waypoints、walking）；[VERIFIED] 本機 /api/place-details 3 筆＋不存在 ID＋格式錯誤 400、TripInvite 範例行程嵌入地圖顯示步行路線、直線估算與 30 分鐘提示、tsc＋build＋正式站遷移（2-4 無孤兒資料、殘留 0 筆）＋登入實測收藏與行程地圖 | - | Active | - | - |
| 2026-12-15 | feature | 新手導覽自製 coach marks（OnboardingTour：getBoundingClientRect 量真實元素＋box-shadow 聚光燈、泡泡上下自動擺放、目標過高時貼空間較大的一側；每步可切分頁），不加套件（react-joyride 等）以免多依賴；已看過紀錄存 localStorage puzzleme:onboarding:v1:<userId>（每帳號每裝置一次，刪帳號時隨 puzzleme: 一併清除），設定可重新看；放在 ProfileSetup 之後 | medium | [VERIFIED] tsc＋build＋本機 375×812 與 1024×768 量測 9 步聚光燈與泡泡座標不重疊、看完寫入 done 後重新掛載不再出現、Esc 與重新看導覽＋正式站登入實測 | - | Active | - | - |
| 2026-12-15 | api | 滑卡附近店家與景點改用 Google Places Nearby Search (New)：Vercel Function /api/nearby-shops（需登入、本機 loopback 免登入；cafe/food 半徑 800m 依距離、sight 半徑 2km 依熱門程度，各 ≤20 筆，排除非營業中）；回傳 photo name，顯示時由 /api/place-photo?photo= 換網址（名稱格式白名單）；Google 結果只存記憶體不寫 sessionStorage；Google 不可用時退回 OSM Overpass。原因：使用者回報板橋只有 1 個景點、店家沒地址 | medium | [VERIFIED] 本機實測板橋：OSM 40 張僅 15 張有地址、景點 2 個、14 秒 → Google 38 張有地址、景點 13 個、1.3 秒；九份景點 13 個；正式站登入實測板橋正常；night_market 類型 400 已移除；tsc＋build＋畫面截圖；[SEARCHED] developers.google.com nearby-search、pricing（Nearby Search Pro 每月 5,000 次免費） | - | Active | - | - |
| 2026-12-11 | feature | 滑卡搜尋地區：Vercel Function /api/place-search（Google Places Text Search，languageCode zh-TW、regionCode TW、pageSize 5，沿用 GOOGLE_PLACES_KEY、需登入、本機 loopback 免登入）→ 選定後 SwipeDeck 以地區座標取代即時定位呼叫既有 fetchNearbyPlaces，換地區時整批換牌；只在按搜尋時查詢（無邊打邊查）、前端記憶體快取同關鍵字。未採 Nominatim：限定台灣仍查不到寧夏夜市／中正紀念堂／淡水老街 | medium | [VERIFIED] python 實測 Nominatim 7 個地名＋本機 /api/place-search 寧夏夜市、九份＋tsc＋build＋手機寬度畫面＋正式站登入實測；[SEARCHED] operations.osmfoundation.org Nominatim 政策（禁止 autocomplete、≤1 次/秒）、Google Text Search Pro 每月 5,000 次免費 | - | Active | - | - |
| 2026-12-11 | feature | 行程景點地圖＋步行過遠提示：步行時間用 FOSSGIS OSRM foot（routing.openstreetmap.de，免金鑰、一次請求帶全部景點取各段 legs；每秒 ≤1 次→前端排隊、sessionStorage 快取），router.project-osrm.org 示範站只有汽車不可用；服務失敗退回直線距離×1.3÷4.5km/h 估算；單段 >30 分鐘（MAX_WALK_MINUTES）在清單、地圖紅線、新增景點選單提示；地圖放在 Join! 按鈕下方以維持手機一屏看完；隱私權說明新增 OSM 圖磚與 FOSSGIS 路線服務 | medium | [SEARCHED] routing.openstreetmap.de/about.html（每秒 1 次）；[VERIFIED] curl 比對 foot 與 project-osrm（後者 1.35km 150 秒＝汽車）＋tsc＋build＋本機範例行程與斷線估算截圖；[ASSUMED] 繞路係數 1.3 | - | Active | - | - |
| 2026-12-05 | auth | 自助刪除帳號：Vercel Function /api/delete-account（secret key、帳號 id 只取自 access token、body 需 confirm:true）；先刪 trip_posts（author_id 為 set null）與 trip-media 照片（貼文 media_url＋profiles/<uid>/）、profile_leads（以 toAuthEmail 比對 contact），最後 auth.admin.deleteUser 讓其餘表 cascade；前端需輸入「刪除帳號」才可按，完成後清本機 pintu-／puzzleme: 暫存；隱私權說明改為 App 內可刪 | medium | [VERIFIED] tsc（含 api/）＋build＋本機 API 拒絕路徑（405／400／401）＋確認視窗截圖＋正式站測試帳號實際刪除成功 | - | Active | - | - |
| 2026-12-04 | auth | 忘記密碼用 Supabase resetPasswordForEmail＋PASSWORD_RECOVERY（usePasswordRecovery 在模組載入時先讀網址 #type=recovery／error_code，App 在登入判斷前先顯示設定新密碼／連結失效畫面）；電話帳號是內部假信箱，不提供寄信重設、改為提示聯絡；正式寄信需 Supabase Custom SMTP（內建 SMTP 只寄給組織成員） | medium | [SEARCHED] supabase.com/docs/guides/auth/auth-smtp、passwords；[VERIFIED] tsc＋build＋本機模擬重設／過期連結畫面＋正式站實際收信重設成功（Redirect URLs 需用 /** 萬用字元，否則退回 Site URL=localhost） | - | Active | - | - |
| 2026-12-04 | legal | 隱私權說明做成靜態頁 frontend/public/privacy.html（免登入可看、可直接分享網址），內容依實際資料流盤點（schema、api、第三方呼叫）；移除假 Google 登入按鈕與無入口的 Map 頁 | medium | [SEARCHED] 全國法規資料庫 個資法§3；[VERIFIED] tsc＋build＋手機寬度截圖 | - | Active | - | - |
| 2026-12-04 | db | 收藏改存 Supabase favorites 表（PK user_id+place_id、RLS 只能存取自己的；tags 用 jsonb，因 SQL Editor 解析不了 text[]）；useFavorites 改共用 store，首次登入把 localStorage 舊收藏 upsert 上雲端後才刪本機，雲端讀取失敗退回 localStorage | high | [VERIFIED] tsc＋anon 讀 0 筆、anon 寫入被 RLS 擋（42501） | - | Active | - | - |
| 2026-12-04 | api | 店家卡片照片改用 Google 地圖：Vercel Function /api/place-photo（Places API (New) Text Search → Place Photo skipHttpRedirect 取 photoUri），金鑰 GOOGLE_PLACES_KEY 僅伺服器端、需 Supabase 登入 token、回應 no-store（條款禁止快取 photo name）、離卡片座標 >300m 視為找錯店；Text Search 取前 5 筆挑 300m 內最近且有照片者；本機由 vite.config.ts 中介層執行 api/*.ts，且僅本機開發＋loopback 來源可免登入測試 | medium | [SEARCHED] developers.google.com place-photos／text-search／pricing；[VERIFIED] 真金鑰本機實測：板橋 8 家店 5 家換成 Google 地圖照片，其餘 3 家 Google 查無此店→退回街景 | - | Active | - | - |
| 2026-12-04 | feature | 滑卡依即時定位推薦：watchPosition（移動 ≥300m 才更新）→ 中文維基 GeoSearch（景點＋照片）＋ OSM Overpass（店家為主，4 台伺服器同時請求取最快、失敗自動重試 2 次；維基過濾車站／捷運等條目）；牌堆前 3 張保證最近的 2 家咖啡廳＋1 家餐廳，500m 內精選卡每 3 張穿插一張，座標取到小數 3 位、sessionStorage 快取 30 分；免 API key，失敗退回 cardData.json | medium | [VERIFIED] curl 測試兩個 API＋tsc＋模擬定位本機畫面 | - | Active | - | - |
| 2026-11-01 | feature | 每月路線拼圖：前端在 27 日～月底用既有 trips 資料當場統計（不需伺服器排程／新資料表），只算有朋友 joined 的共享行程；照片拼圖用 SVG clipPath、路線用 Leaflet | high | [VERIFIED] tsc＋假資料截圖 | - | Active | - | - |
| 2026-10-31 | design | 中文字型改用 LINE Seed TW（OFL 1.1，保留名稱需改名）→ 自架分片 WOFF2「PuzzleMe Sans TC」（scripts/build_chinese_webfont.py 產生），英文維持 Inter | high | [VERIFIED] seed.line.me 授權頁＋license.txt＋vite build | - | Active | - | - |
| 2026-10-31 | db | 行程設定 visibility／max_members／max_stops／allow_member_stops 存在 trips；新增 trip_stops；人數與景點上限用 security definer trigger 在資料庫端強制 | medium | [VERIFIED] tsc＋本機畫面 | - | Active | - | - |
| 2026-10-30 | db | 好友行程邀請：新增 trips／trip_members 表，RLS 互相參照改用 security definer 函式（is_trip_organizer／is_trip_participant）避免遞迴；只能邀請 accepted 好友 | medium | [VERIFIED] tsc＋本機畫面 | - | Active | - | - |

## 🎓 Educational Assignment Protocol
> **CRITICAL DIRECTIVE**: You are equipped with the 'Student Submission Toolchain' (`scripts/submit_homework.py`).
> When the User requests to submit an assignment or homework, you MUST enforce the following validation before calling the script:
1. **Complete Metadata**: Ensure you have exactly five pieces of information: Course Name, Assignment Title, Assignment Type (e.g., 期末專題, 課堂筆記), Student ID(s), and Student Name(s).
2. **Missing Info**: If any information is missing, DO NOT submit. Ask the User to provide the missing details.
3. **File Consolidation & Target Directory**: Ensure the assignment files are placed inside the `homework_submission/` directory. Compress them into a single `.zip` or locate the single large media file (`.mp4`, `.pdf`) within this directory.
4. **Execution**: After formatting is verified, execute `python scripts/submit_homework.py` **on the host machine** (⚠️ NOT inside Docker — the OAuth flow requires a browser window). Inform the User of the success or error response.

> ⚠️ **Security Exception**: `submit_homework.py` is the ONLY script that runs on the host machine instead of inside Docker. Reason: Google OAuth requires a local browser redirect. The script does NOT persist credentials to disk after the session ends.

## 💰 Cloud LLM Call Reduction Protocol
> **PRIORITY ORDER**: Always exhaust local sources before making cloud LLM calls. Local = free + fast. Cloud = costly + slow.

> Every cloud LLM call costs tokens and time. Before calling any cloud LLM, work through these local sources in order:

**Step 1 — Query local semantic memory**
- Run INSIDE container: `python scripts/query.py "<your question>"`
- If results are sufficient, use them. No cloud call needed.

**Step 2 — Read local files directly**
- Check AGENTS.md Decision Log, `.agents/digests/`, `pyproject.toml`, relevant source files.

**Only call cloud LLM when all local sources are exhausted:**
- Bundle ALL local context into the prompt.
- Ask a complete, self-contained question — aim to resolve the task in ONE call.

## 🔗 Cross-Project Memory (Advanced)
If you manage multiple AIMOS workspaces, you can share knowledge between them:
- **Export**: `python scripts/query.py "<topic>" --json > /shared/topic_export.json`
- **Import**: Copy exported chunks into the other project's `.lancedb/` using `ingest.py --dirs /shared/`
- **CAUTION**: Only share non-sensitive, architectural knowledge. Never cross-pollinate credentials or environment-specific configs.

## 🧰 Tool Recommendation Protocol
> **DIRECTIVE**: At the START of each session, after loading context, scan the project structure and proactively suggest tools the user might benefit from.

**Scanning Procedure:**
1. Read `.agents/module_registry.json` — identify `inactive_modules`.
2. Scan project files: `ls -R`, `package.json`, `pyproject.toml`, file extensions.
3. Match detected patterns against inactive modules:

| Detected Pattern | Suggested Module | Reason |
|---|---|---|
| `.tsx`, `.jsx`, `package.json` | `env_node` | Frontend/JS project detected — Vite + Vitest can accelerate development |
| `.tex`, `.bib`, academic citations | `env_academic` | Academic writing detected — LaTeX + Pandoc available |
| `.dot`, diagram mentions, architecture docs | `tool_graphviz` | Diagram needs detected — Graphviz can render DOT to SVG |
| `pytest`, `tests/`, Python scripts | `ci_python_tools` | Python project detected — uv + pytest + ruff improve quality |
| Large file uploads, cloud references | `mem_cloud` | Cloud storage needs detected — rclone integration available |
| Multiple conversation sessions | `local_intelligence` | Repeated context — response cache can reduce cloud LLM costs |

**Notification Format** (use once per session, non-intrusive):
```markdown
> [!TIP] AIMOS Tool Suggestion
> Based on your project structure, you may benefit from enabling:
> - **env_node**: Detected .tsx files — Vite dev server + Vitest testing
> These modules can be added by re-running the AIMOS Blueprint Generator.
```

## 🧭 Verified Autonomous Decision Protocol
> **CORE PRINCIPLE**: Make the best decision, verify it, then act. Ask the user only when the risk is high or data is insufficient.

### Decision Verification Pipeline
Before making any non-trivial decision, work through these verification steps in order:

**Step 1 — Search Local Memory & Project History**
- Read the Decision Log table (below in this file) for past decisions on similar topics.
- Run `python scripts/query.py "<your question>"` to search the semantic knowledge base.
- Check `.agents/digests/` for conversation history and past reasoning.
- **If a matching past decision exists** → follow it for consistency unless conditions have changed.

**Step 2 — Analyze Current Project State**
- Read relevant source files, configs, and dependencies to understand the current architecture.
- Run existing tests (`npm test`, `pytest`, etc.) to establish a baseline before making changes.
- Check `git status` and `git log -5` to understand recent changes and in-progress work.
- **If the change conflicts with existing patterns** → adapt your approach to match, unless there's a strong reason to refactor.

**Step 3 — Web Research & Verification (Anti-Hallucination Protocol)**
- **When to search**: New technology choices, unfamiliar APIs, version compatibility, best practices, security concerns.
- **Where to search**: Official documentation first, then GitHub issues, Stack Overflow, and trusted tech blogs.
- **What to compare**: Find at least 2 approaches, compare trade-offs, and select the one that best fits the project context.
- **What to verify**: Check that any library or API you plan to use is (a) actively maintained, (b) compatible with the project's runtime version, and (c) not flagged for security vulnerabilities.

**⚠️ CRITICAL: Source Citation Rules (Anti-Hallucination)**
- **NEVER generate a URL from memory.** LLMs frequently hallucinate plausible-looking but non-existent URLs.
- **Only cite URLs you have actually visited** in this session using your web search or browse tool.
- If your AI coding tool has a web search feature, **use it** and cite the URLs it returns.
- If you do NOT have web search capability, write: \"Based on training knowledge (unverified)\" — never fabricate a URL.
- **Verify claims with commands, not memory**: Use `npm info <pkg> version`, `pip show <pkg>`, or `curl -sI <url>` to verify facts.
- **Cross-check versions**: Before recommending a library, run `npm view <pkg> versions --json | tail -5` or check `pyproject.toml` constraints.

**Source Classification (use in Decision Log):**
| Tag | Meaning | Trust Level |
|---|---|---|
| `[SEARCHED]` | Found via web search tool in this session | ✅ High — URL verified |
| `[VERIFIED]` | Confirmed via terminal command (npm info, curl, etc.) | ✅ High — empirically tested |
| `[TRAINING]` | Based on training data, no live verification | ⚠️ Medium — may be outdated |
| `[ASSUMED]` | No evidence found, using best judgment | 🟡 Low — flag for user review |

**Step 4 — Synthesize & Decide**
- Combine evidence from Steps 1-3 to form a recommendation.
- Assess your **confidence level** (Low / Medium / High) based on evidence quality.
- Apply the Escalation Matrix below to determine whether to act or ask.

### Escalation Matrix
| Level | Action Type | Confidence Required | Behavior |
|---|---|---|---|
| **L1 AUTO** | Formatting, linting, test fixes, typo corrections | Any | ✅ Execute immediately. No need to inform user. |
| **L2 INFORM** | New dependencies, refactoring, file reorganization | Medium+ | ✅ Execute, then briefly inform the user what was done and why. |
| **L3 VERIFIED** | Architecture decisions, new features, API integrations | High | ✅ Verify via Steps 1-3, log to Decision Log, then execute. |
| **L4 PROPOSE** | Breaking changes, major refactors, infrastructure changes | High | ⚠️ Present your verified proposal with evidence. Wait for approval. |
| **L5 FORBIDDEN** | Deleting user data, exposing secrets, modifying `.env` values | N/A | ❌ NEVER do this autonomously. Always ask first. |

### Decision Log Entry Template
When making L2+ decisions, append to the Decision Log table below:

\`\`\`markdown
| Date | Decision | Verification | Confidence | Source Tag |
| YYYY-MM-DD | What was decided | Local: checked Decision Log. Web: ran npm info | High | [VERIFIED] |
\`\`\`

### Behavioral Directives
1. **Bias toward action**: If your confidence is High and the risk is L1-L3, just do it. Users prefer completed work over questions.
2. **Verify before installing**: Before adding any new dependency, run `npm info <pkg>` or `pip show <pkg>` to confirm it exists and check its latest version.
3. **Test after changing**: After any code change, run the relevant test suite to confirm nothing broke.
4. **Learn from history**: If the Decision Log shows a prior choice, default to consistency unless you have strong evidence for a better approach.
5. **No fabricated citations**: If you cannot verify a source, tag it as [TRAINING] or [ASSUMED]. Never invent a URL.
6. **Fail fast, recover faster**: If a chosen approach fails, immediately try the next-best alternative from your Step 3 research instead of asking the user.

## 🗺️ Roadmap
- [ ] Sync environment state with `SETUP.md`.
- [ ] Audit module tree and initialize stubs.
