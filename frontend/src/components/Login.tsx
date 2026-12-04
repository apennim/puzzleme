import { useState } from 'react';
import SettingsIcon from './SettingsIcon';
import ForgotPassword from './ForgotPassword';
import type { LoginInput } from '../hooks/useProfile';

interface LoginProps {
  onContinue: (input: LoginInput) => Promise<void>;
}

function Login({ onContinue }: LoginProps) {
  const [nickname, setNickname] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  const handleContinue = async () => {
    if (!nickname.trim() || !identifier.trim() || !password) {
      alert('請輸入暱稱、Gmail 或電話號碼，以及密碼');
      return;
    }
    if (password.length < 6) {
      alert('密碼至少需要 6 個字元');
      return;
    }

    setSubmitting(true);
    try {
      // 同一組 Gmail/電話 + 密碼再次登入，會回到同一個帳號，個人資料都還在
      await onContinue({ nickname: nickname.trim(), contact: identifier.trim(), password });
    } catch (err) {
      console.error('登入失敗', err);
      alert(err instanceof Error ? err.message : '登入失敗，請檢查網路連線後再試一次。');
    } finally {
      setSubmitting(false);
    }
  };

  if (showForgot) {
    return <ForgotPassword initialContact={identifier} onBack={() => setShowForgot(false)} />;
  }

  return (
    <div className="login-screen">
      <div className="login-logo">
        <SettingsIcon />
      </div>

      <div className="login-field">
        <label htmlFor="login-nickname">暱稱</label>
        <input
          id="login-nickname"
          type="text"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
        />
      </div>

      <div className="login-field">
        <label htmlFor="login-identifier">Gmail/Phone number</label>
        <input
          id="login-identifier"
          type="text"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
        />
      </div>

      <div className="login-field">
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <button type="button" className="login-submit" onClick={handleContinue} disabled={submitting}>
        {submitting ? '登入中…' : '登入'}
      </button>

      <button type="button" className="login-link" onClick={() => setShowForgot(true)}>
        忘記密碼？
      </button>

      <p className="login-privacy">
        登入即表示你已閱讀並同意
        <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
          隱私權說明
        </a>
      </p>

    </div>
  );
}

export default Login;
