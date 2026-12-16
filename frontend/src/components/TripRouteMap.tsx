import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  formatWalkTime,
  getWalkingRoute,
  isTooFar,
  MAX_WALK_MINUTES,
  type RoutePoint,
  type WalkRoute,
} from '../lib/walkingRoute';
import { googlePlaceIdOf } from '../lib/googlePlaces';
import GoogleMapsAttribution from './GoogleMapsAttribution';

export interface MapStop extends RoutePoint {
  /** 行程裡的第幾站（從 1 開始），地圖標記上的數字 */
  order: number;
  title: string;
  /** 收藏時的卡片 id；google-… 代表 Google 地點 */
  placeId?: string | null;
}

/**
 * Google 嵌入地圖用的瀏覽器金鑰（Maps Embed API，免費不限次數）。
 * 會出現在 iframe 網址裡，所以一定要在 Google Cloud 限制只能在 puzzleme 網域使用。
 * 沒有另外設定時沿用街景的瀏覽器金鑰（那把金鑰也要啟用 Maps Embed API）。
 */
const EMBED_KEY = (import.meta.env.VITE_GOOGLE_EMBED_KEY || import.meta.env.VITE_GOOGLE_STREETVIEW_KEY) as
  | string
  | undefined;

/** 地點在嵌入地圖網址裡的寫法：Google 地點用 place_id，其他用座標 */
function embedLocation(s: MapStop): string {
  const id = googlePlaceIdOf(s.placeId);
  return id ? `place_id:${id}` : `${s.lat},${s.lng}`;
}

/** Google 嵌入地圖網址：一站用地點模式，兩站以上用步行路線模式（中間的站當 waypoints，上限 20 個） */
export function googleEmbedUrl(stops: MapStop[], key: string): string {
  const common = { key, language: 'zh-TW', region: 'TW' };
  if (stops.length === 1) {
    return `https://www.google.com/maps/embed/v1/place?${new URLSearchParams({ ...common, q: embedLocation(stops[0]) })}`;
  }
  const params = new URLSearchParams({
    ...common,
    origin: embedLocation(stops[0]),
    destination: embedLocation(stops[stops.length - 1]),
    mode: 'walking',
  });
  const middle = stops.slice(1, -1).slice(0, 20);
  if (middle.length > 0) params.set('waypoints', middle.map(embedLocation).join('|'));
  return `https://www.google.com/maps/embed/v1/directions?${params}`;
}

/**
 * 行程裡有 Google 地點時用 Google 嵌入地圖：
 * Google 條款不允許把 Google 地點資料畫在 OpenStreetMap 等非 Google 地圖上。
 */
export function GoogleEmbedMap({ stops }: { stops: MapStop[] }) {
  if (!EMBED_KEY) {
    return <p className="trip-route-note">這個行程含 Google 地圖上的店家，需要設定 Google 嵌入地圖金鑰才能顯示地圖。</p>;
  }
  return (
    <iframe
      className="trip-route-map trip-route-embed"
      title="行程景點地圖（Google Maps）"
      src={googleEmbedUrl(stops, EMBED_KEY)}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
    />
  );
}

/** 依序算出相鄰景點的步行路線；景點換了才重算（有快取，切回同一個行程不會重送請求） */
export function useWalkingRoute(stops: MapStop[]) {
  const key = stops.map((s) => `${s.lat},${s.lng},${s.google ? 1 : 0}`).join(";");
  const [state, setState] = useState<{ key: string; route: WalkRoute | null }>({ key: '', route: null });

  useEffect(() => {
    if (stops.length < 2) return;
    const controller = new AbortController();
    getWalkingRoute(stops, controller.signal)
      .then((route) => setState({ key, route }))
      .catch(() => undefined); // 只有被取消才會到這裡
    return () => controller.abort();
    // stops 內容由 key 代表，避免每次 render 產生新陣列就重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const route = state.key === key ? state.route : null;
  return { route, loading: stops.length >= 2 && !route };
}

const COLOR_OK = '#315a66';
const COLOR_FAR = '#d9534f';

/**
 * 行程景點地圖：依序標出每一站，畫出步行路線。
 * 步行超過 30 分鐘的那一段畫成紅色，地圖上方也會提示。
 */
function TripRouteMap({ stops, route }: { stops: MapStop[]; route: WalkRoute | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const useGoogle = stops.some((s) => googlePlaceIdOf(s.placeId) != null);

  useEffect(() => {
    if (useGoogle || !ref.current || stops.length === 0) return;
    const map = L.map(ref.current, { zoomControl: false, scrollWheelZoom: false });
    // OpenStreetMap 圖磚的使用規範要求標示來源
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map);
    map.attributionControl.setPrefix(false);

    // 路線：還沒算好時先畫灰色虛線直線，算好後換成實際步行路線
    if (route) {
      route.legs.forEach((leg) => {
        const far = isTooFar(leg.seconds);
        L.polyline(leg.path, {
          color: far ? COLOR_FAR : COLOR_OK,
          weight: far ? 5 : 4,
          opacity: 0.9,
          dashArray: route.estimated ? '8 6' : undefined,
        })
          .bindTooltip(`${stops[leg.from].order} → ${stops[leg.to].order}：${formatWalkTime(leg.seconds)}`, { sticky: true })
          .addTo(map);
      });
    } else if (stops.length >= 2) {
      L.polyline(
        stops.map((s) => [s.lat, s.lng] as [number, number]),
        { color: '#9e9e9e', weight: 3, opacity: 0.8, dashArray: '6 6' },
      ).addTo(map);
    }

    stops.forEach((s) => {
      L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: 'route-marker trip-route-marker',
          html: `<span>${s.order}</span>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        title: s.title,
      }).addTo(map);
    });

    const bounds = L.latLngBounds(stops.map((s) => [s.lat, s.lng] as [number, number]));
    route?.legs.forEach((leg) => leg.path.forEach((p) => bounds.extend(p)));
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });

    return () => {
      map.remove();
    };
  }, [stops, route, useGoogle]);

  const farLegs = route?.legs.filter((leg) => isTooFar(leg.seconds)) ?? [];

  return (
    <div className="trip-route">
      {farLegs.length > 0 && (
        <div className="trip-route-warning" role="alert">
          <strong>⚠️ 這個行程的路程有點遠</strong>
          <span>
            有 {farLegs.length} 段路程步行超過 {MAX_WALK_MINUTES} 分鐘（{useGoogle ? '景點清單裡標紅的路段' : '地圖上的紅線'}）。拼途是散步旅行，建議換一個近一點的景點，或這一段改搭大眾運輸。
          </span>
        </div>
      )}
      {useGoogle ? (
        <>
          <GoogleEmbedMap stops={stops} />
          <GoogleMapsAttribution />
        </>
      ) : (
        <div ref={ref} className="trip-route-map" aria-label="行程景點地圖" />
      )}
      {route?.estimated && (
        <p className="trip-route-note">
          {route.reason === 'google'
            ? '行程含 Google 地圖上的店家，清單中的步行時間是依直線距離估算的；實際路線請看上面的 Google 地圖。'
            : '路線服務暫時連不上，步行時間是依直線距離估算的。'}
        </p>
      )}
    </div>
  );
}

export default TripRouteMap;
