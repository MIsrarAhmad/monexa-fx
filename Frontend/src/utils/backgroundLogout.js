export const BACKGROUND_LIMIT_MS = 15000;
const BACKGROUND_KEY = 'monexafx-background-at';

export const startBackgroundLogout = ({ document, window, storage, sharedStorage, getAuth, subscribe, now = Date.now }) => {
  let timer;
  const clearTimer = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
  const check = (forceHidden = false) => {
    clearTimer();
    const stored = storage.getItem(BACKGROUND_KEY) ?? sharedStorage.getItem(BACKGROUND_KEY);
    if (!getAuth().isAuthenticated) {
      storage.removeItem(BACKGROUND_KEY);
      sharedStorage.removeItem(BACKGROUND_KEY);
      return;
    }
    if (stored === null) return;
    const started = Number(stored);
    const elapsed = now() - started;
    if (!Number.isFinite(started) || elapsed < 0 || elapsed >= BACKGROUND_LIMIT_MS) {
      getAuth().logout();
      return;
    }
    if (forceHidden || document.visibilityState === 'hidden') {
      timer = window.setTimeout(() => check(true), BACKGROUND_LIMIT_MS - elapsed);
    } else {
      storage.removeItem(BACKGROUND_KEY);
      sharedStorage.removeItem(BACKGROUND_KEY);
    }
  };
  const hidden = () => {
    if (!getAuth().isAuthenticated) return;
    if (storage.getItem(BACKGROUND_KEY) === null) {
      storage.setItem(BACKGROUND_KEY, sharedStorage.getItem(BACKGROUND_KEY) ?? String(now()));
    }
    sharedStorage.setItem(BACKGROUND_KEY, storage.getItem(BACKGROUND_KEY));
    check(true);
  };
  const visibility = () => {
    if (document.visibilityState === 'hidden') hidden();
    else check();
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', hidden);
  const pageShow = () => check();
  window.addEventListener('pageshow', pageShow);
  const unsubscribe = subscribe((state, previous) => {
    if (state.isAuthenticated && !previous.isAuthenticated && document.visibilityState === 'hidden') hidden();
  });
  visibility();
  return () => {
    clearTimer();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', hidden);
    window.removeEventListener('pageshow', pageShow);
    unsubscribe();
  };
};
