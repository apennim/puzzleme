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

export interface MapStop extends RoutePoint {
  /** 行程裡的第幾站（從 1 開始），地圖標記上的數字 */
  order: number;
  title: string;
}

/** 依序算出相鄰景點的步行路線；景點換了才重算（有快取，切回同一個行程不會重送請求） */
export function useWalkingRoute(stops: MapStop[]) {
  const key = stops.map((s) => `${s.lat},${s.lng}`).join(';');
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

  useEffect(() => {
    if (!ref.current || stops.length === 0) return;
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
  }, [stops, route]);

  const farLegs = route?.legs.filter((leg) => isTooFar(leg.seconds)) ?? [];

  return (
    <div className="trip-route">
      {farLegs.length > 0 && (
        <div className="trip-route-warning" role="alert">
          <strong>⚠️ 這個行程的路程有點遠</strong>
          <span>
            有 {farLegs.length} 段路程步行超過 {MAX_WALK_MINUTES} 分鐘（地圖上的紅線）。拼途是散步旅行，建議換一個近一點的景點，或這一段改搭大眾運輸。
          </span>
        </div>
      )}
      <div ref={ref} className="trip-route-map" aria-label="行程景點地圖" />
      {route?.estimated && (
        <p className="trip-route-note">路線服務暫時連不上，步行時間是依直線距離估算的。</p>
      )}
    </div>
  );
}

export default TripRouteMap;
