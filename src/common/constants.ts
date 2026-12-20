import { readPackageJsonSync } from '@map-colonies/read-pkg';

export const SERVICE_NAME = readPackageJsonSync().name ?? 'unknown_service';
export const DEFAULT_SERVER_PORT = 80;
export const DEFAULT_PROXY_TIMEOUT_MS = 30000;
// the client socket outlives the upstream timeout slightly, so on.error can still send its 502 before the socket is cut
export const PROXY_CLIENT_TIMEOUT_GRACE_MS = 1000;

export const IGNORED_OUTGOING_TRACE_ROUTES = [/^.*\/v1\/metrics.*$/];
export const IGNORED_INCOMING_TRACE_ROUTES = [/^.*\/docs.*$/];

/* eslint-disable @typescript-eslint/naming-convention */
export const SERVICES = {
  LOGGER: Symbol('Logger'),
  CONFIG: Symbol('Config'),
  TRACER: Symbol('Tracer'),
  METRICS: Symbol('METRICS'),
} satisfies Record<string, symbol>;
/* eslint-enable @typescript-eslint/naming-convention */
