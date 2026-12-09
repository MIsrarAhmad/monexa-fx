import test from 'node:test';
import assert from 'node:assert/strict';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { reviewKyc } from '../controllers/kycController.js';

const invoke = async (handler, body, userId = 'user-id') => {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await handler({ body, params: { userId } }, res);
  return res;
};

test('only a newly approved KYC review notifies admins', async (t) => {
  const user = {
    _id: 'user-id',
    name: 'Verified User',
    email: 'verified@example.invalid',
    kycStatus: 'PENDING',
    kycDetails: { rejectionReason: '' },
    async save() {},
  };
  t.mock.method(User, 'findById', async () => user);
  t.mock.method(User, 'find', () => ({ select: async () => [{ _id: 'admin-id' }] }));
  const notifications = [];
  t.mock.method(Notification, 'create', async (data) => {
    notifications.push(data);
    return { ...data, _id: 'notification-id' };
  });
  t.mock.method(PushSubscription, 'find', async () => []);

  assert.equal((await invoke(reviewKyc, { action: 'APPROVE' })).statusCode, 200);
  assert.equal((await invoke(reviewKyc, { action: 'APPROVE' })).statusCode, 200);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, 'KYC_VERIFIED');
  assert.match(notifications[0].message, /Verified User/);
});
