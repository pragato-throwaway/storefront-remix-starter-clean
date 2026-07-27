import { TestClient } from './client';

/**
 * Collect cookies from a supertest response into a single `Cookie` header value.
 * The storefront keeps the Vendure session/auth token inside its own cookie
 * session, so any multi-request flow (e.g. the cart) needs a cookie jar.
 */
export function cookieHeader(res: any, existing = ''): string {
  const setCookie: string[] = res.headers?.['set-cookie'] ?? [];
  const jar = new Map<string, string>();
  for (const pair of existing.split('; ').filter(Boolean)) {
    const idx = pair.indexOf('=');
    if (idx > 0) jar.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
  for (const cookie of setCookie) {
    const [pair] = cookie.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1));
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

export function isHtml(res: any): boolean {
  return /text\/html/.test(res.headers['content-type'] ?? '');
}

/**
 * Find product slugs linked from a listing page. Works against any catalog
 * because it reads whatever the deployed app actually renders.
 */
export function extractProductSlugs(html: string): string[] {
  const matches = html.match(/\/products\/([A-Za-z0-9._~-]+)/g) ?? [];
  return [...new Set(matches.map((m) => m.replace('/products/', '')))];
}

export function extractCollectionSlugs(html: string): string[] {
  const matches = html.match(/\/collections\/([A-Za-z0-9._~-]+)/g) ?? [];
  return [...new Set(matches.map((m) => m.replace('/collections/', '')))];
}

/**
 * Pull a product variant id out of a rendered product detail page. The page
 * renders either a hidden `variantId` input (single variant) or a
 * `<select name="variantId">` with `<option value="...">` (multiple variants).
 */
export function extractVariantId(html: string): string | undefined {
  const hidden = html.match(
    /<input[^>]*name="variantId"[^>]*value="([^"]+)"/,
  )?.[1];
  if (hidden) return hidden;
  const hiddenReversed = html.match(
    /<input[^>]*value="([^"]+)"[^>]*name="variantId"/,
  )?.[1];
  if (hiddenReversed) return hiddenReversed;
  const selectIdx = html.indexOf('name="variantId"');
  if (selectIdx !== -1) {
    const tail = html.slice(selectIdx, selectIdx + 4000);
    const option = tail.match(/<option[^>]*value="([^"]+)"/)?.[1];
    if (option) return option;
  }
  return undefined;
}

export interface Catalog {
  collectionSlug?: string;
  productSlug?: string;
  variantId?: string;
}

/**
 * Discover a usable collection slug / product slug / variant id from the
 * running app so the tests do not depend on any particular seed data.
 */
export async function discoverCatalog(client: TestClient): Promise<Catalog> {
  const catalog: Catalog = {};

  const home = await client.get('/');
  catalog.collectionSlug = extractCollectionSlugs(home.text)[0];

  const listing = await client.get('/search');
  let slugs = extractProductSlugs(listing.text);
  if (!slugs.length && catalog.collectionSlug) {
    const collection = await client.get(
      `/collections/${catalog.collectionSlug}`,
    );
    slugs = extractProductSlugs(collection.text);
  }
  catalog.productSlug = slugs[0];

  if (catalog.productSlug) {
    const product = await client.get(`/products/${catalog.productSlug}`);
    catalog.variantId = extractVariantId(product.text);
  }
  return catalog;
}
