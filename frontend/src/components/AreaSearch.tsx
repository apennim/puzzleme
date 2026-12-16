import { useState, type FormEvent } from 'react';
import { searchPlaces, type PlaceSearchResult } from '../lib/placeSearch';
import { useFavorites } from '../hooks/useFavorites';

interface AreaSearchProps {
  /** 目前選定的地區；null = 依使用者目前位置推薦 */
  area: PlaceSearchResult | null;
  onSelect: (area: PlaceSearchResult) => void;
  /** 回到「依我的位置推薦」 */
  onClear: () => void;
  /** 按搜尋結果旁的 ♥：直接收藏這個地點（之後可以從收藏加進行程） */
  onFavorite: (result: PlaceSearchResult) => void;
}

/**
 * 滑卡頁上方的「搜尋地區」：想規劃別的地方的散步行程時，輸入地名、從候選清單挑一個，
 * 牌堆就換成那裡附近的景點與店家。
 * 每筆結果右邊的 ♥ 可以直接收藏（例如捷運站、牌堆沒出現的店），收藏後就能加進行程。
 * 只在按「搜尋」時才查詢（不做邊打字邊查），每次查詢都會用到 Google 的免費額度。
 */
function AreaSearch({ area, onSelect, onClear, onFavorite }: AreaSearchProps) {
  const { favorites } = useFavorites();
  const savedIds = new Set(favorites.map((f) => f.id));
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim() || searching) return;
    setSearching(true);
    setError(null);
    setResults(null);
    try {
      setResults(await searchPlaces(query));
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜尋失敗，請稍後再試。');
    } finally {
      setSearching(false);
    }
  };

  const pick = (r: PlaceSearchResult) => {
    onSelect(r);
    setResults(null);
    setQuery('');
  };

  return (
    <div className="area-search">
      <form className="area-search-form" onSubmit={handleSubmit} role="search">
        <input
          type="search"
          className="area-search-input"
          placeholder="搜尋地區，例如：九份、寧夏夜市、台南赤崁樓"
          aria-label="搜尋想去的地區"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          enterKeyHint="search"
        />
        <button type="submit" className="area-search-submit" disabled={searching || !query.trim()}>
          {searching ? '搜尋中…' : '搜尋'}
        </button>
      </form>

      {error && <p className="area-search-message">{error}</p>}

      {results && (
        <div className="area-search-results">
          {results.length === 0 ? (
            <p className="area-search-message">找不到「{query.trim()}」，換個關鍵字試試看（例如加上縣市名稱）。</p>
          ) : (
            <>
              {results.map((r) => {
                const saved = savedIds.has(`google-${r.id}`);
                return (
                  <div key={r.id} className="area-search-row">
                    <button type="button" className="area-search-result" onClick={() => pick(r)}>
                      <strong>{r.name}</strong>
                      {r.address && <small>{r.address}</small>}
                    </button>
                    <button
                      type="button"
                      className={saved ? 'area-search-fav is-saved' : 'area-search-fav'}
                      onClick={() => onFavorite(r)}
                      disabled={saved}
                      aria-label={saved ? `「${r.name}」已在收藏` : `收藏「${r.name}」`}
                      title={saved ? '已在收藏' : '加入收藏'}
                    >
                      {saved ? '♥' : '♡'}
                    </button>
                  </div>
                );
              })}
              <p className="area-search-hint">點地名看附近推薦；按 ♡ 直接收藏，之後可以加進行程</p>
              <button type="button" className="area-search-cancel" onClick={() => setResults(null)}>
                取消
              </button>
            </>
          )}
        </div>
      )}

      {area && !results && (
        <div className="area-search-current">
          <span>
            🔍 正在看「<strong>{area.name}</strong>」附近
          </span>
          <button type="button" className="area-search-back" onClick={onClear}>
            回到我的位置
          </button>
        </div>
      )}
    </div>
  );
}

export default AreaSearch;
