import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';
import authRoutes from '../routes/authRoutes.js';
import generateToken from '../utils/generateTokens.js';

test('logout revokes only the current token, including legacy tokens', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  const revoked = new Set();
  t.mock.method(RevokedToken, 'exists', async ({ hash }) => revoked.has(hash));
  t.mock.method(RevokedToken, 'updateOne', async ({ hash }, update) => {
    assert.ok(update.$setOnInsert.expiresAt instanceof Date);
    revoked.add(hash);
  });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'user-id', role: 'user' }) }));
  const app = express();
  app.use('/auth', authRoutes);
  app.get('/protected', (await import('../middleware/authMiddleware.js')).protect, (req, res) => res.sendStatus(204));
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}`;
  const first = jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const second = generateToken('user-id');
  const request = (path, token, method = 'GET') => fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await request('/protected', first)).status, 204);
  assert.equal((await request('/auth/logout', first, 'POST')).status, 200);
  assert.equal((await request('/protected', first)).status, 401);
  assert.equal((await request('/protected', second)).status, 204);
  assert.notEqual(generateToken('user-id'), generateToken('user-id'));
});

test('authentication fails closed when revocation lookup is unavailable', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  t.mock.method(RevokedToken, 'exists', async () => { throw new Error('test database failure'); });
  const { protect } = await import('../middleware/authMiddleware.js');
  const token = jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await protect({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('must not authenticate'));
  assert.equal(res.code, 503);
});

test('failed revocation is reported rather than acknowledged as successful', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  t.mock.method(RevokedToken, 'exists', async () => false);
  t.mock.method(RevokedToken, 'updateOne', async () => { throw new Error('test database failure'); });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'user-id', role: 'user' }) }));
  const app = express();
  app.use('/auth', authRoutes);
  app.use((error, req, res, next) => res.status(503).json({ error: error.message }));
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const token = generateToken('user-id');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 503);
});
