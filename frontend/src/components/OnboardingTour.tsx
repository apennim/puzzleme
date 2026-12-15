import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NavTab } from './BottomNav';

/**
 * 新手導覽（coach marks）：在「真正的畫面」上一步一步圈出要操作的地方，旁邊配一段說明。
 *
 * 做法：
 * 1. 每一步可以指定要切到哪個分頁（tab），以及要圈出哪個元素（targets，依序找第一個存在的）。
 * 2. 用 getBoundingClientRect() 量出元素位置，放一個透明框 + 超大 box-shadow，
 *    就會變成「整個畫面變暗、只有那塊是亮的」的聚光燈效果。
 * 3. 說明泡泡放在目標的下方或上方（看哪邊空間夠）；都不夠時（例如很高的滑卡）固定在空間較多的那一側。
 *
 * 導覽期間整個畫面被遮罩擋住，避免使用者點到底下的按鈕而跳離導覽。
 */

interface TourStep {
  /** 這一步要切到的分頁；不填就維持目前分頁 */
  tab?: NavTab;
  /** 要圈出的元素（CSS 選擇器），依序找第一個存在的；不填就是畫面中央的說明卡 */
  targets?: string[];
  title: string;
  body: string;
}

const STEPS: TourStep[] = [
  {
    title: '歡迎來到拼途 PuzzleME 👋',
    body: '拼途是為「散步旅行」設計的：滑卡挑喜歡的地方 → 收進收藏盒 → 揪好友排成走路就到得了的行程 → 每個月底拼成一張路線拼圖。花 30 秒帶你看一遍！',
  },
  {
    tab: 'Match',
    targets: ['.bottom-nav-btn[aria-label="滑卡"]'],
    title: '「滑卡」找附近的好去處',
    body: '依你目前的位置，推薦走路就到得了的咖啡廳、餐廳與景點。',
  },
  {
    tab: 'Match',
    targets: ['.swipe-card:not(.swipe-card-bg)', '.swipe-board'],
    title: '往左滑收藏、往右滑略過',
    body: '也可以按卡片下方的 ♥（收藏）或 ✕（略過）。收藏的地點會放進收藏盒，之後用來排行程。',
  },
  {
    tab: 'Match',
    targets: ['.area-search'],
    title: '想去別的地方？',
    body: '輸入地名（例如：九份、寧夏夜市），選一個地點，卡片就會換成那附近的推薦；按「回到我的位置」就恢復。',
  },
  {
    tab: 'Favorites',
    targets: ['.bottom-nav-btn[aria-label="收藏"]'],
    title: '收藏盒：從這裡開始排行程',
    body: '點一個收藏的地點 →「👥 邀請好友同行」，設定公開範圍、人數與景點數。兩個景點之間走路超過 30 分鐘時，會提醒你路程太遠。',
  },
  {
    tab: 'Friend',
    targets: ['.friend-code-box', '.bottom-nav-btn[aria-label="好友"]'],
    title: '交換好友代碼',
    body: '把「我的好友代碼」傳給朋友，或輸入朋友的代碼送出邀請。成為好友後，才能邀請對方一起排行程。',
  },
  {
    tab: 'Home',
    targets: ['.new-post-fab'],
    title: '分享你的散步日記',
    body: '按「＋ 新增行程貼文」上傳照片或影片、標記一起去的朋友。主頁會顯示大家的貼文；每月 27 日起還會出現當月的「路線拼圖」。',
  },
  {
    tab: 'Home',
    targets: ['.app-header-right'],
    title: '個人主頁與設定',
    body: '👤 是你的個人主頁；⚙️ 設定裡可以登出、看隱私權說明、刪除帳號，也可以「重新看導覽」。',
  },
  {
    tab: 'Home',
    title: '準備好了！🧩',
    body: '先去「滑卡」收藏幾個想去的地方，再找朋友一起拼出這個月的路線吧！',
  },
];

/** 聚光燈框比目標元素多留的空白（px） */
const PAD = 6;
/** 說明泡泡和畫面邊緣、和目標之間的距離（px） */
const GAP = 12;

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findTarget(selectors: string[] | undefined): HTMLElement | null {
  if (!selectors) return null;
  for (const s of selectors) {
    const el = document.querySelector<HTMLElement>(s);
    if (el && el.getClientRects().length > 0) return el;
  }
  return null;
}

interface OnboardingTourProps {
  /** 切換分頁（同時關掉詳細頁、個人主頁等，回到分頁的主畫面） */
  onNavigate: (tab: NavTab) => void;
  /** 看完或略過；goToSwipe = 最後一步按「開始滑卡」 */
  onFinish: (goToSwipe: boolean) => void;
}

function OnboardingTour({ onNavigate, onFinish }: OnboardingTourProps) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [bubbleStyle, setBubbleStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const bubbleRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;

  // 換步驟時切到對應分頁
  useEffect(() => {
    if (step.tab) onNavigate(step.tab);
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  // 量目標位置：分頁切換後元素要等一下才會出現（滑卡也要等定位與資料），所以重試一陣子；
  // 之後視窗大小改變、捲動時也重新量
  useEffect(() => {
    let tries = 0;
    let timer: number | undefined;
    let scrolled = false;

    const measure = () => {
      const el = findTarget(step.targets);
      if (!el) {
        setRect(null);
        return false;
      }
      if (!scrolled) {
        scrolled = true;
        // 在畫面外的元素先捲進來（底部導覽列是 fixed，不會受影響）
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      }
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
      return true;
    };

    const retry = () => {
      measure();
      // 前 2 秒每 150ms 量一次：等畫面載入、卡片換好、底部導覽列縮放動畫結束
      if (++tries < 14) timer = window.setTimeout(retry, 150);
    };
    retry();

    const onChange = () => measure();
    window.addEventListener('resize', onChange);
    window.addEventListener('scroll', onChange, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onChange);
      window.removeEventListener('scroll', onChange, true);
    };
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  // 依目標位置決定泡泡放哪裡
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = Math.min(360, vw - GAP * 2);
    const bh = bubble.offsetHeight;

    if (!rect) {
      setBubbleStyle({ width: bw, left: (vw - bw) / 2, top: Math.max(GAP, (vh - bh) / 2) });
      return;
    }
    const centerX = rect.left + rect.width / 2;
    const left = Math.min(Math.max(GAP, centerX - bw / 2), vw - bw - GAP);
    const below = rect.top + rect.height + GAP;
    const above = rect.top - GAP - bh;
    if (below + bh <= vh - GAP) {
      setBubbleStyle({ width: bw, left, top: below });
    } else if (above >= GAP) {
      setBubbleStyle({ width: bw, left, top: above });
    } else {
      // 目標太高（例如滑卡卡片）：泡泡固定在空間比較多的那一側（上或下），盡量少蓋到目標
      const roomAbove = rect.top;
      const roomBelow = vh - (rect.top + rect.height);
      setBubbleStyle({ width: bw, left: (vw - bw) / 2, top: roomAbove > roomBelow ? GAP : vh - bh - GAP });
    }
  }, [rect, index]);

  const finish = useCallback((goToSwipe: boolean) => onFinish(goToSwipe), [onFinish]);
  const next = useCallback(() => (isLast ? finish(true) : setIndex((i) => i + 1)), [isLast, finish]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // 鍵盤：← → 換步驟、Esc 略過
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(false);
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, back, finish]);

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [index]);

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      {rect ? (
        <div className="tour-spotlight" style={rect} aria-hidden="true" />
      ) : (
        <div className="tour-backdrop" aria-hidden="true" />
      )}

      <div className="tour-bubble" ref={bubbleRef} style={bubbleStyle}>
        <p className="tour-progress">
          {index + 1} / {STEPS.length}
        </p>
        <h2 id="tour-title" className="tour-title">
          {step.title}
        </h2>
        <p id="tour-body" className="tour-body">
          {step.body}
        </p>
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={i === index ? 'tour-dot is-active' : 'tour-dot'} />
          ))}
        </div>
        <div className="tour-actions">
          {!isLast && (
            <button type="button" className="tour-skip" onClick={() => finish(false)}>
              略過導覽
            </button>
          )}
          <span className="tour-actions-spacer" />
          {index > 0 && (
            <button type="button" className="tour-back" onClick={back}>
              上一步
            </button>
          )}
          <button type="button" className="tour-next" ref={nextRef} onClick={next}>
            {index === 0 ? '開始導覽' : isLast ? '開始滑卡' : '下一步'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default OnboardingTour;
