import request from 'supertest';

export interface TestClient {
  post(path: string): request.Test;
  get(path: string): request.Test;
  patch(path: string): request.Test;
  put(path: string): request.Test;
  delete(path: string): request.Test;
  close(): Promise<void>;
}

/**
 * Deployed mode: hit a real URL over HTTP.
 */
class RemoteClient implements TestClient {
  constructor(private baseUrl: string) {}
  post(path: string) {
    return request(this.baseUrl).post(path);
  }
  get(path: string) {
    return request(this.baseUrl).get(path);
  }
  patch(path: string) {
    return request(this.baseUrl).patch(path);
  }
  put(path: string) {
    return request(this.baseUrl).put(path);
  }
  delete(path: string) {
    return request(this.baseUrl).delete(path);
  }
  async close() {}
}

/**
 * Local mode: build (if needed) and boot the Remix SSR app in-process on a
 * random port, backed by an in-memory mock of the Vendure Shop API.
 */
class LocalClient implements TestClient {
  private server: any;
  private mockApi: any;
  private baseUrl = '';

  async init() {
    const path = await import('path');
    const fs = await import('fs');
    const { fileURLToPath, pathToFileURL } = await import('url');
    const { MockVendureApi } = await import('./mock-vendure-api');

    const here = path.dirname(fileURLToPath(import.meta.url));
    const projectRoot = path.resolve(here, '../..');

    // 1. Start the in-memory Vendure Shop API mock and point the app at it.
    this.mockApi = new MockVendureApi();
    const apiUrl = await this.mockApi.listen();
    process.env.VENDURE_API_URL = apiUrl;
    process.env.NODE_ENV = 'production';
    delete process.env.CF_PAGES;
    delete process.env.NETLIFY;

    // 2. Make sure a production build exists (the Remix server build is what
    //    we mount into express).
    const buildPath = path.join(projectRoot, 'build/index.js');
    if (!fs.existsSync(buildPath)) {
      const { execSync } = await import('child_process');
      execSync('npx remix build', {
        cwd: projectRoot,
        stdio: 'inherit',
        env: { ...process.env, NODE_ENV: 'production' },
      });
    }

    // 3. Boot the Remix request handler behind express on a random port.
    const [{ default: express }, { createRequestHandler }] = await Promise.all([
      import('express'),
      import('@remix-run/express'),
    ]);
    const build: any = await import(pathToFileURL(buildPath).href);

    const app = express();
    app.disable('x-powered-by');
    app.use(
      '/build',
      express.static(path.join(projectRoot, 'public/build'), {
        immutable: true,
        maxAge: '1y',
      }),
    );
    app.use(express.static(path.join(projectRoot, 'public'), { maxAge: '1h' }));
    app.all(
      '*',
      createRequestHandler({
        build: build.default ?? build,
        mode: 'production',
      }),
    );

    this.server = await new Promise<any>((resolve, reject) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
      srv.on('error', reject);
    });
    const address = this.server.address();
    this.baseUrl = `http://127.0.0.1:${address.port}`;
  }

  post(path: string) {
    return request(this.baseUrl).post(path);
  }
  get(path: string) {
    return request(this.baseUrl).get(path);
  }
  patch(path: string) {
    return request(this.baseUrl).patch(path);
  }
  put(path: string) {
    return request(this.baseUrl).put(path);
  }
  delete(path: string) {
    return request(this.baseUrl).delete(path);
  }

  async close() {
    if (this.server) {
      await new Promise<void>((resolve) => this.server.close(() => resolve()));
      this.server = undefined;
    }
    if (this.mockApi) {
      await this.mockApi.close();
      this.mockApi = undefined;
    }
  }
}

export async function createClient(): Promise<TestClient> {
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    console.log(`[test] Running against deployed app: ${appUrl}`);
    return new RemoteClient(appUrl.replace(/\/$/, ''));
  }
  console.log('[test] Running locally with in-memory mocks');
  const client = new LocalClient();
  await client.init();
  return client;
}
