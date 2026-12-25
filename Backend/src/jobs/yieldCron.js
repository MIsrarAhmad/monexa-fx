// Backend/src/jobs/yieldCron.js
import cron from 'node-cron';
import { processDailyYields } from '../services/yieldService.js';
import { processAccountReminders } from '../services/accountReminders.js';
import { processWithdrawalIssueNotices } from '../services/withdrawalIssueNotices.js';
import { processAnnouncementDispatches } from '../services/announcementDispatches.js';
import { fetchMarketNews, fetchOfficialMarketNews, processMarketNewsNotifications } from '../services/marketNews.js';

export const initYieldCron = () => {
  cron.schedule('*/5 * * * *', async () => {
    try {
      await fetchOfficialMarketNews();
    } catch (error) {
      console.error('Official news fetch failed:', error.message);
    }
    if (process.env.ALPHA_VANTAGE_API_KEY) {
      try {
        await fetchMarketNews();
      } catch (error) {
        console.error('Market news fetch failed:', error.message);
      }
    }
  }, { timezone: 'UTC', noOverlap: true });

  cron.schedule('* * * * *', async () => {
    try {
      for (let index = 0; index < 5; index += 1) await processMarketNewsNotifications();
    } catch (error) {
      console.error('Market news delivery failed:', error.message);
    }
  }, { timezone: 'UTC', noOverlap: true });

  cron.schedule('* * * * *', async () => {
    try {
      await processDailyYields();
    } catch (error) {
      console.error('Yield and referral schedule failed:', error.message);
    }
  }, { timezone: 'UTC', noOverlap: true });

  cron.schedule('* * * * *', async () => {
    try {
      await processAnnouncementDispatches();
    } catch (error) {
      console.error('Announcement delivery schedule failed:', error.message);
    }
  }, { timezone: 'UTC', noOverlap: true });

  cron.schedule('*/5 * * * *', async () => {
    try {
      await processAccountReminders();
    } catch (error) {
      console.error('Account reminder schedule failed:', error.message);
    }
  }, { timezone: 'UTC', noOverlap: true });

  cron.schedule('* * * * *', async () => {
    try {
      await processWithdrawalIssueNotices();
    } catch (error) {
      console.error('Withdrawal issue notice schedule failed:', error.message);
    }
  }, { timezone: 'UTC', noOverlap: true });

  console.log('Yield and referral schedules initialized (checked every minute; payouts remain 24-hourly).');
};