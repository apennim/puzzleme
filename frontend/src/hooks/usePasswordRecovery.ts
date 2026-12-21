import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabaseClient';

/**
 * 忘記密碼（Supabase Auth 的「重設密碼信」流程）：
 *
 * 1. 登入頁按「忘記密碼？」→ requestReset()：呼叫 resetPasswordForEmail，Supabase 寄出重設連結
 * 2. 使用者點信裡的連結 → 回到本站，網址 # 後面帶著 type=recovery 和臨時登入憑證
 *    supabase-js 會自動用它登入，並發出 PASSWORD_RECOVERY 事件
 * 3. 這裡把狀態切到 'recovery'，App 先顯示「設定新密碼」畫面（不會直接進 App）
 * 4. updatePassword() → supabase.auth.updateUser({ password })，成功後照常進入 App
 *
 * 文件：https://supabase.com/docs/guides/auth/passwords
 *
 * 注意：電話號碼帳號在 /api/account 被換成一個收不到信的內部信箱（@phone.puzzleme.local），
 * 所以沒辦法寄信重設，requestReset 會回傳 'phone' 讓畫面說明原因。
 */

export type RecoveryMode = 'none' | 'recovery' | 'expired';

/** 跟 api/account.ts 的 toAuthEmail 規則一致（改一邊要記得改另一邊） */
function toAuthEmail(contact: string): { email: string; isPhone: boolean } | null {
  const trimmed = contact.trim().toLowerCase();
  if (trimmed.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? { email: trimmed, isPhone: false } : null;
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('886')) digits = `0${digits.slice(3)}`;
  return digits.length >= 8 ? { email: `phone-${digits}@phone.puzzleme.local`, isPhone: true } : null;
}

/**
 * 一載入就先看網址：supabase-js 稍後會把 # 後面的參數清掉，所以要在這裡同步讀。
 * 連結過期或已用過時，Supabase 會改帶 error_code（例如 otp_expired）。
 */
function readInitialMode(): RecoveryMode {
  if (typeof window === 'undefined') return 'none';
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (params.get('error_code') || params.get('error')) {
    // 錯誤參數留在網址上沒有用，順手清掉，避免重新整理又看到同一個錯誤
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return params.get('error_code') === 'otp_expired' || /expired|invalid/i.test(params.get('error_description') ?? '')
      ? 'expired'
      : 'none';
  }
  return params.get('type') === 'recovery' ? 'recovery' : 'none';
}

let mode: RecoveryMode = readInitialMode();
const listeners = new Set<() => void>();

function setMode(next: RecoveryMode) {
  mode = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// 保險：就算網址判斷沒抓到，只要 supabase-js 回報是重設密碼登入，也切到設定新密碼畫面
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') setMode('recovery');
});

export type ResetRequestResult = 'sent' | 'phone' | 'invalid';

/** 寄出重設密碼信。為了不洩漏「這個信箱有沒有註冊」，沒註冊的信箱一樣回傳 sent。 */
async function requestReset(contact: string): Promise<ResetRequestResult> {
  const target = toAuthEmail(contact);
  if (!target) return 'invalid';
  if (target.isPhone) return 'phone';

  const { error } = await supabase.auth.resetPasswordForEmail(target.email, {
    // 點信裡的連結後回到目前這個網站（正式站或本機），需列在 Supabase 的 Redirect URLs 裡
    redirectTo: `${window.location.origin}/`,
  });
  if (error) {
    console.error('寄送重設密碼信失敗', error);
    if (error.code === 'over_email_send_rate_limit' || error.status === 429) {
      throw new Error('寄信太頻繁了，請過幾分鐘再試一次。');
    }
    if (error.code === 'email_address_not_authorized') {
      throw new Error('網站的寄信服務還沒設定完成，暫時無法寄出重設信。請先寫信給我們協助處理。');
    }
    // 伺服器有回應但寄不出去（例如 Supabase 的 SMTP 帳密錯誤，回 500「Error sending recovery email」），
    // 不是使用者的網路問題，不要叫他檢查網路
    if (typeof error.status === 'number' && error.status >= 500) {
      throw new Error('網站的寄信服務暫時出了問題，重設信沒有寄出。請稍後再試，或寫信給我們協助處理。');
    }
    throw new Error('寄送失敗，請檢查網路連線後再試一次。');
  }
  return 'sent';
}

/** 在「設定新密碼」畫面送出 */
async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error('更新密碼失敗', error);
    if (error.code === 'same_password') throw new Error('新密碼不能跟舊密碼一樣。');
    if (error.code === 'weak_password') throw new Error('密碼太簡單了，請換一組更長或更複雜的密碼。');
    if (
      error.name === 'AuthSessionMissingError' ||
      error.code === 'session_not_found' ||
      error.code === 'session_expired' ||
      error.status === 401
    ) {
      throw new Error('重設連結已失效，請回到登入頁重新申請一次。');
    }
    throw new Error('更新密碼失敗，請檢查網路連線後再試一次。');
  }
  setMode('none');
}

/** 離開重設畫面（連結失效時按「回到登入」） */
async function leaveRecovery() {
  if (mode === 'recovery') {
    // 用重設連結登入、卻沒改密碼就離開：登出，避免留著一個沒設新密碼的登入狀態
    await supabase.auth.signOut();
    window.location.replace('/');
    return;
  }
  setMode('none');
}

export function usePasswordRecovery() {
  const current = useSyncExternalStore(subscribe, () => mode);
  return { mode: current, requestReset, updatePassword, leaveRecovery };
}
