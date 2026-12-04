import { useCallback, useEffect, useRef, useState } from 'react';
// @ts-ignore
import * as turf from '@turf/turf';

export type LocationStatus = 'locating' | 'granted' | 'denied' | 'unsupported' | 'error';

export interface UserLocation {
  lat: number;
  lng: number;
  /** GPS 精準度（公尺） */
  accuracy: number;
}

/** 使用者移動超過這個距離（公尺）才更新座標，避免 GPS 小幅飄移就一直重抓推薦 */
const MOVE_THRESHOLD_METERS = 300;

/**
 * 持續追蹤使用者的即時位置（navigator.geolocation.watchPosition）。
 *
 * - 第一次會跳出瀏覽器的定位授權詢問；拒絕的話 status = 'denied'，呼叫端改用預設卡片。
 * - 只有在移動超過 MOVE_THRESHOLD_METERS 時才更新 location，
 *   所以依賴 location 的 effect（例如抓附近景點）不會因為 GPS 抖動而一直重跑。
 * - 注意：瀏覽器只允許在 HTTPS 或 localhost 使用定位。
 */
export function useUserLocation() {
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [status, setStatus] = useState<LocationStatus>(() =>
    typeof navigator !== 'undefined' && navigator.geolocation ? 'locating' : 'unsupported',
  );
  const lastRef = useRef<UserLocation | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const start = useCallback(() => {
    if (!navigator.geolocation) {
      setStatus('unsupported');
      return;
    }
    if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
    setStatus((s) => (s === 'granted' ? s : 'locating'));

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const next: UserLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        const prev = lastRef.current;
        // turf 的座標順序是 [經度, 緯度]
        const moved = prev
          ? turf.distance(turf.point([prev.lng, prev.lat]), turf.point([next.lng, next.lat]), { units: 'meters' })
          : Infinity;
        setStatus('granted');
        if (moved >= MOVE_THRESHOLD_METERS) {
          lastRef.current = next;
          setLocation(next);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setStatus('denied');
        // 已經有位置時，偶發的逾時／訊號不好就沿用舊位置，不要把畫面打回「定位失敗」
        else if (!lastRef.current) setStatus('error');
      },
      { enableHighAccuracy: false, maximumAge: 60 * 1000, timeout: 15000 },
    );
  }, []);

  useEffect(() => {
    start();
    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
    };
  }, [start]);

  /** 「重新定位」按鈕用：清掉上次位置，強制下一筆 GPS 結果一定會更新 */
  const relocate = useCallback(() => {
    lastRef.current = null;
    start();
  }, [start]);

  return { location, status, relocate };
}
