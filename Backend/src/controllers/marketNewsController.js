import axios from 'axios';
import MarketNews, { MarketNewsFeedState } from '../models/MarketNews.js';
import { OFFICIAL_NEWS_FEEDS } from '../services/marketNews.js';

let statusCache = null;
let statusRequest = null;
let exchangeCache = null;
let exchangeRequest = null;

export const listMarketNews = async (req, res, next) => {
  try {
    const [articles, feed] = await Promise.all([
      MarketNews.find().sort({ publishedAt: -1 }).limit(100).select('title source url publishedAt createdAt').lean(),
      MarketNewsFeedState.find({ _id: { $in: OFFICIAL_NEWS_FEEDS.map((source) => source.id) } }).lean(),
    ]);
    const sources = OFFICIAL_NEWS_FEEDS.map((source) => {
      const state = feed.find((entry) => entry._id === source.id);
      return { name: source.source, lastSuccessAt: state?.lastSuccessAt || null, lastFailureAt: state?.lastFailureAt || null };
    });
    return res.json({
      success: true,
      data: {
        articles, configured: true, sources,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getMarketStatus = async (req, res, next) => {
  try {
    const key = process.env.ALPHA_VANTAGE_API_KEY;
    if (!key) return res.status(503).json({ success: false, error: 'Market status is not configured.' });
    if (!statusCache || Date.now() - statusCache.fetchedAt >= 60000) {
      if (!statusRequest) {
        statusRequest = axios.get('https://www.alphavantage.co/query', {
          params: { function: 'MARKET_STATUS', apikey: key }, timeout: 20000,
        }).then((response) => {
          if (!Array.isArray(response.data?.markets)) throw new Error('Invalid market status response.');
          const markets = response.data.markets.map((market) => {
            const fields = ['market_type', 'region', 'primary_exchanges', 'local_open', 'local_close', 'current_status', 'notes'];
            if (!market || fields.some((field) => typeof market[field] !== 'string')) {
              throw new Error('Invalid market status response.');
            }
            return Object.fromEntries(fields.map((field) => [field, market[field]]));
          });
          statusCache = { markets, fetchedAt: Date.now() };
          return statusCache;
        }).finally(() => { statusRequest = null; });
      }
      await statusRequest;
    }
    return res.json({
      success: true,
      data: { markets: statusCache.markets, updatedAt: new Date(statusCache.fetchedAt).toISOString() },
    });
  } catch (error) {
    console.error('Market status provider request failed:', error.message);
    return res.status(503).json({ success: false, error: 'Market status is temporarily unavailable.' });
  }
};

export const getExchangeStatus = async (req, res) => {
  const token = process.env.TRADING_HOURS_API_TOKEN;
  if (!token) return res.status(503).json({ success: false, error: 'Exchange status is not configured.' });
  const markets = (process.env.TRADING_HOURS_MARKETS || 'us.nyse,jp.jpx').split(',')
    .map((item) => item.trim().toUpperCase()).filter(Boolean);
  if (!markets.length || markets.length > 50 || markets.some((item) => !/^[a-z0-9.]+$/i.test(item))) {
    console.error('TRADING_HOURS_MARKETS must contain 1–50 valid market IDs.');
    return res.status(503).json({ success: false, error: 'Exchange status configuration is invalid.' });
  }
  try {
    if (!exchangeCache || Date.now() - exchangeCache.fetchedAt >= 60000) {
      if (!exchangeRequest) {
        exchangeRequest = axios.get('https://api.tradinghours.com/v3/markets/status', {
          params: { fin_id: markets.join(',') },
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          timeout: 20000,
        }).then((response) => {
          if (!response.data?.data || typeof response.data.data !== 'object' || Array.isArray(response.data.data)) {
            throw new Error('Invalid exchange status response.');
          }
          const venues = Object.values(response.data.data).map((venue) => {
            if (!venue || typeof venue.fin_id !== 'string' || typeof venue.exchange !== 'string'
              || !['Open', 'Closed'].includes(venue.status)
              || (venue.next_bell && (typeof venue.next_bell !== 'string' || !Number.isFinite(Date.parse(venue.next_bell))))
              || (venue.market !== null && typeof venue.market !== 'string')
              || (venue.reason !== null && typeof venue.reason !== 'string')) {
              throw new Error('Invalid exchange status response.');
            }
            return {
              id: venue.fin_id, exchange: venue.exchange, market: venue.market,
              status: venue.status, reason: venue.reason, nextBell: venue.next_bell,
              timezone: venue.timezone,
            };
          });
          if (venues.length !== markets.length
            || new Set(venues.map((venue) => venue.id.toUpperCase())).size !== markets.length
            || venues.some((venue) => !markets.includes(venue.id.toUpperCase()))) {
            throw new Error('Incomplete exchange status response.');
          }
          exchangeCache = { venues, fetchedAt: Date.now() };
          return exchangeCache;
        }).finally(() => { exchangeRequest = null; });
      }
      await exchangeRequest;
    }
    return res.json({
      success: true,
      data: { venues: exchangeCache.venues, updatedAt: new Date(exchangeCache.fetchedAt).toISOString() },
    });
  } catch {
    console.error('TradingHours exchange status request failed.');
    return res.status(503).json({ success: false, error: 'Exchange status is temporarily unavailable.' });
  }
};
