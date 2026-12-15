import { useCallback, useSyncExternalStore } from 'react';

/**
 * 新手導覽的開關狀態。
 *
 * - 每個帳號在這台裝置上只自動出現一次：看完或按「略過」後，在 localStorage 記一筆「已看過」。
 * - 設定選單的「重新看導覽」可以隨時再打開（不分帳號）。
 *
 * 用模組層級的 store（而不是各元件自己的 useState），
 * 這樣 SettingsPanel 按「重新看導覽」時，App 裡的導覽也能立刻收到。
 */

const KEY_PREFIX = 'puzzleme:onboarding:v1:';

let replayRequested = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function hasSeen(userId: string): boolean {
  try {
    return localStorage.getItem(KEY_PREFIX + userId) === 'done';
  } catch {
    // 隱私模式讀不到 localStorage：當作看過，避免每次開都跳出來
    return true;
  }
}

/** 給設定選單用：重新打開導覽 */
export function replayOnboarding() {
  replayRequested = true;
  emit();
}

export function useOnboarding(userId: string | null) {
  // 版本號只是用來讓 React 在 emit() 後重新讀取狀態
  const version = useSyncExternalStore(subscribe, () => (replayRequested ? 1 : 0) + (userId && hasSeen(userId) ? 2 : 0));

  const open = !!userId && (replayRequested || (version & 2) === 0);

  const finish = useCallback(() => {
    replayRequested = false;
    if (userId) {
      try {
        localStorage.setItem(KEY_PREFIX + userId, 'done');
      } catch {
        // 存不了也沒關係，頂多下次再看一次
      }
    }
    emit();
  }, [userId]);

  return { open, finish };
}
