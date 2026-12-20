import { Router, type Response } from 'express';
import httpStatus from 'http-status-codes';
import type { FactoryFunction } from 'tsyringe';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { DEFAULT_PROXY_TIMEOUT_MS, PROXY_CLIENT_TIMEOUT_GRACE_MS, SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { stripUpstreamCorsHeaders } from '@common/proxy';
import { authMiddleware } from '@src/common/middlewares/authMiddleware';

const managerRouterFactory: FactoryFunction<Router> = (dependencyContainer) => {
  const config = dependencyContainer.resolve<ConfigType>(SERVICES.CONFIG);
  const router = Router();

  if (!config.get('manager.enabled')) {
    router.use('/', (req, res) => {
      res.status(httpStatus.SERVICE_UNAVAILABLE).json({ message: 'Auth Manager capabilities are disabled on this node' });
    });
    return router;
  }

  // without timeouts a hung upstream keeps the client's request open indefinitely; on timeout the proxy ends in on.error (502)
  const timeoutMs = config.get('manager.timeoutMs') ?? DEFAULT_PROXY_TIMEOUT_MS;
  const managerHandler = createProxyMiddleware({
    target: config.get('manager.url'),
    changeOrigin: true,
    proxyTimeout: timeoutMs,
    timeout: timeoutMs + PROXY_CLIENT_TIMEOUT_GRACE_MS,
    on: {
      proxyRes: stripUpstreamCorsHeaders,
      error: (err, req, res) => {
        (res as Response).status(httpStatus.BAD_GATEWAY).json({ message: 'Auth Manager is currently unreachable' });
      },
    },
  });

  // @typescript-eslint/no-misused-promises: the proxy handles its own promise via on.error
  router.use('/', authMiddleware, (req, res, next) => {
    void managerHandler(req, res, next);
  });

  return router;
};

export const MANAGER_ROUTER_SYMBOL = Symbol('managerRouterFactory');
export { managerRouterFactory };
