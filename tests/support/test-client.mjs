/**
 * TestClient abstraction.
 *
 * The same test suite runs against either:
 *
 *  - LOCAL mode (default): we build the Remix app, boot it on a random port and
 *    point it at an in-process mock of the Vendure Shop API, so the suite is
 *    hermetic and does not depend on the public demo server.
 *
 *  - REMOTE mode: set TARGET_URL (or TEST_TARGET_URL) to run the exact same
 *    assertions against an already-deployed storefront.
 *
 * Both modes expose the identical interface, so tests never branch on the mode:
 *
 *    client.get(path, opts)   -> Response-like { status, headers, body, ... }
 *    client.postForm(path, fields, opts)
 *    client.baseUrl
 *    client.mode              -> 'local' | 'remote'
 *
 * Cookies are tracked per-client so tests can exercise session-dependent flows
 * (cart, sign-in) exactly like a browser would.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockVendureApi } from './mock-vendure-api.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Very small cookie jar: name -> value, sufficient for a single-host storefront. */
class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  storeFromResponse(response) {
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie')].filter(Boolean);
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === '' ) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header() {
    if (this.cookies.size === 0) return undefined;
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  clear() {
    this.cookies.clear();
  }
}

/**
 * Shared HTTP behaviour for both modes: cookie handling, no auto-redirects
 * (so tests can assert on 302s), and a normalised result object.
 */
class BaseClient {
  constructor(baseUrl, mode) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.mode = mode;
    this.jar = new CookieJar();
  }

  async request(method, pathname, { body, headers = {}, redirect = 'manual', cookies = true } = {}) {
    const url = pathname.startsWith('http') ? pathname : `${this.baseUrl}${pathname}`;
    const requestHeaders = { ...headers };
    const cookieHeader = cookies ? this.jar.header() : undefined;
    if (cookieHeader) requestHeaders.cookie = cookieHeader;

    const response = await fetch(url, { method, body, headers: requestHeaders, redirect });
    if (cookies) this.jar.storeFromResponse(response);

    const text = await response.text();
    let json;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json')) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }

    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      location: response.headers.get('location'),
      contentType,
      text,
      body: text,
      json,
    };
  }

  get(pathname, opts) {
    return this.request('GET', pathname, opts);
  }

  postForm(pathname, fields = {}, opts = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
      if (Array.isArray(value)) value.forEach((v) => params.append(key, String(v)));
      else if (value !== undefined && value !== null) params.append(key, String(value));
    }
    return this.request('POST', pathname, {
      ...opts,
      body: params.toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(opts.headers ?? {}) },
    });
  }

  /** Start a fresh session (empty cookie jar) without rebuilding the server. */
  newSession() {
    const child = Object.create(Object.getPrototypeOf(this));
    Object.assign(child, this, { jar: new CookieJar() });
    return child;
  }

  clearCookies() {
    this.jar.clear();
  }
}

/**
 * LOCAL mode: builds the Remix app (once) and runs `remix-serve` against the
 * mock Vendure API on a random port.
 */
class LocalClient extends BaseClient {
  constructor({ baseUrl, serverProcess, mockApi }) {
    super(baseUrl, 'local');
    this.serverProcess = serverProcess;
    this.mockApi = mockApi;
  }

  static async start() {
    const mockApi = await startMockVendureApi();
    const port = await getFreePort();

    await LocalClient.build(mockApi.url);

    const serverProcess = spawn(
      process.execPath,
      [path.join(PROJECT_ROOT, 'node_modules', '@remix-run', 'serve', 'dist', 'cli.js'), 'build/index.js'],
      {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          VENDURE_API_URL: mockApi.url,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let serverLog = '';
    serverProcess.stdout.on('data', (d) => (serverLog += d.toString()));
    serverProcess.stderr.on('data', (d) => (serverLog += d.toString()));

    const baseUrl = `http://127.0.0.1:${port}`;
    await LocalClient.waitForReady(baseUrl, serverProcess, () => serverLog);

    return new LocalClient({ baseUrl, serverProcess, mockApi });
  }

  static async build(apiUrl) {
    const build = spawn(
      process.execPath,
      [path.join(PROJECT_ROOT, 'node_modules', '@remix-run', 'dev', 'dist', 'cli.js'), 'build'],
      {
        cwd: PROJECT_ROOT,
        env: { ...process.env, NODE_ENV: 'production', VENDURE_API_URL: apiUrl },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '';
    build.stdout.on('data', (d) => (output += d.toString()));
    build.stderr.on('data', (d) => (output += d.toString()));
    const [code] = await once(build, 'exit');
    if (code !== 0) throw new Error(`Remix build failed (exit ${code}):\n${output}`);
  }

  static async waitForReady(baseUrl, serverProcess, getLog) {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (serverProcess.exitCode !== null) {
        throw new Error(`Storefront server exited early (${serverProcess.exitCode}):\n${getLog()}`);
      }
      try {
        const res = await fetch(`${baseUrl}/`, { redirect: 'manual' });
        if (res.status > 0) {
          await res.arrayBuffer();
          return;
        }
      } catch {
        // not listening yet
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Storefront server did not become ready in time:\n${getLog()}`);
  }

  async stop() {
    if (this.serverProcess && this.serverProcess.exitCode === null) {
      this.serverProcess.kill('SIGTERM');
      await Promise.race([once(this.serverProcess, 'exit'), new Promise((r) => setTimeout(r, 5000))]);
    }
    await this.mockApi.close();
  }
}

/** REMOTE mode: talk to an already running deployment. */
class RemoteClient extends BaseClient {
  constructor(baseUrl) {
    super(baseUrl, 'remote');
  }

  async stop() {
    /* nothing to tear down */
  }
}

let shared;

/**
 * Create (or reuse) a TestClient. Mode is chosen from the environment:
 * TARGET_URL / TEST_TARGET_URL set -> remote, otherwise local.
 */
export async function createClient() {
  if (shared) return shared;
  const target = process.env.TARGET_URL ?? process.env.TEST_TARGET_URL;
  shared = target ? new RemoteClient(target) : await LocalClient.start();
  return shared;
}

export async function destroyClient() {
  if (shared) {
    await shared.stop();
    shared = undefined;
  }
}
