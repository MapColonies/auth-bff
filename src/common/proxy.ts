import type { ClientRequest, IncomingMessage } from 'node:http';

/**
 * CORS is decided only by the BFF's own cors() middleware. Upstream Access-Control-* headers
 * (e.g. `Access-Control-Allow-Origin: *`) would otherwise be copied onto the response and
 * override it, letting any origin read proxied responses.
 */
export const stripUpstreamCorsHeaders = (proxyRes: IncomingMessage): void => {
  for (const header of Object.keys(proxyRes.headers)) {
    if (header.toLowerCase().startsWith('access-control-')) {
      delete proxyRes.headers[header];
    }
  }
};

// proxyTimeout starts only after connect; this also covers unreachable upstreams (→ on.error → 502)
export const createUpstreamDeadline =
  (timeoutMs: number) =>
  (proxyReq: ClientRequest): void => {
    const timer = setTimeout(() => proxyReq.destroy(new Error(`upstream did not respond within ${timeoutMs}ms`)), timeoutMs);
    proxyReq.once('response', () => clearTimeout(timer));
    proxyReq.once('close', () => clearTimeout(timer));
  };
