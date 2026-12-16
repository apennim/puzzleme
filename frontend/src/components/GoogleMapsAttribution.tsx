/**
 * Google Maps 來源標示：顯示 Google 地點資料（店名、地址、照片、地圖）時必須附上。
 *
 * 依 Google 規範（https://developers.google.com/maps/documentation/places/web-service/policies）：
 * - 文字固定寫英文「Google Maps」，不能翻譯、不能換行、不能改大小寫（translate="no"）。
 * - 字型 Roboto、字重 400、12–16px，顏色 #5E5E5E 等指定色。
 * - 放在 Google 內容的上方或下方、同一個區塊裡。
 */
function GoogleMapsAttribution({ className }: { className?: string }) {
  return (
    <span className={className ? `google-maps-attribution ${className}` : 'google-maps-attribution'} translate="no">
      Google Maps
    </span>
  );
}

export default GoogleMapsAttribution;
