import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import { SqliteSyncStore } from '../src/store.ts';

describe('revocable device pairing (16.3)', () => {
  test('master token mints 8-char code, device pairs, syncs, lists, and loses access upon revoke', async () => {
    let nowMs = Date.parse('2026-12-10T10:00:00.000Z');
    const store = new SqliteSyncStore(':memory:');
    const app = createApp({
      store,
      authToken: 'master-secret-token',
      rateLimit: { maxRequests: 100, windowMs: 60_000, now: () => nowMs },
    });

    // 1. Unauthenticated cannot mint pairing code.
    const unauth = await app.request('/api/devices/pair-code', { method: 'POST' });
    expect(unauth.status).toBe(401);

    // 2. Master token mints an 8-char pairing code valid for 10 min.
    const codeRes = await app.request('/api/devices/pair-code', {
      method: 'POST',
      headers: { Authorization: 'Bearer master-secret-token' },
    });
    expect(codeRes.status).toBe(201);
    const { code, expiresAt } = (await codeRes.json()) as { code: string; expiresAt: string };
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    expect(Date.parse(expiresAt) - nowMs).toBe(10 * 60_000);

    // 3. New device exchanges code for a revocable device token without needing master token.
    const pairRes = await app.request('/api/devices/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name: 'iPhone de Antonio' }),
    });
    expect(pairRes.status).toBe(201);
    const paired = (await pairRes.json()) as { id: string; name: string; token: string };
    expect(paired.name).toBe('iPhone de Antonio');
    expect(paired.token.startsWith('klg_')).toBe(true);

    // Reusing the same code fails.
    const reuseRes = await app.request('/api/devices/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name: 'Intruder' }),
    });
    expect(reuseRes.status).toBe(401);

    // 4. Device token authorizes sync endpoints just like the master token...
    const pullOk = await app.request('/api/sync/pull?afterSeq=0', {
      headers: { Authorization: `Bearer ${paired.token}` },
    });
    expect(pullOk.status).toBe(200);

    // ...but cannot mint new pairing codes.
    const deviceMint = await app.request('/api/devices/pair-code', {
      method: 'POST',
      headers: { Authorization: `Bearer ${paired.token}` },
    });
    expect(deviceMint.status).toBe(403);

    // 5. GET /api/devices lists the paired device.
    const listRes = await app.request('/api/devices', {
      headers: { Authorization: 'Bearer master-secret-token' },
    });
    expect(listRes.status).toBe(200);
    const { devices } = (await listRes.json()) as { devices: { id: string; name: string; revokedAt?: string }[] };
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ id: paired.id, name: 'iPhone de Antonio' });

    // 6. DELETE /api/devices/:id revokes it immediately.
    const revokeRes = await app.request(`/api/devices/${paired.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer master-secret-token' },
    });
    expect(revokeRes.status).toBe(200);

    const pullAfterRevoke = await app.request('/api/sync/pull?afterSeq=0', {
      headers: { Authorization: `Bearer ${paired.token}` },
    });
    expect(pullAfterRevoke.status).toBe(401);

    // 7. Expired pairing code is rejected.
    const codeRes2 = await app.request('/api/devices/pair-code', {
      method: 'POST',
      headers: { Authorization: 'Bearer master-secret-token' },
    });
    const { code: code2 } = (await codeRes2.json()) as { code: string };
    nowMs += 11 * 60_000;
    const expiredRes = await app.request('/api/devices/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code2, name: 'Late phone' }),
    });
    expect(expiredRes.status).toBe(401);
  });
});
