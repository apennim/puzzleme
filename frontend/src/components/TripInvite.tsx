import { Fragment, useEffect, useMemo, useState } from 'react';
// @ts-ignore
import * as turf from '@turf/turf';
import { useFavorites, type FavoriteCard } from '../hooks/useFavorites';
import { useProfile } from '../hooks/useProfile';
import { canAddStop, seatsTaken, stopCount, type Trip, type TripPerson, type TripStop } from '../hooks/useTrips';
import TripRouteMap, { useWalkingRoute, type MapStop } from './TripRouteMap';
import { isGooglePlace } from '../lib/googlePlaces';
import GoogleMapsAttribution from './GoogleMapsAttribution';
import { estimateWalkSeconds, formatWalkTime, isTooFar, MAX_WALK_MINUTES, type WalkLeg } from '../lib/walkingRoute';

interface TripInviteProps {
  trip: Trip;
  onClose: () => void;
  /** 被邀請的人按 Join!（true）或 ✕（false），成功回傳 true */
  onRespond: (join: boolean) => Promise<boolean>;
  /** 從自己的收藏加一個景點到下一站，成功回傳 true */
  onAddStop: (place: FavoriteCard) => Promise<boolean>;
  /** 刪除第 2 站以後的景點（新增者本人或發起人） */
  onRemoveStop?: (stop: TripStop) => Promise<boolean>;
  /** 刪除起點（只有發起人）；下一站會變成起點，沒有下一站則整個行程刪除 */
  onRemoveStart?: () => Promise<boolean>;
}

/** 景點標籤右上角的 ✕ 刪除鈕 */
function RemoveStopButton({ title, disabled, onClick }: { title: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="trip-stop-remove"
      onClick={onClick}
      disabled={disabled}
      aria-label={`從行程移除「${title}」`}
      title="從行程移除"
    >
      ✕
    </button>
  );
}

/** 從自己的收藏挑下一個景點；已經在行程裡的景點不列出來 */
function StopPicker({
  trip,
  onPick,
  onClose,
}: {
  trip: Trip;
  onPick: (place: FavoriteCard) => Promise<boolean>;
  onClose: () => void;
}) {
  const { favorites } = useFavorites();
  const [saving, setSaving] = useState(false);
  const inTrip = new Set([trip.placeTitle, ...trip.stops.map((s) => s.title)]);
  // 新的景點會接在最後一站後面：用直線距離先估算步行時間，近的排前面，太遠的先提醒
  const last = tripStopsInOrder(trip).filter(hasCoords).slice(-1)[0];
  const options = favorites
    // 查不到資料的 Google 地點不能加進行程（沒有名稱與座標）
    .filter((f) => !f.unavailable && !inTrip.has(f.title))
    .map((f) => ({ place: f, seconds: last ? estimateWalkSeconds(last, f) : null }))
    .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));

  const pick = async (place: FavoriteCard) => {
    setSaving(true);
    try {
      if (await onPick(place)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel new-post-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>新增下一個景點</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </div>
        {options.length === 0 ? (
          <p className="friend-trip-empty">收藏裡沒有其他景點了，先到「滑卡」左滑收藏幾個吧！</p>
        ) : (
          <div className="trip-stop-picker">
            {options.map(({ place, seconds }) => (
              <button type="button" key={place.id} className="trip-stop-option" onClick={() => pick(place)} disabled={saving}>
                {place.image ? <img src={place.image} alt="" /> : <span className="trip-stop-thumb" />}
                <span>
                  <strong>{place.title}</strong>
                  {place.address && <small>{place.address}</small>}
                  {seconds != null && last && (
                    <small className={isTooFar(seconds) ? 'trip-stop-walk is-far' : 'trip-stop-walk'}>
                      {isTooFar(seconds) ? '⚠️ ' : '🚶 '}從「{last.title}」{formatWalkTime(seconds)}
                      {isTooFar(seconds) && `，超過 ${MAX_WALK_MINUTES} 分鐘`}
                    </small>
                  )}
                </span>
              </button>
            ))}
            {options.some(({ place }) => isGooglePlace(place.id)) && (
              <p className="google-attribution-row">
                <GoogleMapsAttribution />
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 行程所有景點依順序排好：第 1 站是 trips 上的景點，之後是 trip_stops */
function tripStopsInOrder(trip: Trip) {
  return [
    { order: 1, title: trip.placeTitle, lat: trip.placeLat, lng: trip.placeLng, placeId: trip.placeId },
    ...trip.stops.map((s, i) => ({ order: i + 2, title: s.title, lat: s.lat, lng: s.lng, placeId: s.placeId })),
  ];
}

function hasCoords<T extends { lat: number | null; lng: number | null }>(s: T): s is T & { lat: number; lng: number } {
  return s.lat != null && s.lng != null;
}

/** 景點清單裡兩站之間的那一行：步行時間，超過 30 分鐘用紅色提醒 */
function LegRow({ leg, loading, missing }: { leg?: WalkLeg; loading: boolean; missing: boolean }) {
  if (missing) return <li className="trip-leg is-muted">這兩站有景點沒有座標，無法計算步行時間</li>;
  if (!leg) return loading ? <li className="trip-leg is-muted">🚶 計算步行時間中…</li> : null;
  const far = isTooFar(leg.seconds);
  const km = leg.meters >= 1000 ? `${(leg.meters / 1000).toFixed(1)} 公里` : `${Math.round(leg.meters / 10) * 10} 公尺`;
  return (
    <li className={far ? 'trip-leg is-far' : 'trip-leg'}>
      {far ? '⚠️' : '🚶'} {formatWalkTime(leg.seconds)}
      <span className="trip-leg-detail">（{km}）</span>
      {far && (
        <>
          ・超過 {MAX_WALK_MINUTES} 分鐘<span className="trip-leg-detail">，路程有點遠</span>
        </>
      )}
    </li>
  );
}

/** 右上角最多顯示幾個頭像，超過的人數用「+N」表示 */
const MAX_AVATARS = 3;

/** pending = 還沒回覆邀請的人，頭像半透明 */
function Avatar({ person, pending }: { person: TripPerson; pending?: boolean }) {
  const className = pending ? 'trip-invite-avatar is-pending' : 'trip-invite-avatar';
  const title = pending ? `${person.nickname}（還沒回覆）` : person.nickname;
  return person.avatarUrl ? (
    <img className={className} src={person.avatarUrl} alt={person.nickname} title={title} />
  ) : (
    <span className={`${className} trip-invite-avatar-initial`} title={title}>
      {person.nickname.slice(0, 1)}
    </span>
  );
}

/** 用瀏覽器定位算「距離你 X km」；使用者拒絕定位或景點沒有座標時就不顯示 */
function useDistanceKm(lat: number | null, lng: number | null): number | null {
  const [km, setKm] = useState<number | null>(null);
  useEffect(() => {
    if (lat == null || lng == null || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        // turf 的座標順序是 [經度, 緯度]
        const d = turf.distance(turf.point([pos.coords.longitude, pos.coords.latitude]), turf.point([lng, lat]), {
          units: 'kilometers',
        });
        setKm(d);
      },
      () => {
        // 拒絕定位：不顯示距離
      },
      { maximumAge: 5 * 60 * 1000, timeout: 10000 },
    );
    return () => {
      cancelled = true;
    };
  }, [lat, lng]);
  return km;
}

/**
 * 好友行程邀請畫面（依 Figma 設計稿）：上方景點照片往下淡出，
 * 疊上景點名稱、地址、標籤、「由 OOO 發起的行程」，下方 Join! 和紅色 ✕ 按鈕。
 */
function TripInvite({ trip, onClose, onRespond, onAddStop, onRemoveStop, onRemoveStart }: TripInviteProps) {
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const { userId } = useProfile();
  const distanceKm = useDistanceKm(trip.placeLat, trip.placeLng);
  const allStops = useMemo(() => tripStopsInOrder(trip), [trip]);
  const mapStops: MapStop[] = useMemo(
    () => allStops.filter(hasCoords).map((s) => ({ ...s, google: isGooglePlace(s.placeId) })),
    [allStops],
  );
  const { route, loading: routeLoading } = useWalkingRoute(mapStops);
  /** 第 N 站出發的那一段路（key = 起點站的 order） */
  const legFrom = new Map<number, WalkLeg>();
  route?.legs.forEach((leg) => legFrom.set(mapStops[leg.from].order, leg));

  const joinedPeople: TripPerson[] = [trip.organizer, ...trip.members.filter((m) => m.status === 'joined')];
  // 頭像框數量 = 實際參與的人數：發起人＋已加入＋其他還沒回覆的（半透明）。
  // 自己還沒按 Join! 前不顯示自己，婉拒的人也不顯示，不再補空的灰色圓
  const avatarPeople = [
    ...joinedPeople.map((p) => ({ person: p, pending: false })),
    ...trip.members
      .filter((m) => m.status === 'invited' && m.userId !== userId)
      .map((m) => ({ person: m as TripPerson, pending: true })),
  ];
  const shown = avatarPeople.slice(0, MAX_AVATARS);
  const moreCount = avatarPeople.length - shown.length;
  const waitingCount = trip.members.filter((m) => m.status === 'invited').length;
  const seats = seatsTaken(trip);
  // 公開行程的路人、或婉拒後想再加入的人，需要有空的名額；被邀請的人已經有保留名額
  const isFull = trip.myRole !== 'invited' && seats >= trip.maxMembers;

  const isOrganizer = trip.myRole === 'organizer';
  const [removing, setRemoving] = useState(false);

  const handleRemoveStart = async () => {
    if (!onRemoveStart) return;
    const message =
      trip.stops.length === 0
        ? `「${trip.placeTitle}」是這個行程唯一的景點，刪除後整個行程也會一起刪除，確定嗎？`
        : `要把起點「${trip.placeTitle}」從行程移除嗎？下一站「${trip.stops[0].title}」會變成新的起點。`;
    if (!window.confirm(message)) return;
    setRemoving(true);
    try {
      await onRemoveStart();
    } finally {
      setRemoving(false);
    }
  };

  const handleRemoveStop = async (stop: TripStop) => {
    if (!onRemoveStop || !window.confirm(`要把「${stop.title}」從行程移除嗎？`)) return;
    setRemoving(true);
    try {
      await onRemoveStop(stop);
    } finally {
      setRemoving(false);
    }
  };

  const handleRespond = async (join: boolean) => {
    setBusy(true);
    try {
      const ok = await onRespond(join);
      if (ok && !join) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="trip-invite">
      {/* 依設計稿：照片鋪滿整張卡片當背景，往下淡出成 #F5F5F5，文字和按鈕都疊在上面 */}
      {trip.placeImage && <img className="trip-invite-bg" src={trip.placeImage} alt="" />}
      <div className="trip-invite-fade" />

      <div className="trip-invite-top">
        <button type="button" className="trip-invite-back" onClick={onClose} aria-label="返回">
          <svg width="21" height="24" viewBox="0 0 21 24" aria-hidden="true">
            <path d="M17 2 5 12l12 10" fill="none" stroke="#424242" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div className="trip-invite-avatars" aria-label={`已加入：${joinedPeople.map((p) => p.nickname).join('、')}`}>
          {shown.map(({ person, pending }) => (
            <Avatar key={person.userId} person={person} pending={pending} />
          ))}
          {moreCount > 0 && <span className="trip-invite-avatar trip-invite-avatar-more">+{moreCount}</span>}
        </div>
      </div>

      {/* 留一段空間讓照片露出來，距離標籤放在這一段的右上 */}
      <div className="trip-invite-hero">
        {distanceKm != null && <span className="trip-invite-distance">距離你{distanceKm.toFixed(1)}km</span>}
      </div>

      <div className="trip-invite-info">
        <h2 className="trip-invite-title">{trip.placeTitle}</h2>
        {trip.placeAddress && <p className="trip-invite-address">{trip.placeAddress}</p>}
        {[trip.placeId, ...trip.stops.map((s) => s.placeId)].some(isGooglePlace) && <GoogleMapsAttribution />}
      </div>

      {trip.placeTags.length > 0 && (
        <div className="trip-invite-tags">
          {trip.placeTags.map((tag, i) => (
            <span key={tag} className={`trip-invite-tag trip-invite-tag-${i % 3}`}>
              {tag}
            </span>
          ))}
        </div>
      )}

      <div className="trip-invite-organizer">
        {trip.myRole === 'organizer' ? (
          <>由 <strong>你</strong> 發起的行程</>
        ) : (
          <>由 <strong>{trip.organizer.nickname}</strong> 發起的行程</>
        )}
      </div>

      {/* 發起人設定的行程規則 */}
      <div className="trip-invite-rules">
        <span>{trip.visibility === 'public' ? '🌏 公開行程' : '🔒 僅限好友'}</span>
        <span>
          👥 {seats}/{trip.maxMembers} 人
        </span>
        <span>
          📍 {stopCount(trip)}/{trip.maxStops} 個景點
        </span>
        {trip.allowMemberStops && trip.maxStops > 1 && <span>✏️ 成員可加景點</span>}
      </div>

      {trip.maxStops > 1 && (
        <div className="trip-invite-stops">
          <p className="trip-invite-stops-title">行程景點</p>
          <ol>
            <li className="trip-stop">
              <span className="trip-stop-index">1</span>
              <span className="trip-stop-text">
                <strong>{trip.placeTitle}</strong>
                <small>起點・{trip.organizer.nickname}</small>
              </span>
              {isOrganizer && onRemoveStart && (
                <RemoveStopButton title={trip.placeTitle} disabled={removing} onClick={handleRemoveStart} />
              )}
            </li>
            {trip.stops.map((stop, i) => (
              <Fragment key={stop.id}>
                <LegRow
                  leg={legFrom.get(i + 1)}
                  loading={routeLoading}
                  missing={!hasCoords(allStops[i]) || !hasCoords(allStops[i + 1])}
                />
                <li className="trip-stop">
                  <span className="trip-stop-index">{i + 2}</span>
                  <span className="trip-stop-text">
                    <strong>{stop.title}</strong>
                    <small>由 {stop.addedBy.nickname} 新增</small>
                  </span>
                  {onRemoveStop && (isOrganizer || stop.addedBy.userId === userId) && (
                    <RemoveStopButton title={stop.title} disabled={removing} onClick={() => handleRemoveStop(stop)} />
                  )}
                </li>
              </Fragment>
            ))}
          </ol>
          {canAddStop(trip) && (
            <button type="button" className="trip-invite-add-stop" onClick={() => setPicking(true)}>
              ＋ 新增下一個景點
            </button>
          )}
          {trip.myRole === 'joined' && !trip.allowMemberStops && (
            <p className="trip-invite-stops-note">發起人沒有開放成員新增景點</p>
          )}
        </div>
      )}

      <div className="trip-invite-actions">
        {trip.myRole === 'organizer' ? (
          <p className="trip-invite-status">
            {joinedPeople.length - 1} 人已加入{waitingCount > 0 && `，${waitingCount} 人還沒回覆`}
          </p>
        ) : trip.myRole === 'joined' ? (
          <p className="trip-invite-status">🎉 你已加入這個行程！</p>
        ) : isFull ? (
          <p className="trip-invite-status">這個行程人數已滿</p>
        ) : (
          <>
            <button type="button" className="trip-invite-join" onClick={() => handleRespond(true)} disabled={busy}>
              Join!
            </button>
            {(trip.myRole === 'invited' || trip.myRole === 'viewer') && (
              <button
                type="button"
                className="trip-invite-decline"
                onClick={() => (trip.myRole === 'viewer' ? onClose() : handleRespond(false))}
                disabled={busy}
                aria-label={trip.myRole === 'viewer' ? '不加入' : '婉拒邀請'}
              >
                ✕
              </button>
            )}
          </>
        )}
      </div>

      {/* 地圖放在按鈕下面：手機上 Join! 仍在第一個畫面內，往下滑才看到地圖 */}
      {mapStops.length > 0 && (
        <div className="trip-invite-map">
          <TripRouteMap stops={mapStops} route={route} />
        </div>
      )}

      {picking && <StopPicker trip={trip} onPick={onAddStop} onClose={() => setPicking(false)} />}
    </section>
  );
}

export default TripInvite;
