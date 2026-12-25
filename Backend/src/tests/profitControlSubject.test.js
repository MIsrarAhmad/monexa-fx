import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { AnnouncementDelivery, AnnouncementDispatch } from '../models/AnnouncementDispatch.js';
import { ProfitControl, ProfitControlEvent } from '../models/ProfitControl.js';
import { updateProfitControl } from '../controllers/profitControlController.js';
import { setProfitControl, DEFAULT_PROFIT_PAUSE_SUBJECT } from '../services/profitControl.js';

const requestId = 'c63f1cbb-5838-4ed9-b876-417300ec53a5';
const adminId = new mongoose.Types.ObjectId();
const message = 'Market holiday update.';

test('pause queues the subject and preserves it when retrying the same request', async (t) => {
  const session = { withTransaction: async (callback) => callback(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(ProfitControl, 'updateOne', async () => {});
  let event;
  t.mock.method(ProfitControlEvent, 'findOne', () => ({ session: async () => event }));
  t.mock.method(ProfitControl, 'findByIdAndUpdate', async () => ({ paused: false, save: async () => {} }));
  t.mock.method(User, 'find', () => ({ select: () => ({ session: () => ({ lean: async () => [{ _id: new mongoose.Types.ObjectId() }] }) }) }));
  const dispatch = t.mock.method(AnnouncementDispatch, 'create', async ([value]) => [{ ...value, _id: new mongoose.Types.ObjectId() }]);
  t.mock.method(AnnouncementDelivery, 'insertMany', async () => []);
  t.mock.method(ProfitControlEvent, 'create', async ([value]) => { event = value; return [event]; });

  const payload = { requestId, adminId, paused: true, subject: 'Market holiday', message };
  assert.equal(await setProfitControl(payload), event);
  assert.equal(dispatch.mock.calls[0].arguments[0][0].title, payload.subject);
  assert.equal(event.subject, payload.subject);
  assert.equal(await setProfitControl(payload), event);
  await assert.rejects(setProfitControl({ ...payload, subject: 'Different subject' }), { status: 409 });
  assert.equal(dispatch.mock.callCount(), 1);
});

test('legacy pause retries retain the original default subject', async (t) => {
  const session = { withTransaction: async (callback) => callback(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(ProfitControl, 'updateOne', async () => {});
  const legacyEvent = { admin: adminId, user: null, paused: true, message };
  t.mock.method(ProfitControlEvent, 'findOne', () => ({ session: async () => legacyEvent }));
  assert.equal(await setProfitControl({ requestId, adminId, paused: true, message }), legacyEvent);
  await assert.rejects(
    setProfitControl({ requestId, adminId, paused: true, message, subject: 'Different subject' }),
    { status: 409 }
  );
  assert.equal(DEFAULT_PROFIT_PAUSE_SUBJECT, 'Profit temporarily paused');
});

test('invalid subjects are rejected before changing profit control', async () => {
  for (const subject of ['', 'ab', 'x'.repeat(101), 'News\r\nExtra']) {
    const req = { body: { requestId, paused: true, subject, message }, params: {}, user: { _id: adminId } };
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await updateProfitControl(req, res, (error) => { throw error; });
    assert.equal(res.code, 400);
    assert.match(res.body.error, /subject/);
  }
});
