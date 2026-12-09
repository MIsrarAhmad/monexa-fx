// Backend/src/jobs/yieldCron.js
import cron from 'node-cron';
import { processDailyYields } from '../services/yieldService.js';
import { processAccountReminders } from '../services/accountReminders.js';
import { processWithdrawalIssueNotices } from '../services/withdrawalIssueNotices.js';
import { processAnnouncementDispatches } from '../services/announcementDispatches.js';

export const initYieldCron = () => {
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