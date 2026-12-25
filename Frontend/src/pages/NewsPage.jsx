import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import axiosInstance from '../api/axiosInstance';
import { useAuthStore } from '../store/useAuthStore';
import Navbar from '../components/layout/Navbar';
import Sidebar from '../components/layout/Sidebar';
import BottomNav from '../components/layout/BottomNav';
import MarketOverviewWidget from '../components/dashboard/MarketOverviewWidget';

const NewsPage = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const logout = useAuthStore((state) => state.logout);
  useEffect(() => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = 'https://widgets.tradingview-widget.com/w/en/tv-news-feed.js';
    script.onerror = () => setWidgetFailed(true);
    document.head.appendChild(script);
    return () => {
      script.onerror = null;
      script.remove();
    };
  }, []);
  const news = useQuery({
    queryKey: ['market-news'],
    queryFn: async () => (await axiosInstance.get('/user/market-news')).data.data,
    refetchInterval: 300000,
  });
  return (
    <div className="min-h-screen bg-[#060a12] pb-20 text-slate-100 md:pb-6">
      <Navbar isMobileSidebarOpen={sidebarOpen} onMobileSidebarToggle={() => setSidebarOpen((open) => !open)} />
      <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-6 md:px-8">
        <Sidebar isOpen={sidebarOpen} onCloseSidebar={() => setSidebarOpen(false)} onLogout={logout} />
        <main className="min-w-0 flex-1 space-y-6">
          <div>
            <h1 className="text-xl font-bold text-white">Trading News</h1>
            <p className="mt-1 text-sm text-slate-400">Market headlines and selected prices.</p>
          </div>
          <MarketOverviewWidget />
          <section className="neon-card rounded-2xl p-5">
            <h2 className="font-bold text-white">TradingView market news</h2>
            <p className="mt-1 text-xs text-slate-400">Trading news from TradingView. These stories do not generate app notifications.</p>
            {widgetFailed ? (
              <p role="alert" className="mt-3 text-sm text-rose-300">TradingView news could not be loaded.</p>
            ) : (
              <div className="mt-4 h-[550px] w-full">
                <tv-news-feed theme="dark" style={{ display: 'block', width: '100%', height: '100%' }}>
                  <p className="text-sm text-slate-400">Loading TradingView news...</p>
                </tv-news-feed>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">
              <a className="underline" href="https://www.tradingview.com/news/" target="_blank" rel="noopener noreferrer">Open TradingView news</a> if the widget is unavailable.
            </p>
          </section>
          <section className="neon-card rounded-2xl p-5">
            <h2 className="font-bold text-white">Official market announcements</h2>
            <p className="mt-1 text-xs text-slate-400">Federal Reserve and SEC announcements; other sources may appear if enabled. This is not a complete market news feed.</p>
            {news.data?.sources?.some((source) => !source.lastSuccessAt
              || news.dataUpdatedAt - new Date(source.lastSuccessAt).getTime() > 20 * 60 * 1000
              || (source.lastFailureAt && new Date(source.lastFailureAt) > new Date(source.lastSuccessAt))) && (
              <p role="status" className="mt-2 text-xs text-amber-300">One or more official news sources may be delayed or unavailable.</p>
            )}
            {news.isLoading ? <p className="mt-3 text-sm text-slate-400">Loading news...</p>
              : news.isError ? <p role="alert" className="mt-3 text-sm text-rose-300">News is unavailable. <button type="button" className="underline" onClick={() => news.refetch()}>Retry</button></p>
                : !news.data.configured ? <p className="mt-3 text-sm text-amber-300">News service has not been configured by the administrator.</p>
                  : news.data.articles.length === 0 ? <p className="mt-3 text-sm text-slate-400">No headlines have been retrieved yet.</p>
                    : <ul className="mt-3 divide-y divide-slate-800">{news.data.articles.map((article) => (
                      <li key={article._id} className="py-3">
                        <a href={article.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-cyan-300 hover:underline">{article.title}</a>
                        <p className="mt-1 text-xs text-slate-400">{article.source} · {new Date(article.publishedAt).toLocaleString()}</p>
                      </li>
                    ))}</ul>}
            <p className="mt-3 text-xs text-slate-500">Notifications are available for new official feed items. Delivery and timing depend on the source and your notification settings.</p>
          </section>
        </main>
      </div>
      <BottomNav />
    </div>
  );
};

export default NewsPage;
