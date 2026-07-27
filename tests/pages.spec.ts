import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { createClient, TestClient } from './utils/client';
import {
  discoverCatalog,
  extractProductSlugs,
  isHtml,
  type Catalog,
} from './utils/helpers';

describe('Storefront pages (SSR)', () => {
  let client: TestClient;
  let catalog: Catalog;

  beforeAll(async () => {
    client = await createClient();
    catalog = await discoverCatalog(client);
  });
  afterAll(async () => {
    await client.close();
  });

  it('GET / returns server-rendered HTML for the storefront', async () => {
    const res = await client.get('/');
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(res.text).toMatch(/<!DOCTYPE html>/i);
    expect(res.text).toContain('<html');
    // The root layout always renders the header logo and a search form.
    expect(res.text).toContain('/cube-logo-small.webp');
    expect(res.text).toMatch(/action="\/search"/);
    // Collections are loaded from the commerce API and linked in the header.
    expect(res.text).toMatch(/\/collections\//);
  });

  it('GET /search returns a product listing page', async () => {
    const res = await client.get('/search');
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(extractProductSlugs(res.text).length).toBeGreaterThan(0);
  });

  it('GET /search?q=<term> renders the searched term', async () => {
    const term = catalog.productSlug ?? 'shirt';
    const res = await client.get(`/search?q=${encodeURIComponent(term)}`);
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(res.text).toContain(term);
  });

  it('GET /collections/:slug renders a dynamic collection route', async () => {
    expect(catalog.collectionSlug).toBeTruthy();
    const res = await client.get(`/collections/${catalog.collectionSlug}`);
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(res.text).toContain(catalog.collectionSlug!);
  });

  it('GET /products/:slug renders a dynamic product detail route', async () => {
    expect(catalog.productSlug).toBeTruthy();
    const res = await client.get(`/products/${catalog.productSlug}`);
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    // The add-to-cart form posts to the cart resource route.
    expect(res.text).toContain('/api/active-order');
    expect(res.text).toMatch(/name="variantId"/);
  });

  it('GET /products/<unknown slug> returns 404', async () => {
    const res = await client.get(`/products/does-not-exist-${Date.now()}`);
    expect(res.status).toBe(404);
  });

  it('GET /sign-in renders the login form', async () => {
    const res = await client.get('/sign-in');
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(res.text).toMatch(/name="email"/);
    expect(res.text).toMatch(/name="password"/);
  });

  it('GET /sign-up renders the registration form', async () => {
    const res = await client.get('/sign-up');
    expect(res.status).toBe(200);
    expect(isHtml(res)).toBe(true);
    expect(res.text).toMatch(/name="email"/);
    expect(res.text).toMatch(/name="repeatPassword"/);
  });

  it('serves the hashed CSS/JS assets referenced by the rendered HTML', async () => {
    const home = await client.get('/');
    const cssHref = home.text.match(/href="(\/build\/[^"]+\.css)"/)?.[1];
    const jsSrc = home.text.match(/"(\/build\/[^"]+\.js)"/)?.[1];
    expect(cssHref ?? jsSrc).toBeTruthy();

    if (cssHref) {
      const css = await client.get(cssHref);
      expect(css.status).toBe(200);
      expect(css.headers['content-type']).toMatch(/css/);
    }
    if (jsSrc) {
      const js = await client.get(jsSrc);
      expect(js.status).toBe(200);
      expect(js.headers['content-type']).toMatch(/javascript/);
    }
  });

  it('serves static files from the public directory', async () => {
    const favicon = await client.get('/favicon.ico');
    expect(favicon.status).toBe(200);
    const robots = await client.get('/robots.txt');
    expect(robots.status).toBe(200);
  });
});
