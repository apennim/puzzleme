import { useState } from 'react';
import SettingsIcon from './SettingsIcon';
import { useProfile } from '../hooks/useProfile';
import DeleteAccountModal from './DeleteAccountModal';
import { replayOnboarding } from '../hooks/useOnboarding';

function clearUploadedImages() {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('pintu-image:'));
  keys.forEach((k) => localStorage.removeItem(k));
  window.location.reload();
}

function SettingsPanel() {
  const [open, setOpen] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const { signOut } = useProfile();

  return (
    <div className="settings-wrap">
      <button
        type="button"
        className="settings-btn"
        aria-label="設定"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <SettingsIcon />
      </button>

      {open && (
        <div className="settings-panel">
          <p className="settings-panel-title">設定</p>
          <button
            type="button"
            className="settings-panel-item"
            onClick={() => {
              setOpen(false);
              replayOnboarding();
            }}
          >
            重新看導覽
          </button>
          <button
            type="button"
            className="settings-panel-item"
            onClick={() => {
              if (confirm('確定要清除所有已上傳的照片與文案嗎？此動作無法復原。')) {
                clearUploadedImages();
              }
            }}
          >
            清除已上傳的照片與文案
          </button>
          <button
            type="button"
            className="settings-panel-item"
            onClick={() => {
              if (confirm('確定要登出嗎？個人資料會保留在雲端，用同一組帳號密碼登入即可找回。')) {
                setOpen(false);
                signOut();
              }
            }}
          >
            登出
          </button>
          <a
            className="settings-panel-item"
            href="/terms.html"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            使用條款
          </a>
          <a
            className="settings-panel-item"
            href="/privacy.html"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            隱私權說明
          </a>
          <button
            type="button"
            className="settings-panel-item settings-panel-danger"
            onClick={() => {
              setOpen(false);
              setShowDelete(true);
            }}
          >
            刪除帳號
          </button>
        </div>
      )}

      {showDelete && <DeleteAccountModal onClose={() => setShowDelete(false)} />}
    </div>
  );
}

export default SettingsPanel;
