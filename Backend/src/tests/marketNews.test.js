import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import axios from 'axios';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import MarketNews, { MarketNewsFeedState } from '../models/MarketNews.js';
import { fetchMarketNews, fetchOfficialMarketNews, normalizeNewsArticle, OFFICIAL_NEWS_FEEDS, parseOfficialNews, processMarketNewsNotifications } from '../services/marketNews.js';
import { getExchangeStatus, listMarketNews } from '../controllers/marketNewsController.js';

const uri = process.env.MONEXA_TEST_MONGO_URI;
const sample = {
  url: 'https://example.invalid/markets/test-news',
  title: 'Market headline',
  source: 'Example',
  time_published: '20261225T120000',
};

test('news accepts valid source links and rejects invalid dates or unsafe URLs', () => {
  assert.equal(normalizeNewsArticle(sample).publishedAt.toISOString(), '2026-12-25T12:00:00.000Z');
  assert.equal(normalizeNewsArticle({ ...sample, url: 'javascript:alert(1)' }), null);
  assert.equal(normalizeNewsArticle({ ...sample, time_published: '20260230T120000' }), null);
});

const rss = (items) => `<?xml version="1.0"?><rss><channel>${items.map(({ title, url, date }) => (
  `<item><title><![CDATA[${title}]]></title><link>${url}</link><pubDate>${date}</pubDate></item>`
)).join('')}</channel></rss>`;
const fedArticle = {
  title: 'Interest rate announcement',
  url: 'https://www.federalreserve.gov/newsevents/test-old.htm',
  date: 'Fri, 25 Dec 2026 10:00:00 GMT',
};
const secArticle = {
  title: 'Securities announcement',
  url: 'https://www.sec.gov/newsroom/press-releases/test-old',
  date: 'Fri, 25 Dec 2026 10:00:00 GMT',
};

test('official RSS accepts valid headlines and rejects unsafe XML or links', () => {
  const [feed] = OFFICIAL_NEWS_FEEDS;
  assert.equal(parseOfficialNews(rss([fedArticle]), feed)[0].source, 'Federal Reserve');
  assert.throws(() => parseOfficialNews('<!DOCTYPE rss><rss/>', feed), /Invalid RSS/);
  assert.throws(() => parseOfficialNews(rss([{ ...fedArticle, url: 'https://example.invalid/' }]), feed), /no valid items/);
  assert.throws(() => parseOfficialNews(rss([{ ...fedArticle, date: 'invalid' }]), feed), /no valid items/);
});

test('news response reports official source health without an API key', async (t) => {
  const updated = new Date('2026-12-25T10:00:00Z');
  t.mock.method(MarketNews, 'find', () => ({ sort: () => ({ limit: () => ({ select: () => ({ lean: async () => [] }) }) }) }));
  t.mock.method(MarketNewsFeedState, 'find', () => ({ lean: async () => [{ _id: 'rss-fed', lastSuccessAt: updated }] }));
  const res = { json(body) { this.body = body; } };
  await listMarketNews({}, res, (error) => { throw error; });
  assert.equal(res.body.data.configured, true);
  assert.equal(res.body.data.sources[0].lastSuccessAt, updated);
  assert.equal(res.body.data.sources[1].lastSuccessAt, null);
});

test('exchange status uses the provider token and exposes verified next bell', async (t) => {
  const previousToken = process.env.TRADING_HOURS_API_TOKEN;
  const previousMarkets = process.env.TRADING_HOURS_MARKETS;
  process.env.TRADING_HOURS_API_TOKEN = 'test-token';
  process.env.TRADING_HOURS_MARKETS = 'us.nyse';
  t.after(() => {
    if (previousToken === undefined) delete process.env.TRADING_HOURS_API_TOKEN;
    else process.env.TRADING_HOURS_API_TOKEN = previousToken;
    if (previousMarkets === undefined) delete process.env.TRADING_HOURS_MARKETS;
    else process.env.TRADING_HOURS_MARKETS = previousMarkets;
  });
  const request = t.mock.method(axios, 'get', async () => ({ data: { data: {
    'US.NYSE': {
      fin_id: 'US.NYSE', exchange: 'NYSE', market: 'Canonical', status: 'Closed',
      reason: 'Holiday', next_bell: '2026-12-28T09:30:00-05:00', timezone: 'America/New_York',
    },
  } } }));
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getExchangeStatus({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.venues[0].nextBell, '2026-12-28T09:30:00-05:00');
  assert.equal(res.body.data.venues[0].reason, 'Holiday');
  assert.equal(request.mock.calls[0].arguments[1].headers.Authorization, 'Bearer test-token');
});

test('news polling deduplicates articles and creates one notification per existing user', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const previousKey = process.env.ALPHA_VANTAGE_API_KEY;
  process.env.ALPHA_VANTAGE_API_KEY = 'test-key';
  const ids = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  t.after(async () => {
    await Notification.deleteMany({ user: { $in: ids } });
    await MarketNews.deleteOne({ url: sample.url });
    await MarketNewsFeedState.deleteOne({ _id: 'news' });
    await User.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
    if (previousKey === undefined) delete process.env.ALPHA_VANTAGE_API_KEY;
    else process.env.ALPHA_VANTAGE_API_KEY = previousKey;
  });

  await User.create(ids.map((_id, index) => ({
    _id, name: `News Test ${index}`, email: `${_id}@example.invalid`, password: 'testing123',
    referralCode: String(_id), role: index === 2 ? 'admin' : 'user',
  })));
  const request = t.mock.method(axios, 'get', async () => ({ data: { feed: [sample] } }));
  assert.equal(await fetchMarketNews(), 1);
  assert.equal(await fetchMarketNews(), 1);
  assert.equal(request.mock.callCount(), 2);
  assert.equal(await MarketNews.countDocuments({ url: sample.url }), 1);
  assert.ok((await MarketNewsFeedState.findById('news')).lastSuccessAt);
  await Promise.all([processMarketNewsNotifications(), processMarketNewsNotifications()]);
  assert.equal(await Notification.countDocuments({ user: { $in: ids }, type: 'MARKET_NEWS' }), 2);
  assert.equal(await Notification.countDocuments({ user: ids[2], type: 'MARKET_NEWS' }), 0);
  assert.equal((await MarketNews.findOne({ url: sample.url })).pending, false);
  await processMarketNewsNotifications();
  assert.equal(await Notification.countDocuments({ user: { $in: ids }, type: 'MARKET_NEWS' }), 2);
});

test('official feed backfill is silent and later articles notify once', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const ids = Array.from({ length: 2 }, () => new mongoose.Types.ObjectId());
  const newer = { ...fedArticle, url: 'https://www.federalreserve.gov/newsevents/test-new.htm', title: 'New policy announcement' };
  const urls = [fedArticle.url, secArticle.url, newer.url];
  t.after(async () => {
    await Notification.deleteMany({ user: { $in: ids } });
    await MarketNews.deleteMany({ url: { $in: urls } });
    await MarketNewsFeedState.deleteMany({ _id: { $in: OFFICIAL_NEWS_FEEDS.map((feed) => feed.id) } });
    await User.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
  });
  await User.create(ids.map((_id) => ({
    _id, name: 'Official News Test', email: `${_id}@example.invalid`, password: 'testing123',
    referralCode: String(_id), role: 'user',
  })));
  let includeNew = false;
  let failSec = false;
  t.mock.method(axios, 'get', async (url) => {
    if (url === OFFICIAL_NEWS_FEEDS[0].url) return { data: rss(includeNew ? [fedArticle, newer] : [fedArticle]) };
    if (failSec) throw new Error('test failure');
    return { data: rss([secArticle]) };
  });
  await fetchOfficialMarketNews();
  assert.equal(await MarketNews.countDocuments({ url: { $in: urls }, pending: true }), 0);
  assert.equal(await MarketNews.countDocuments({ url: { $in: urls } }), 2);
  includeNew = true;
  failSec = true;
  await fetchOfficialMarketNews();
  assert.ok((await MarketNewsFeedState.findById('rss-sec')).lastFailureAt);
  assert.equal(await MarketNews.countDocuments({ url: newer.url, pending: true }), 1);
  await Promise.all([processMarketNewsNotifications(), processMarketNewsNotifications()]);
  assert.equal(await Notification.countDocuments({ user: { $in: ids }, type: 'MARKET_NEWS' }), 2);
  await fetchOfficialMarketNews();
  assert.equal(await MarketNews.countDocuments({ url: newer.url, pending: true }), 0);
});
