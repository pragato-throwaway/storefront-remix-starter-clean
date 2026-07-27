import type { EntryContext } from '@remix-run/server-runtime';
import { RemixServer } from '@remix-run/react';
import isbot from 'isbot';

import ReactDOM from 'react-dom/server';
import { PassThrough } from 'node:stream';
import { createReadableStreamFromReadable } from '@remix-run/node';

import { createInstance } from 'i18next';
import { getI18NextServer, getPlatformBackend } from './i18next.server';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import i18n from './i18n';

const ABORT_DELAY = 5000;

async function handleNodeRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  remixContext: EntryContext,
  jsx: JSX.Element,
): Promise<Response> {
  let callbackName = isbot(request.headers.get('user-agent'))
    ? 'onAllReady'
    : 'onShellReady';

  return new Promise((resolve, reject) => {
    let didError = false;

    let { pipe, abort } = ReactDOM.renderToPipeableStream(jsx, {
      [callbackName]: async () => {
        const body = new PassThrough();
        const stream = createReadableStreamFromReadable(body);
        responseHeaders.set('Content-Type', 'text/html');

        resolve(
          new Response(stream, {
            headers: responseHeaders,
            status: didError ? 500 : responseStatusCode,
          }),
        );
        pipe(body);
      },
      onShellError(error: unknown) {
        reject(error);
      },
      onError(error: unknown) {
        didError = true;

        console.error(error);
      },
    });

    setTimeout(abort, ABORT_DELAY);
  });
}

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  remixContext: EntryContext,
) {
  let instance = createInstance();
  let lng = await getI18NextServer().then((i18next) =>
    i18next.getLocale(request),
  );

  await instance
    .use(initReactI18next)
    .use(await getPlatformBackend())
    .init({
      ...i18n,
      lng,
    });

  const jsx = (
    <I18nextProvider i18n={instance}>
      <RemixServer context={remixContext} url={request.url} />
    </I18nextProvider>
  );

  return handleNodeRequest(
    request,
    responseStatusCode,
    responseHeaders,
    remixContext,
    jsx,
  );
}
