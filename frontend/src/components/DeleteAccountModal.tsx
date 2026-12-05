import { useState } from 'react';
import { supabase } from '../lib/supabaseClient';

interface DeleteAccountModalProps {
  onClose: () => void;
}

/** 要使用者打這幾個字才能按刪除，避免誤觸 */
const CONFIRM_TEXT = '刪除帳號';

/** 這台裝置上跟拼途有關的暫存（收藏舊資料、照片暫存、附近地點快取） */
function clearLocalData() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('pintu-') || k.startsWith('puzzleme:'))
      .forEach((k) => localStorage.removeItem(k));
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith('pintu-') || k.startsWith('puzzleme:'))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // 隱私模式等情況讀不到 storage：略過
  }
}

/**
 * 設定 → 刪除帳號。實際刪除在伺服器端 /api/delete-account 執行
 * （需要 secret key，見 api/delete-account.ts），這裡負責說明、確認與收尾。
 */
function DeleteAccountModal({ onClose }: DeleteAccountModalProps) {
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleDelete = async () => {
    if (typed.trim() !== CONFIRM_TEXT) return;
    setDeleting(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('登入已失效，請重新登入後再試一次。');

      const res = await fetch('/api/delete-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ confirm: true }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? '刪除帳號失敗，請稍後再試一次。');

      // 帳號已經不存在：清掉這台裝置上的登入狀態與暫存
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      clearLocalData();
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除帳號失敗，請稍後再試一次。');
    } finally {
      setDeleting(false);
    }
  };

  if (done) {
    return (
      <div className="modal-overlay">
        <div className="modal-panel delete-account-modal">
          <div className="modal-header">
            <h3>帳號已刪除</h3>
          </div>
          <p className="delete-account-text">你的帳號和相關資料都已經刪除了。謝謝你用過拼途！</p>
          <button type="button" className="delete-account-secondary" onClick={() => window.location.replace('/')}>
            回到首頁
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={deleting ? undefined : onClose}>
      <div className="modal-panel delete-account-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>刪除帳號</h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={deleting} aria-label="關閉">
            ✕
          </button>
        </div>

        <p className="delete-account-text">刪除後<strong>無法復原</strong>，以下資料會一起永久刪除：</p>
        <ul className="delete-account-list">
          <li>帳號（Gmail／電話與密碼）和個人資料、頭像</li>
          <li>你發的所有貼文和照片、影片</li>
          <li>收藏的地點</li>
          <li>好友關係與好友邀請</li>
          <li>你發起的行程（已加入的朋友也會看不到）；你加入別人的行程會自動退出</li>
        </ul>
        <p className="delete-account-text">
          之後用同一個 Gmail／電話登入，會變成一個全新的帳號。
        </p>

        <label className="delete-account-label" htmlFor="delete-account-confirm">
          請輸入「{CONFIRM_TEXT}」確認
        </label>
        <input
          id="delete-account-confirm"
          className="delete-account-input"
          type="text"
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={deleting}
        />

        {error && (
          <p className="login-message login-message-warn" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className="delete-account-danger"
          onClick={handleDelete}
          disabled={deleting || typed.trim() !== CONFIRM_TEXT}
        >
          {deleting ? '刪除中…' : '永久刪除我的帳號'}
        </button>
        <button type="button" className="delete-account-secondary" onClick={onClose} disabled={deleting}>
          取消
        </button>
      </div>
    </div>
  );
}

export default DeleteAccountModal;
