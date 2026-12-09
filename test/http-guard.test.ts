import { describe, expect, it } from 'vitest';
import { guardRequest, isBlockedCrossSiteWrite, isLoopbackHost } from '../src/http-guard.js';

describe('HTTP guard', () => {
  it('allows a loopback MCP post that omits Sec-Fetch-Site', () => {
    expect(
      guardRequest({
        method: 'POST',
        host: '127.0.0.1:8741',
        secFetchSite: undefined,
        contentLength: '120',
        pathname: '/mcp',
      }),
    ).toEqual({ ok: true });
  });

  it('allows same-origin and none, and refuses other site values on writes', () => {
    expect(isBlockedCrossSiteWrite('POST', 'same-origin')).toBe(false);
    expect(isBlockedCrossSiteWrite('POST', 'none')).toBe(false);
    expect(isBlockedCrossSiteWrite('POST', undefined)).toBe(false);
    expect(isBlockedCrossSiteWrite('GET', 'cross-site')).toBe(false);
    expect(isBlockedCrossSiteWrite('POST', 'cross-site')).toBe(true);
    expect(
      guardRequest({
        method: 'POST',
        host: '127.0.0.1:8741',
        secFetchSite: 'cross-site',
        contentLength: undefined,
        pathname: '/mcp',
      }),
    ).toMatchObject({ status: 403 });
  });

  it('rejects a non-loopback host and an oversized body', () => {
    expect(isLoopbackHost('localhost:8741')).toBe(true);
    expect(isLoopbackHost('evil.example')).toBe(false);
    expect(
      guardRequest({
        method: 'POST',
        host: 'evil.example',
        secFetchSite: undefined,
        contentLength: '10',
        pathname: '/mcp',
      }),
    ).toMatchObject({ status: 403 });
    expect(
      guardRequest({
        method: 'POST',
        host: '127.0.0.1:8741',
        secFetchSite: undefined,
        contentLength: '2000000',
        pathname: '/mcp',
      }),
    ).toMatchObject({ status: 413 });
  });
});
