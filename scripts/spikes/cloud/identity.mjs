// Offline verifier contract against asymmetric fixture keys. Uses the root Bun install.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } =
  createRequire(new URL('../../../node_modules/.bun/fixture.cjs', import.meta.url))('jose');

const issuer = 'https://fixture.invalid/auth/v1';
const now = new Date('2026-12-11T12:00:00Z');
const seconds = now.getTime() / 1000;
const owner = randomUUID();
const guest = randomUUID();
const session = randomUUID();
const key = await generateKeyPair('ES256');
const jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(key.publicKey), kid: 'fixture', alg: 'ES256' }] });
const seats = new Map([['campaign/h0', owner]]);
const activeSessions = new Map([[session, owner]]);

function issue(overrides = {}, signingKey = key.privateKey) {
  return new SignJWT({ iss: issuer, aud: 'authenticated', exp: seconds + 60, sub: owner, session_id: session,
    user_metadata: { operator: true }, ...overrides })
    .setProtectedHeader({ alg: 'ES256', kid: 'fixture' }).sign(signingKey);
}

async function seatRead(token, binding) {
  const { payload } = await jwtVerify(token, jwks, {
    issuer, audience: 'authenticated', algorithms: ['ES256'], currentDate: now,
    requiredClaims: ['sub', 'session_id', 'exp'],
  });
  return activeSessions.get(payload.session_id) === payload.sub && seats.get(binding) === payload.sub;
}

const valid = await issue();
assert.equal(await seatRead(valid, 'campaign/h0'), true);
assert.equal(await seatRead(valid, 'other/h0'), false);
const guestSession = randomUUID();
activeSessions.set(guestSession, guest);
assert.equal(await seatRead(await issue({ sub: guest, session_id: guestSession }), 'campaign/h0'), false);
for (const overrides of [{ iss: 'https://wrong.invalid' }, { aud: 'worker' }, { exp: seconds }]) {
  const token = await issue(overrides);
  await assert.rejects(seatRead(token, 'campaign/h0'), /claim|timestamp/i);
}
const otherKey = await generateKeyPair('ES256');
await assert.rejects(seatRead(await issue({}, otherKey.privateKey), 'campaign/h0'), /signature/i);
activeSessions.delete(session);
assert.equal(await seatRead(valid, 'campaign/h0'), false);
console.log('PASS owner, foreign game, other account, issuer, audience, expiry, signature, revoked session');
