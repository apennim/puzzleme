import { useEffect, useState } from 'react';
import SettingsIcon from './SettingsIcon';
import ForgotPassword from './ForgotPassword';
import type { LoginInput, SignInResult } from '../hooks/useProfile';

interface LoginProps {
  onContinue: (input: LoginInput) => Promise<SignInResult>;
  onVerify: (email: string, code: string, nickname: string) => Promise<void>;
  onResend: (email: string) => Promise<string | undefined>;
}

/** 重寄驗證碼要等幾秒（Supabase 預設同一個帳號 60 秒內只能寄一次） */
const RESEND_COOLDOWN_S = 60;

/** 註冊第二步：輸入寄到信箱的 6 位數驗證碼 */
function VerifyCode({
  email,
  initialNotice,
  onVerify,
  onResend,
  onBack,
}: {
  email: string;
  initialNotice?: string;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<string | undefined>;
  onBack: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(
    initialNotice ? { text: initialNotice, ok: false } : null,
  );
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const submit = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setMessage({ text: '請輸入信件裡的 6 位數驗證碼', ok: false });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await onVerify(code.trim());
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : '驗證失敗，請稍後再試一次。', ok: false });
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    try {
      const notice = await onResend();
      setMessage({ text: notice ?? '已重新寄出驗證碼，請查看最新的一封信。', ok: !notice });
      setCooldown(RESEND_COOLDOWN_S);
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : '寄送失敗，請稍後再試一次。', ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-logo">
        <SettingsIcon />
      </div>
      <h2 className="login-title">輸入信箱驗證碼</h2>
      <p className="login-hint">
        我們寄了一封含 6 位數驗證碼的信到 <strong>{email}</strong>。找不到的話請看看垃圾郵件匣。
      </p>

      <div className="login-field">
        <label htmlFor="login-code">驗證碼</label>
        <input
          id="login-code"
          className="login-code-input"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
      </div>

      {message && <p className={message.ok ? 'login-message login-message-ok' : 'login-message login-message-warn'}>{message.text}</p>}

      <button type="button" className="login-submit" onClick={submit} disabled={busy}>
        {busy ? '確認中…' : '完成註冊'}
      </button>
      <button type="button" className="login-link" onClick={resend} disabled={busy || cooldown > 0}>
        {cooldown > 0 ? `重新寄送（${cooldown} 秒後）` : '重新寄送驗證碼'}
      </button>
      <button type="button" className="login-link" onClick={onBack} disabled={busy}>
        回上一步
      </button>
    </div>
  );
}

function Login({ onContinue, onVerify, onResend }: LoginProps) {
  const [nickname, setNickname] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  /** 新帳號：寄出驗證碼後切到輸入驗證碼的畫面 */
  const [verifying, setVerifying] = useState<{ email: string; notice?: string } | null>(null);

  const handleContinue = async () => {
    if (!nickname.trim() || !identifier.trim() || !password) {
      alert('請輸入暱稱、Gmail 和密碼');
      return;
    }
    if (password.length < 6) {
      alert('密碼至少需要 6 個字元');
      return;
    }

    setSubmitting(true);
    try {
      // 同一組 Gmail + 密碼再次登入，會回到同一個帳號，個人資料都還在；新帳號要先輸入驗證碼
      const result = await onContinue({ nickname: nickname.trim(), contact: identifier.trim(), password });
      if (result.status === 'verify') setVerifying({ email: result.email, notice: result.notice });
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

  if (verifying) {
    return (
      <VerifyCode
        email={verifying.email}
        initialNotice={verifying.notice}
        onVerify={(code) => onVerify(verifying.email, code, nickname.trim())}
        onResend={() => onResend(verifying.email)}
        onBack={() => setVerifying(null)}
      />
    );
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
        <label htmlFor="login-identifier">Gmail</label>
        <input
          id="login-identifier"
          type="text"
          inputMode="email"
          autoComplete="username"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
        />
        <small className="login-field-hint">新帳號請用 Gmail 註冊；以前用電話號碼註冊的帳號，輸入電話也能登入</small>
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
        {submitting ? '處理中…' : '登入／註冊'}
      </button>

      <button type="button" className="login-link" onClick={() => setShowForgot(true)}>
        忘記密碼？
      </button>

      <p className="login-privacy">
        登入即表示你已閱讀並同意
        <a href="/terms.html" target="_blank" rel="noopener noreferrer">
          使用條款
        </a>
        與
        <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
          隱私權說明
        </a>
      </p>

    </div>
  );
}

export default Login;
