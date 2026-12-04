import { useState } from 'react';
import SettingsIcon from './SettingsIcon';
import { usePasswordRecovery } from '../hooks/usePasswordRecovery';

interface ForgotPasswordProps {
  /** 預先帶入登入頁已經輸入的 Gmail／電話 */
  initialContact: string;
  onBack: () => void;
}

/** 登入頁的「忘記密碼？」：輸入註冊時的 Gmail，寄出重設密碼連結 */
function ForgotPassword({ initialContact, onBack }: ForgotPasswordProps) {
  const { requestReset } = usePasswordRecovery();
  const [contact, setContact] = useState(initialContact);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  const handleSend = async () => {
    if (!contact.trim()) {
      setMessage({ kind: 'warn', text: '請輸入註冊時用的 Gmail。' });
      return;
    }
    setSending(true);
    setMessage(null);
    try {
      const result = await requestReset(contact);
      if (result === 'invalid') {
        setMessage({ kind: 'warn', text: 'Gmail 格式不正確，請再檢查一次。' });
      } else if (result === 'phone') {
        setMessage({
          kind: 'warn',
          text: '用電話號碼註冊的帳號沒有信箱可以收重設信。請寫信到隱私權說明裡的聯絡信箱，我們會協助你重設。',
        });
      } else {
        setMessage({
          kind: 'ok',
          text: `如果 ${contact.trim()} 有註冊過拼途，重設密碼的連結已經寄出。請到信箱點連結設定新密碼（沒看到的話也看看垃圾信件匣）。`,
        });
      }
    } catch (err) {
      setMessage({ kind: 'warn', text: err instanceof Error ? err.message : '寄送失敗，請稍後再試一次。' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-logo">
        <SettingsIcon />
      </div>

      <h1 className="login-title">忘記密碼</h1>
      <p className="login-hint">輸入註冊時的 Gmail，我們會寄一封信，點信裡的連結就能設定新密碼。</p>

      <div className="login-field">
        <label htmlFor="forgot-contact">Gmail</label>
        <input
          id="forgot-contact"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
        />
      </div>

      {message && (
        <p className={`login-message login-message-${message.kind}`} role="status">
          {message.text}
        </p>
      )}

      <button type="button" className="login-submit" onClick={handleSend} disabled={sending}>
        {sending ? '寄送中…' : '寄出重設連結'}
      </button>

      <button type="button" className="login-link" onClick={onBack}>
        回到登入
      </button>
    </div>
  );
}

export default ForgotPassword;
