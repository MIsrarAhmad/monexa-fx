import axios from 'axios';
import mongoose from 'mongoose';
import MarketNews, { MarketNewsFeedState } from '../models/MarketNews.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { deliverNotificationPush } from './notificationService.js';

const API_URL = 'https://www.alphavantage.co/query';
const parseTime = (value) => {
  if (typeof value !== 'string' || !/^\d{8}T\d{6}$/.test(value)) return null;
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) || date.toISOString().replace(/[-:]/g, '').slice(0, 15) !== value
    ? null : date;
};

export const normalizeNewsArticle = (item) => {
  if (!item || typeof item.url !== 'string' || typeof item.title !== 'string' || typeof item.source !== 'string') return null;
  let url;
  try {
    url = new URL(item.url);
  } catch {
    return null;
  }
  const publishedAt = parseTime(item.time_published);
  const title = item.title.trim();
  const source = item.source.trim();
  if (!['http:', 'https:'].includes(url.protocol) || !publishedAt || !title || !source
    || item.url.length > 2048 || title.length > 500 || source.length > 200) return null;
  const normalizedUrl = url.toString();
  if (normalizedUrl.length > 2048) return null;
  return { url: normalizedUrl, title, source, publishedAt };
};

export const fetchMarketNews = async () => {
  const key = process.env.ALPHA_VANTAGE_API_KEY;
  if (!key) throw new Error('Market news is not configured: ALPHA_VANTAGE_API_KEY is missing.');
  try {
    const response = await axios.get(API_URL, {
      params: { function: 'NEWS_SENTIMENT', sort: 'LATEST', limit: 1000, apikey: key },
      timeout: 20000,
    });
    if (!Array.isArray(response.data?.feed)) throw new Error('Market news provider returned an unavailable or invalid response.');
    if (response.data.feed.length >= 1000) {
      console.warn('Market news provider returned the maximum 1000 articles; earlier articles may be missing.');
    }
    const articles = response.data.feed.map(normalizeNewsArticle);
    const invalid = articles.filter((article) => !article).length;
    if (invalid) console.warn(`Market news provider returned ${invalid} invalid articles.`);
    for (const article of articles.filter(Boolean)) {
      await MarketNews.updateOne({ url: article.url }, { $setOnInsert: article }, { upsert: true });
    }
    await MarketNewsFeedState.updateOne({ _id: 'news' }, { $set: { lastSuccessAt: new Date() } }, { upsert: true });
    return articles.length - invalid;
  } catch (error) {
    await MarketNewsFeedState.updateOne({ _id: 'news' }, { $set: { lastFailureAt: new Date() } }, { upsert: true });
    throw error;
  }
};

export const processMarketNewsNotifications = async () => {
  const article = await MarketNews.findOne({ pending: true }).sort({ createdAt: 1, _id: 1 }).lean();
  if (!article) return;
  const session = await mongoose.startSession();
  let pushes = [];
  try {
    await session.withTransaction(async () => {
      pushes = [];
      const current = await MarketNews.findOneAndUpdate(
        { _id: article._id, pending: true },
        { $inc: { revision: 1 } },
        { returnDocument: 'after', session }
      );
      if (!current) return;
      const filter = {
        role: 'user',
        $or: [{ createdAt: { $lte: current.createdAt } }, { createdAt: { $exists: false } }],
        ...(current.cursor ? { _id: { $gt: current.cursor } } : {}),
      };
      const users = await User.find(filter).select('_id').sort({ _id: 1 }).limit(100).session(session).lean();
      for (const user of users) {
        const notification = new Notification({
          user: user._id,
          type: 'MARKET_NEWS',
          title: current.title.slice(0, 100),
          message: `${current.source}: ${current.title}`.slice(0, 300),
          url: '/news',
        });
        await notification.save({ session });
        pushes.push({ userId: user._id, notification });
      }
      if (users.length) current.cursor = users[users.length - 1]._id;
      if (users.length < 100) current.pending = false;
      await current.save({ session });
    });
  } finally {
    await session.endSession();
  }
  for (const { userId, notification } of pushes) deliverNotificationPush(userId, notification);
};
