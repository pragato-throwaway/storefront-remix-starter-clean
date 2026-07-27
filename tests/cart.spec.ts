import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { createClient, TestClient } from './utils/client';
import { cookieHeader, discoverCatalog, type Catalog } from './utils/helpers';

/**
 * The cart lives behind the `/api/active-order` Remix resource route, which
 * accepts urlencoded form posts and answers with JSON.
 */
describe('Cart resource route (/api/active-order)', () => {
  let client: TestClient;
  let catalog: Catalog;
  let cookie = '';

  beforeAll(async () => {
    client = await createClient();
    catalog = await discoverCatalog(client);
    const home = await client.get('/');
    cookie = cookieHeader(home);
  });
  afterAll(async () => {
    await client.close();
  });

  it('GET /api/active-order returns JSON for a fresh session', async () => {
    const res = await client.get('/api/active-order').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toHaveProperty('activeOrder');
    cookie = cookieHeader(res, cookie);
  });

  it('adds an item to the order and returns the updated order', async () => {
    expect(catalog.variantId).toBeTruthy();
    const res = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({
        action: 'addItemToOrder',
        variantId: catalog.variantId!,
        quantity: '2',
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    const order = res.body.activeOrder;
    expect(order).toBeTruthy();
    expect(typeof order.code).toBe('string');
    expect(typeof order.totalQuantity).toBe('number');
    expect(order.totalQuantity).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(order.lines)).toBe(true);
    expect(order.lines.length).toBeGreaterThan(0);
    expect(typeof order.totalWithTax).toBe('number');
    cookie = cookieHeader(res, cookie);
  });

  it('persists the order across requests via the session cookie', async () => {
    const res = await client.get('/api/active-order').set('Cookie', cookie);
    expect(res.status).toBe(200);
    const order = res.body.activeOrder;
    expect(order).toBeTruthy();
    expect(order.totalQuantity).toBeGreaterThanOrEqual(2);
    cookie = cookieHeader(res, cookie);
  });

  it('adjusts the quantity of an order line', async () => {
    const current = await client.get('/api/active-order').set('Cookie', cookie);
    cookie = cookieHeader(current, cookie);
    const line = current.body.activeOrder?.lines?.[0];
    expect(line).toBeTruthy();

    const res = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({ action: 'adjustItem', lineId: line.id, quantity: '3' });
    expect(res.status).toBe(200);
    const updated = res.body.activeOrder.lines.find(
      (l: any) => l.id === line.id,
    );
    expect(updated).toBeTruthy();
    expect(updated.quantity).toBe(3);
    cookie = cookieHeader(res, cookie);
  });

  it('removes an order line', async () => {
    const current = await client.get('/api/active-order').set('Cookie', cookie);
    cookie = cookieHeader(current, cookie);
    const line = current.body.activeOrder?.lines?.[0];
    expect(line).toBeTruthy();

    const res = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({ action: 'removeItem', lineId: line.id });
    expect(res.status).toBe(200);
    const remaining = res.body.activeOrder?.lines ?? [];
    expect(remaining.some((l: any) => l.id === line.id)).toBe(false);
    cookie = cookieHeader(res, cookie);
  });

  it('sets the customer details on the order', async () => {
    // Ensure the session has an order to attach the customer to.
    const add = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({
        action: 'addItemToOrder',
        variantId: catalog.variantId!,
        quantity: '1',
      });
    cookie = cookieHeader(add, cookie);

    const emailAddress = `cart_${Date.now()}@example.com`;
    const res = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({
        action: 'setOrderCustomer',
        emailAddress,
        firstName: 'Test',
        lastName: `User${Date.now()}`,
      });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('activeOrder');
    cookie = cookieHeader(res, cookie);
  });

  it('ignores an unknown cart action but still returns the order JSON', async () => {
    const res = await client
      .post('/api/active-order')
      .set('Cookie', cookie)
      .type('form')
      .send({ action: `bogus_${Date.now()}` });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toHaveProperty('activeOrder');
  });
});
