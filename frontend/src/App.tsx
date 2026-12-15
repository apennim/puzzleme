import { useState } from 'react';
import SwipeDeck from './components/SwipeDeck';
import Notification from './components/Notification';
import HomeFeed from './components/HomeFeed';
import FriendTrip from './components/FriendTrip';
import BottomNav, { type NavTab } from './components/BottomNav';
import SettingsPanel from './components/SettingsPanel';
import NewPostModal from './components/NewPostModal';
import { usePosts } from './hooks/usePosts';
import { useCompactWhenIdle } from './hooks/useCompactWhenIdle';
import { useFavorites } from './hooks/useFavorites';
import { useProfile } from './hooks/useProfile';
import ProfilePage from './components/ProfilePage';
import FavoritesBox from './components/FavoritesBox';
import FavoriteDetail from './components/FavoriteDetail';
import Login from './components/Login';
import ResetPassword from './components/ResetPassword';
import { usePasswordRecovery } from './hooks/usePasswordRecovery';
import PostDetail from './components/PostDetail';
import MonthlyPuzzle from './components/MonthlyPuzzle';
import ProfileSetup from './components/ProfileSetup';
import OnboardingTour from './components/OnboardingTour';
import { useOnboarding } from './hooks/useOnboarding';

function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('Home');
  const [notice, setNotice] = useState<string | null>(null);
  const [showNewPost, setShowNewPost] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [favoriteDetailId, setFavoriteDetailId] = useState<string | null>(null);
  const [postDetailId, setPostDetailId] = useState<string | null>(null);
  /** 從個人主頁點進貼文時為 true，按返回會回到個人主頁而不是首頁 */
  const [postFromProfile, setPostFromProfile] = useState(false);
  const [showPuzzle, setShowPuzzle] = useState(false);
  const { posts, addPost, updatePost, deletePost } = usePosts();
  const compactBars = useCompactWhenIdle();
  const { favorites, addFavorite } = useFavorites();
  const { userId, hasIdentity, location: profileLocation, loading: profileLoading, signIn } = useProfile();
  const { mode: recoveryMode } = usePasswordRecovery();
  const onboarding = useOnboarding(userId);

  // 還在確認有沒有既有登入狀態（讀取 Supabase session）時先不渲染畫面，避免閃一下登入畫面
  if (profileLoading) {
    return null;
  }

  // 從重設密碼信的連結進來：先設定新密碼（或告知連結失效），再進 App
  if (recoveryMode !== 'none') {
    return <ResetPassword />;
  }

  if (!hasIdentity) {
    return <Login onContinue={signIn} />;
  }

  // 還沒填過所在地點 = 還沒完成「建立個人資料」（新帳號、或這個功能上線前建立的帳號）
  if (!profileLocation) {
    return <ProfileSetup />;
  }

  /** 切換底部分頁，並關掉詳細頁、個人主頁等疊在上面的畫面 */
  const goTab = (tab: NavTab) => {
    setActiveTab(tab);
    setFavoriteDetailId(null);
    setPostDetailId(null);
    setPostFromProfile(false);
    setShowPuzzle(false);
    setShowProfile(false);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-right">
          <button
            type="button"
            className="settings-btn"
            aria-label="個人資料（暫時測試入口）"
            onClick={() => setShowProfile((v) => !v)}
          >
            👤
          </button>
          <SettingsPanel />
        </div>
      </header>

      <main className="app-main">
        {showProfile && (
          <ProfilePage
            posts={posts.filter((p) => userId && p.authorId === userId)}
            onOpenPost={(id) => {
              // 點個人主頁的貼文，跳到首頁的貼文詳細頁
              setShowProfile(false);
              setActiveTab('Home');
              setPostDetailId(id);
              setPostFromProfile(true);
            }}
          />
        )}
        {!showProfile && activeTab === 'Favorites' && favoriteDetailId && (() => {
          const index = favorites.findIndex((f) => f.id === favoriteDetailId);
          const favorite = favorites[index];
          if (!favorite) return null;
          return (
            <FavoriteDetail
              favorite={favorite}
              previous={favorites[index + 1]}
              onClose={() => setFavoriteDetailId(null)}
              onOpenDetail={(id) => setFavoriteDetailId(id)}
            />
          );
        })()}
        {!showProfile && activeTab === 'Favorites' && !favoriteDetailId && (
          <FavoritesBox
            favorites={favorites}
            onClose={() => setActiveTab('Home')}
            onOpenDetail={(id) => setFavoriteDetailId(id)}
          />
        )}
        {!showProfile && activeTab === 'Home' && postDetailId && (() => {
          const post = posts.find((p) => p.id === postDetailId);
          if (!post) return null;
          return (
            <PostDetail
              post={post}
              isOwner={!!userId && post.authorId === userId}
              onUpdate={(patch) => updatePost(post.id, patch)}
              onDelete={() => deletePost(post.id)}
              onClose={() => {
                setPostDetailId(null);
                if (postFromProfile) setShowProfile(true);
                setPostFromProfile(false);
              }}
            />
          );
        })()}
        {!showProfile && activeTab === 'Home' && !postDetailId && showPuzzle && (
          <MonthlyPuzzle onClose={() => setShowPuzzle(false)} />
        )}
        {!showProfile && activeTab === 'Home' && !postDetailId && !showPuzzle && (
          <HomeFeed
            posts={posts}
            onOpenFavorites={() => setActiveTab('Favorites')}
            onOpenPuzzle={() => setShowPuzzle(true)}
            onOpenPost={(id) => {
              setPostDetailId(id);
              setPostFromProfile(false);
            }}
          />
        )}
        {activeTab === 'Friend' && <FriendTrip />}
        {activeTab === 'Match' && (
          <SwipeDeck
            onMatch={(card) => {
              addFavorite({
                id: card.id,
                title: card.title,
                image: card.image,
                description: card.description,
                address: card.address,
                tags: card.tags,
                lat: card.lat,
                lng: card.lng,
              });
              setNotice(
                card.isSP
                  ? `⭐ 已收入收藏盒！${card.title} 是 SP 合作商家，加入行程可解鎖稀有碎片！`
                  : `⭐ 已收入收藏盒：${card.title}`,
              );
            }}
          />
        )}
      </main>
      <div className={compactBars ? 'new-post-fab-wrap is-compact' : 'new-post-fab-wrap'}>
        <button className="new-post-fab" onClick={() => setShowNewPost(true)} aria-label="新增行程貼文">
          ＋<span className="new-post-fab-label"> 新增行程貼文</span>
        </button>
      </div>

      {showNewPost && <NewPostModal onClose={() => setShowNewPost(false)} onSubmit={addPost} />}
      {notice && <Notification message={notice} onClose={() => setNotice(null)} />}

      <BottomNav compact={compactBars && !onboarding.open} active={activeTab} onChange={goTab} />

      {/* 新手導覽：每個帳號第一次進來（完成個人資料後）自動出現一次，設定裡可以重新看 */}
      {onboarding.open && (
        <OnboardingTour
          onNavigate={goTab}
          onFinish={(goToSwipe) => {
            onboarding.finish();
            goTab(goToSwipe ? 'Match' : 'Home');
          }}
        />
      )}
    </div>
  );
}

export default App;
