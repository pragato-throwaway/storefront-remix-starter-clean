import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { createClient, TestClient } from './utils/client';
import { cookieHeader, isHtml } from './utils/helpers';

/**
 * The storefront's account area is protected by the commerce API session that
 * is proxied through the app's own cookie session.
 */
describe('Authentication & account area', () => {
  let client: TestClient;

  beforeAll(async () => {
    client = await createClient();
  });
  afterAll(async () => {
    await client.close();
  });

  it('GET /account redirects anonymous visitors to /sign-in', async () => {
    const res = await client.get('/account').redirects(0);
    expect([302, 303]).toContain(res.status);
    expect(res.headers['location']).toContain('/sign-in');
  });

  it('GET /account/history redirects anonymous visitors away', async () => {
    const res = await client.get('/account/history').redirects(0);
    expect([302, 303]).toContain(res.status);
    expect(res.headers['location']).toBeTruthy();
  });

  it('POST /sign-in with invalid credentials is rejected', async () => {
    const res = await client
      .post('/sign-in')
      .type('form')
      .redirects(0)
      .send({
        email: `nobody_${Date.now()}@example.com`,
        password: `wrong_${Date.now()}`,
      });
    expect(res.status).toBe(401);
    // A rejected login must never hand out an authenticated session.
    const cookie = cookieHeader(res);
    const account = await client
      .get('/account')
      .set('Cookie', cookie)
      .redirects(0);
    expect([302, 303]).toContain(account.status);
    expect(account.headers['location']).toContain('/sign-in');
  });

  it('POST /sign-in with the demo credentials either signs in or is rejected', async () => {
    const res = await client
      .post('/sign-in')
      .type('form')
      .redirects(0)
      .send({ email: 'test@vendure.io', password: 'test' });
    expect([302, 303, 401]).toContain(res.status);

    if (res.status !== 401) {
      expect(res.headers['location']).toContain('/account');
      const cookie = cookieHeader(res);
      const account = await client
        .get('/account')
        .set('Cookie', cookie)
        .redirects(0);
      expect(account.status).toBe(200);
      expect(isHtml(account)).toBe(true);
    }
  });

  it('POST /sign-up rejects a mismatched password confirmation', async () => {
    const res = await client
      .post('/sign-up')
      .type('form')
      .redirects(0)
      .send({
        email: `signup_${Date.now()}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        password: 'test1234',
        repeatPassword: 'different1234',
      });
    // The action returns validation errors (rendered document) instead of
    // redirecting to the success page.
    expect(res.status).toBeLessThan(400);
    expect(res.headers['location'] ?? '').not.toContain('/sign-up/success');
  });

  it('POST /sign-up with a unique email address is accepted or reports an error', async () => {
    const res = await client
      .post('/sign-up')
      .type('form')
      .redirects(0)
      .send({
        email: `signup_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)}@example.com`,
        firstName: 'Test',
        lastName: 'User',
        password: 'test1234',
        repeatPassword: 'test1234',
      });
    // On a writable API the action redirects to /sign-up/success; on a
    // read-only/demo API it re-renders the form with an error message.
    expect(res.status).toBeLessThan(400);
    if (res.status === 302 || res.status === 303) {
      expect(res.headers['location']).toContain('/sign-up');
    } else {
      expect(isHtml(res)).toBe(true);
    }
  });

  it('POST /api/logout clears the session and redirects home', async () => {
    const res = await client
      .post('/api/logout')
      .type('form')
      .redirects(0)
      .send({});
    expect([302, 303]).toContain(res.status);
    expect(res.headers['location']).toBe('/');

    const cookie = cookieHeader(res);
    const account = await client
      .get('/account')
      .set('Cookie', cookie)
      .redirects(0);
    expect([302, 303]).toContain(account.status);
    expect(account.headers['location']).toContain('/sign-in');
  });

  it('GET /verify without a token renders an error state instead of crashing', async () => {
    const res = await client.get('/verify');
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
  });
});
