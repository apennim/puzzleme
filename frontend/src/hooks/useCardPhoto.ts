import { useEffect, useState } from 'react';
import { isStreetViewEnabled, resolveStreetViewImage } from '../lib/streetView';
import { fetchGooglePhotoByName, fetchGooglePlacePhoto } from '../lib/googlePlacePhoto';
import type { SwipeCardData } from '../components/SwipeDeck';

export interface CardPhoto {
  src: string;
  credit?: string;
  /** 照片作者／來源的連結（Google 地圖照片規定要附作者標示） */
  creditUrl?: string;
}

/**
 * 卡片要顯示的照片，依卡片種類有不同的優先順序（都先立刻顯示 card.image，再漸進換成更好的）：
 *
 * - 店家（Google 地圖來源）：附近搜尋已帶照片名稱 → 直接換成照片 → Google 街景 → 類別圖示
 * - 店家（OpenStreetMap 來源）：Google 地圖上的店家照片 → Google 街景 → 類別圖示
 *   （Google 地圖照片需要伺服器端設定 GOOGLE_PLACES_KEY，沒設定就自動跳過）
 * - 精選／維基景點：Google 街景（有設定 VITE_GOOGLE_STREETVIEW_KEY 時）→ 原本的照片
 *
 * 只有畫面上的這張與下一張卡會呼叫（SwipeDeck 只對 top / next 使用這個 hook），
 * 所以 Google API 的用量 ≈ 使用者實際看過的店家數，不會一次查整疊。
 */
export function useCardPhoto(card: SwipeCardData | undefined): CardPhoto {
  const [photo, setPhoto] = useState<CardPhoto>({ src: card?.image ?? '', credit: card?.photoCredit });

  useEffect(() => {
    if (!card) {
      setPhoto({ src: '', credit: undefined });
      return;
    }

    setPhoto({ src: card.image, credit: card.photoCredit });
    let cancelled = false;

    const tryStreetView = async () => {
      if (!isStreetViewEnabled()) return;
      const url = await resolveStreetViewImage(card.lat, card.lng);
      if (!cancelled && url) setPhoto({ src: url, credit: '© Google 街景（實際店面景觀）' });
    };

    if (card.source === 'google' && card.googlePhotoName) {
      // Google 附近搜尋來的店家：已經知道照片名稱，直接換成圖片網址（不用再搜尋一次店名）
      fetchGooglePhotoByName(card.id, card.googlePhotoName).then((uri) => {
        if (cancelled) return;
        if (uri) {
          setPhoto({
            src: uri,
            credit: card.googlePhotoAuthor ? `照片：${card.googlePhotoAuthor} · Google Maps` : 'Google Maps',
            creditUrl: card.googlePhotoAuthorUri || card.mapsUri,
          });
        } else {
          void tryStreetView();
        }
      });
    } else if (card.source === 'osm') {
      fetchGooglePlacePhoto(card.id, card.title, card.lat, card.lng).then((g) => {
        if (cancelled) return;
        if (g) {
          const author = g.attributions[0];
          setPhoto({
            src: g.photoUri,
            credit: author ? `照片：${author.displayName} · Google Maps` : 'Google Maps',
            creditUrl: author?.uri ?? g.googleMapsUri,
          });
        } else {
          void tryStreetView();
        }
      });
    } else {
      void tryStreetView();
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, card?.lat, card?.lng, card?.image, card?.photoCredit, card?.source, card?.title, card?.googlePhotoName]);

  return photo;
}
