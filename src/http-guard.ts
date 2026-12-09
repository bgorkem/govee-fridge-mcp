const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Refuse a state-changing request whose Sec-Fetch-Site is present and not same-origin or none. */
export function isBlockedCrossSiteWrite(method: string, secFetchSite: string | undefined): boolean {
  const normalized = method.toUpperCase();
  if (normalized === 'GET' || normalized === 'HEAD' || normalized === 'OPTIONS') return false;
  if (secFetchSite === undefined) return false;
  return secFetchSite !== 'same-origin' && secFetchSite !== 'none';
}

/** Accept only a loopback Host header, which stops a page from reaching this server through DNS rebinding. */
export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '');
  return LOOPBACK_HOSTS.has(hostname);
}

export interface GuardInput {
  method: string;
  host: string | undefined;
  secFetchSite: string | undefined;
  contentLength: string | undefined;
  pathname: string;
}

export function guardRequest(input: GuardInput, maxBodyBytes = 1_000_000): { status: number; body: string } | { ok: true } {
  if (input.contentLength !== undefined) {
    if (!/^\d+$/.test(input.contentLength)) {
      return { status: 400, body: 'bad content-length' };
    }
    if (Number(input.contentLength) > maxBodyBytes) {
      return { status: 413, body: 'request body too large' };
    }
  }
  if (isBlockedCrossSiteWrite(input.method, input.secFetchSite)) {
    return { status: 403, body: 'cross-site request refused' };
  }
  if (!isLoopbackHost(input.host)) {
    return { status: 403, body: 'host not allowed' };
  }
  if (input.pathname !== '/mcp') {
    return { status: 404, body: 'not found' };
  }
  return { ok: true };
}
