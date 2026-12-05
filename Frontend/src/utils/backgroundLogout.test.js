import test from 'node:test';
import assert from 'node:assert/strict';
import { startBackgroundLogout } from './backgroundLogout.js';

const makeStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
};
const fixture = () => {
  let time = 100000;
  const listeners = {};
  const eventTarget = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    removeEventListener: (name) => { delete listeners[name]; },
  };
  const document = { ...eventTarget, visibilityState: 'visible' };
  let scheduled;
  const window = { ...eventTarget, setTimeout: (callback) => { scheduled = callback; return 1; }, clearTimeout: () => { scheduled = undefined; } };
  const storage = makeStorage();
  const sharedStorage = makeStorage();
  let logouts = 0;
  const auth = { isAuthenticated: true, logout: () => { logouts += 1; auth.isAuthenticated = false; } };
  const options = { document, window, storage, sharedStorage, getAuth: () => auth, subscribe: () => () => {}, now: () => time };
  const stop = startBackgroundLogout(options);
  return { document, storage, sharedStorage, auth, options, stop, listeners,
    move: (milliseconds) => { time += milliseconds; },
    count: () => logouts,
    fireTimer: () => scheduled?.(),
    visible: (visible) => { document.visibilityState = visible ? 'visible' : 'hidden'; listeners.visibilitychange(); },
  };
};

test('returning before 15 seconds keeps the session', () => {
  const f = fixture();
  f.visible(false);
  f.move(14999);
  f.visible(true);
  assert.equal(f.count(), 0);
  f.move(1000);
  f.visible(false);
  f.move(14999);
  f.visible(true);
  assert.equal(f.count(), 0);
  f.stop();
});

test('background timer signs out at 15 seconds if it is allowed to run', () => {
  const f = fixture();
  f.visible(false);
  f.move(15000);
  f.fireTimer();
  assert.equal(f.count(), 1);
  f.stop();
});

test('return at or after 15 seconds logs out even if timer was suspended', () => {
  for (const delay of [15000, 60000]) {
    const f = fixture();
    f.visible(false);
    f.move(delay);
    f.visible(true);
    assert.equal(f.count(), 1);
    f.stop();
  }
});

test('reopening after a closed page checks the persisted background time', () => {
  const f = fixture();
  f.visible(false);
  f.move(15000);
  f.stop();
  startBackgroundLogout({ ...f.options, storage: makeStorage() });
  assert.equal(f.count(), 1);
});

test('pagehide records the time even before visibility changes', () => {
  const f = fixture();
  f.listeners.pagehide();
  f.move(15000);
  f.stop();
  startBackgroundLogout({ ...f.options, storage: makeStorage() });
  assert.equal(f.count(), 1);
});

test('clock moving backwards fails closed', () => {
  const f = fixture();
  f.visible(false);
  f.move(-1);
  f.visible(true);
  assert.equal(f.count(), 1);
  f.stop();
});
