import { motion, useAnimationControls } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import cardDataRaw from '../assets/cardData.json';
import { useCardPhoto } from '../hooks/useCardPhoto';
import { useUserLocation } from '../hooks/useUserLocation';
import { fetchNearbyPlaces, formatDistance, type NearbyResult } from '../lib/nearbyPlaces';
import type { PlaceSearchResult } from '../lib/placeSearch';
import AreaSearch from './AreaSearch';
// @ts-ignore
import * as turf from '@turf/turf';

export interface SwipeCardData {
  id: string;
  title: string;
  description: string;
  lat: number;
  lng: number;
  image: string;
  photoCredit?: string;
  address?: string;
  tags?: string[];
  isSP?: boolean;
  /** 距離使用者目前位置（公尺），有定位時才有 */
  distance?: number;
  /** 卡片資料來源：策展（cardData.json）／維基百科／OpenStreetMap／Google 地圖 */
  source?: 'curated' | 'wikipedia' | 'osm' | 'google';
  /** Google 地圖店家：照片名稱（顯示時才換成圖片網址）、作者標示、Google 地圖連結 */
  googlePhotoName?: string;
  googlePhotoAuthor?: string;
  googlePhotoAuthorUri?: string;
  mapsUri?: string;
}

/** 精選卡片離使用者在這個距離（公尺）內，就排在附近推薦最前面；太遠會把真正就在旁邊的店家擠到後面 */
const CURATED_NEARBY_METERS = 500;

function loadCuratedCards(): SwipeCardData[] {
  return (cardDataRaw.cards as SwipeCardData[]).map((card) => ({
    ...card,
    isSP: card.isSP || false,
    source: 'curated' as const,
  }));
}

const CAFE_TAGS = ['咖啡廳'];
const FOOD_TAGS = ['餐廳', '小吃', '美食廣場'];
/** 前幾張一定要有的店家數：最近的咖啡廳 2 家＋餐廳 1 家（附近有的話） */
const FRONT_CAFES = 2;
const FRONT_RESTAURANTS = 1;
/** 附近的精選卡每隔幾張穿插一張 */
const CURATED_EVERY = 3;

const hasTag = (c: SwipeCardData, list: string[]) => Boolean(c.tags?.some((t) => list.includes(t)));
const byDistance = (a: SwipeCardData, b: SwipeCardData) => (a.distance ?? Infinity) - (b.distance ?? Infinity);

/**
 * 組出附近推薦牌堆：
 * 1. 最前面放「最近的 2 家咖啡廳＋1 家餐廳」（依距離排），確保一打開就看得到吃喝的地方；
 * 2. 其餘照 nearbyPlaces 的順序（店家、店家、景點…），附近的精選卡每 3 張穿插一張，
 *    不會一次全部擋在前面。
 */
function buildNearbyDeck(curated: SwipeCardData[], fetched: SwipeCardData[]): SwipeCardData[] {
  const pool = [...curated, ...fetched].sort(byDistance);
  const picks = [
    ...pool.filter((c) => hasTag(c, CAFE_TAGS)).slice(0, FRONT_CAFES),
    ...pool.filter((c) => hasTag(c, FOOD_TAGS) && !hasTag(c, CAFE_TAGS)).slice(0, FRONT_RESTAURANTS),
  ].sort(byDistance);
  const picked = new Set(picks.map((c) => c.id));

  const restCurated = curated.filter((c) => !picked.has(c.id));
  const rest: SwipeCardData[] = [];
  let ci = 0;
  fetched
    .filter((c) => !picked.has(c.id))
    .forEach((c, i) => {
      if (i % CURATED_EVERY === CURATED_EVERY - 1 && ci < restCurated.length) rest.push(restCurated[ci++]);
      rest.push(c);
    });
  rest.push(...restCurated.slice(ci));
  return [...picks, ...rest];
}

/** 滑卡動作：收藏（加入收藏與地圖）或略過 */
type SwipeAction = 'save' | 'skip';

/**
 * 收藏的滑動方向：-1 = 往左滑收藏、往右滑略過。
 * 配合卡片下方按鈕位置（♥ 在左、✕ 在右），讓手勢和按鈕方向一致。
 */
const SAVE_DIRECTION = -1;

interface SwipeDeckProps {
  onMatch: (card: SwipeCardData) => void;
}

function SwipeDeck({ onMatch }: SwipeDeckProps) {
  const [deck, setDeck] = useState<SwipeCardData[]>([]);
  const [lastAction, setLastAction] = useState<string>('');

  // 主卡片是「同一個」DOM 節點，靠 controls 播放離場動畫後直接換內容，
  // 不做掛載／卸載，因此不會有離場節點殘留在 DOM 裡。
  const controls = useAnimationControls();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const swipeTimer = useRef<number | undefined>(undefined);

  // 卸載時清掉尚未觸發的換卡計時器
  useEffect(() => () => window.clearTimeout(swipeTimer.current), []);

  // 已經滑過的卡片 id：位置更新、重新產生牌堆時不要再出現
  const swipedRef = useRef<Set<string>>(new Set());

  // 即時定位 → 附近推薦
  const { location, status: locStatus, relocate } = useUserLocation();
  const [nearbyState, setNearbyState] = useState<'idle' | 'loading' | 'ready' | 'empty' | 'failed'>('idle');
  const [nearbyCount, setNearbyCount] = useState(0);
  const [sources, setSources] = useState<NearbyResult['sources']>([]);

  // 搜尋地區：選了地區就改用那裡的座標推薦，不再跟著使用者移動；清除後回到即時定位
  const [area, setArea] = useState<PlaceSearchResult | null>(null);
  const center = useMemo(() => (area ? { lat: area.lat, lng: area.lng } : location), [area, location]);
  /** 剛換地區：牌堆整批換掉（包含正在看的那張），不保留上一個地區的卡 */
  const replaceAllRef = useRef(false);
  const changeArea = (next: PlaceSearchResult | null) => {
    replaceAllRef.current = true;
    setArea(next);
  };

  // 初始化卡片資料：還沒拿到定位前，先顯示精選卡片（隨機順序），不讓畫面空著等
  useEffect(() => {
    const shuffled = loadCuratedCards().sort(() => Math.random() - 0.5);
    setDeck(shuffled);
    setLastAction('準備好開始滑卡了！');
  }, []);

  // 拿到（或移動後更新）位置時，抓附近景點與店家，換掉牌堆中「還沒滑到」的卡片
  useEffect(() => {
    if (!center) {
      // 清除搜尋地區、但沒有定位權限：回到精選卡片
      if (replaceAllRef.current) {
        replaceAllRef.current = false;
        setDeck(loadCuratedCards().filter((c) => !swipedRef.current.has(c.id)));
        setNearbyState('idle');
        setLastAction('已回到精選景點');
      }
      return;
    }
    const controller = new AbortController();
    setNearbyState('loading');

    const apply = ({ cards: fetched, sources: ok }: NearbyResult, final: boolean) => {
        // 附近的精選卡片（例如人在大稻埕）也一起推薦
        const curatedNearby = loadCuratedCards()
          .map((c) => ({
            ...c,
            distance: turf.distance(turf.point([center.lng, center.lat]), turf.point([c.lng, c.lat]), {
              units: 'meters',
            }) as number,
          }))
          .filter((c) => c.distance <= CURATED_NEARBY_METERS)
          .sort((a, b) => a.distance - b.distance);

        const curatedTitles = new Set(curatedNearby.map((c) => c.title));
        const notSwiped = (c: SwipeCardData) => !swipedRef.current.has(c.id);
        const merged = buildNearbyDeck(
          curatedNearby.filter(notSwiped),
          fetched.filter((c) => !curatedTitles.has(c.title)).filter(notSwiped),
        );

        setSources(ok);
        if (merged.length === 0) {
          if (final) setNearbyState(ok.length === 0 ? 'failed' : 'empty');
          return;
        }
        setNearbyCount(merged.length);
        if (final) setNearbyState('ready');
        // 正在看的「附近推薦」卡保留（避免看到一半突然被換掉），後面整批換成新的推薦。
        // 定位完成前顯示的預設精選卡（沒有 distance）跟使用者所在地無關，直接換掉。
        // 例外：滑卡動畫進行中一定要保留 top，因為 commitSwipe 稍後會用 slice(1) 把它移掉。
        setDeck((prev) => {
          const top = prev[0];
          if (!top || ((top.distance == null || replaceAllRef.current) && !busyRef.current)) return merged;
          return [top, ...merged.filter((c) => c.id !== top.id)];
        });
        if (final) replaceAllRef.current = false;
        setLastAction(area ? `🔍 已換成「${area.name}」附近的景點與店家` : '📍 已換成你附近的景點與店家');
    };

    fetchNearbyPlaces(center.lat, center.lng, controller.signal, (partial) => apply(partial, false))
      .then((result) => apply(result, true))
      .catch(() => {
        if (!controller.signal.aborted) setNearbyState('failed');
      });

    return () => controller.abort();
    // area 只用來顯示文字，座標已經包含在 center 裡
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center]);

  const topCard = deck[0];
  const nextCard = deck[1];
  const totalCards = deck.length;

  // 有設定 VITE_GOOGLE_STREETVIEW_KEY 時，會非同步換成該座標的真實 Google 街景；
  // 沒設定或該點沒有街景涵蓋，就維持 cardData.json 裡策展好的照片。
  const topPhoto = useCardPhoto(topCard);
  const bgPhoto = useCardPhoto(nextCard);

  // 真正把卡片處理掉（不含動畫）
  const commitSwipe = (card: SwipeCardData, action: SwipeAction) => {
    swipedRef.current.add(card.id);
    if (action === 'save') {
      onMatch(card);
      setLastAction(card.isSP ? `✨ 稀有 SP！${card.title} 已加入行程！` : `✅ Match: ${card.title}`);
    } else {
      setLastAction(`❌ Discard: ${card.title}`);
    }
    setDeck((prev) => prev.slice(1));
  };

  // 播放離場動畫，並在固定時間後換卡 + 復位。
  // 不 await 動畫 Promise：即使動畫驅動被瀏覽器背景節流，換卡邏輯仍會如期完成。
  const SWIPE_MS = 270;
  const flyOut = (action: SwipeAction) => {
    if (busyRef.current) return;
    const card = deck[0];
    if (!card) return;

    busyRef.current = true;
    setBusy(true);

    // 收藏往左飛、略過往右飛（與 ♥ 在左、✕ 在右的按鈕位置一致）
    const dir = action === 'save' ? SAVE_DIRECTION : -SAVE_DIRECTION;
    void controls.start({
      x: dir * 460,
      rotate: dir * 18,
      opacity: 0,
      transition: { duration: SWIPE_MS / 1000, ease: 'easeOut' },
    });

    swipeTimer.current = window.setTimeout(() => {
      commitSwipe(card, action);
      // 先停掉可能還在跑的離場動畫，再強制歸位，避免動畫殘值把卡片留在畫面外
      controls.stop();
      controls.set({ x: 0, rotate: 0, opacity: 1 });
      busyRef.current = false;
      setBusy(false);
    }, SWIPE_MS);
  };

  return (
    <section className="card">
      <div className="card-body swipe-board">
        <AreaSearch area={area} onSelect={changeArea} onClear={() => changeArea(null)} />
        <LocationBar
          areaName={area?.name ?? null}
          locStatus={locStatus}
          nearbyState={nearbyState}
          nearbyCount={nearbyCount}
          sources={sources}
          onRelocate={relocate}
        />
        <div className="swipe-status" style={{ minHeight: '24px' }}>
          {lastAction && <span>{lastAction}</span>}
        </div>
        <div className="deck-frame">
          {/* 後景卡片（隱約可見）：靜態掛載，內容隨牌堆更新 */}
          {nextCard && (
            <div
              className={`swipe-card swipe-card-bg ${nextCard.isSP ? 'special-card' : ''}`}
              aria-hidden="true"
            >
              <div className="card-image" style={{ backgroundImage: `url(${bgPhoto.src})` }} />
              <div className="card-content">
                <strong>{nextCard.title}</strong>
                <p>{nextCard.description}</p>
              </div>
            </div>
          )}

          {/* 全部滑完的提示 */}
          {totalCards === 0 && (
            <div className="swipe-card swipe-card-empty">
              <div style={{ padding: '40px 20px', textAlign: 'center', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #8f5c69 0%, #c29c8f 100%)' }}>
                <p style={{ fontSize: '2rem', margin: '0 0 12px 0' }}>🎉</p>
                <h3 style={{ color: '#fff', margin: '0 0 8px 0' }}>附近的地點都滑完了！</h3>
                <p style={{ color: 'rgba(255,255,255,0.8)', margin: 0 }}>到「收藏」查看收藏的地點，或換個地方再來看看</p>
              </div>
            </div>
          )}

          {/* 主卡片：單一持久節點，不隨換卡掛載／卸載 */}
          {topCard && (
            <motion.div
              className={`swipe-card ${topCard.isSP ? 'special-card' : ''}`}
              drag="x"
              dragSnapToOrigin
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.6}
              onDragEnd={(_, info) => {
                const threshold = 120;
                // 把拖曳量換算成「往收藏方向」為正，方向設定只看 SAVE_DIRECTION 一處
                const towardSave = info.offset.x * SAVE_DIRECTION;
                const velocity = info.velocity.x * SAVE_DIRECTION;
                if (towardSave > threshold || velocity > 500) {
                  void flyOut('save');
                } else if (towardSave < -threshold || velocity < -500) {
                  void flyOut('skip');
                }
              }}
              initial={{ x: 0, rotate: 0, opacity: 1 }}
              animate={controls}
              whileDrag={{ boxShadow: '0 30px 60px rgba(0, 0, 0, 0.16)' }}
            >
              <div className="swipe-card-media">
                <div className="card-image" style={{ backgroundImage: `url(${topPhoto.src})` }} />
                <div className="swipe-card-gradient" />
                {topPhoto.credit &&
                  (topPhoto.creditUrl ? (
                    // Google 地圖照片：作者標示要可以點（開新分頁），點擊時不要觸發拖曳卡片
                    <a
                      className="photo-credit photo-credit-link"
                      href={topPhoto.creditUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {topPhoto.credit}
                    </a>
                  ) : (
                    <span className="photo-credit">{topPhoto.credit}</span>
                  ))}
              </div>
              <div className="swipe-card-info">
                <h3 className="card-title">{topCard.title}</h3>
                {(topCard.address || topCard.distance != null) && (
                  <p className="card-address">
                    {topCard.address}
                    {topCard.address && topCard.distance != null && ' · '}
                    {topCard.distance != null && (
                      <span className="card-distance">
                        {area ? '距離搜尋地點' : '距離你'} {formatDistance(topCard.distance)}
                      </span>
                    )}
                  </p>
                )}
                {topCard.tags && topCard.tags.length > 0 && (
                  <div className="tag-row">
                    {topCard.tags.map((tag, i) => (
                      <span key={tag} className={`tag-pill tag-pill-${i % 3}`}>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <div className="card-actions swipe-actions">
                  <button
                    type="button"
                    className="btn-like"
                    onClick={(e) => {
                      e.stopPropagation();
                      void flyOut('save');
                    }}
                    disabled={busy}
                    aria-label="喜歡"
                  >
                    ♥
                  </button>
                  <button
                    type="button"
                    className="btn-dislike"
                    onClick={(e) => {
                      e.stopPropagation();
                      void flyOut('skip');
                    }}
                    disabled={busy}
                    aria-label="不喜歡"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}

/** 店家來源（Google 或 OpenStreetMap）有任一個成功 */
function hasShops(sources: NearbyResult['sources']): boolean {
  return sources.includes('google') || sources.includes('osm');
}

interface LocationBarProps {
  /** 有值 = 正在看搜尋的地區，不是使用者目前位置 */
  areaName: string | null;
  locStatus: ReturnType<typeof useUserLocation>['status'];
  nearbyState: 'idle' | 'loading' | 'ready' | 'empty' | 'failed';
  nearbyCount: number;
  sources: NearbyResult['sources'];
  onRelocate: () => void;
}

/** 牌堆上方的定位狀態列：告訴使用者現在看到的是「附近推薦」還是「精選景點」 */
function LocationBar({ areaName, locStatus, nearbyState, nearbyCount, sources, onRelocate }: LocationBarProps) {
  let text: string;
  let showRetry = false;
  if (areaName) {
    // 搜尋地區模式：跟定位權限無關；「回到我的位置」按鈕在搜尋欄下方
    if (nearbyState === 'ready') {
      text = hasShops(sources)
        ? `「${areaName}」附近推薦 ${nearbyCount} 個地點`
        : `目前只載入到「${areaName}」附近的景點，店家資料暫時抓不到`;
    } else if (nearbyState === 'empty') {
      text = `「${areaName}」附近沒有找到推薦地點，換個地區試試`;
    } else if (nearbyState === 'failed') {
      text = '推薦暫時無法載入，請稍後再試';
    } else {
      text = `正在搜尋「${areaName}」附近的咖啡廳、餐廳與店家…`;
    }
  } else if (locStatus === 'unsupported') {
    text = '此瀏覽器不支援定位，顯示精選景點';
  } else if (locStatus === 'denied') {
    text = '未開啟定位權限，顯示精選景點';
    showRetry = true;
  } else if (locStatus === 'error') {
    text = '暫時抓不到位置，顯示精選景點';
    showRetry = true;
  } else if (locStatus === 'locating' || nearbyState === 'idle') {
    text = '正在取得你的位置…';
  } else if (nearbyState === 'loading') {
    text = '正在搜尋附近的咖啡廳、餐廳與店家…';
  } else if (nearbyState === 'ready') {
    text = hasShops(sources)
      ? `依你目前位置推薦 ${nearbyCount} 個地點`
      : `目前只載入到附近景點，店家資料暫時抓不到（可按重新定位再試）`;
    showRetry = true;
  } else if (nearbyState === 'empty') {
    text = '附近沒有找到推薦地點，顯示精選景點';
    showRetry = true;
  } else {
    text = '附近推薦暫時無法載入，顯示精選景點';
    showRetry = true;
  }

  const credits = [
    sources.includes('wikipedia') && '維基百科',
    sources.includes('google') && 'Google Maps',
    sources.includes('osm') && '© OpenStreetMap contributors',
  ].filter(Boolean);

  return (
    <div className="location-bar" role="status">
      <span className="location-bar-text">
        <span aria-hidden="true">📍</span> {text}
      </span>
      {showRetry && (
        <button type="button" className="location-bar-retry" onClick={onRelocate}>
          重新定位
        </button>
      )}
      {nearbyState === 'ready' && credits.length > 0 && (
        <span className="location-bar-credit">資料來源：{credits.join('、')}</span>
      )}
    </div>
  );
}

export default SwipeDeck;
