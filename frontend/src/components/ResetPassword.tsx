import { useState } from 'react';
import SettingsIcon from './SettingsIcon';
import { usePasswordRecovery } from '../hooks/usePasswordRecovery';

/**
 * 點了重設密碼信的連結後看到的畫面。
 * mode = 'recovery'：設定新密碼；mode = 'expired'：連結過期或已經用過。
 */
function ResetPassword() {
  const { mode, updatePassword, leaveRecovery } = usePasswordRecovery();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (mode === 'expired') {
    return (
      <div className="login-screen">
        <div className="login-logo">
          <SettingsIcon />
        </div>
        <h1 className="login-title">連結已失效</h1>
        <p className="login-hint">這個重設密碼連結已經過期或用過了。請回到登入頁，按「忘記密碼？」重新申請一次。</p>
        <button type="button" className="login-submit" onClick={() => void leaveRecovery()}>
          回到登入
        </button>
      </div>
    );
  }

  const handleSave = async () => {
    setError(null);
    if (password.length < 6) {
      setError('密碼至少需要 6 個字元。');
      return;
    }
    if (password !== confirm) {
      setError('兩次輸入的密碼不一樣。');
      return;
    }
    setSaving(true);
    try {
      await updatePassword(password);
      // 成功後 mode 變回 'none'，App 會直接進入（重設連結本身已經登入）
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新密碼失敗，請稍後再試一次。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-logo">
        <SettingsIcon />
      </div>

      <h1 className="login-title">設定新密碼</h1>
      <p className="login-hint">之後登入就用這組新密碼。</p>

      <div className="login-field">
        <label htmlFor="reset-password">新密碼</label>
        <input
          id="reset-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <div className="login-field">
        <label htmlFor="reset-confirm">再輸入一次</label>
        <input
          id="reset-confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>

      {error && (
        <p className="login-message login-message-warn" role="alert">
          {error}
        </p>
      )}

      <button type="button" className="login-submit" onClick={handleSave} disabled={saving}>
        {saving ? '儲存中…' : '儲存新密碼'}
      </button>

      <button type="button" className="login-link" onClick={() => void leaveRecovery()}>
        取消
      </button>
    </div>
  );
}

export default ResetPassword;
