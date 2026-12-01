export type MutationRequestError = 'origin' | 'fetch-site' | 'content-type';

function configuredOrigin(): string | null {
  const raw = process.env.APP_ORIGIN;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const localHttp = url.protocol === 'http:' && process.env.NODE_ENV !== 'production'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function mutationRequestError(request: Request, jsonBody = false): MutationRequestError | null {
  const expected = configuredOrigin();
  if (!expected || request.headers.get('origin') !== expected) return 'origin';
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') return 'fetch-site';
  if (jsonBody && request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return 'content-type';
  }
  return null;
}
