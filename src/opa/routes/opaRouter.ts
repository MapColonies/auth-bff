import { Router, type Request, type Response } from 'express';
import httpStatus from 'http-status-codes';
import type { FactoryFunction } from 'tsyringe';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { DEFAULT_PROXY_TIMEOUT_MS, PROXY_CLIENT_TIMEOUT_GRACE_MS, SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { stripUpstreamCorsHeaders } from '@common/proxy';
import { authMiddleware } from '@common/middlewares/authMiddleware';
import { opaMethodFilterMiddleware, opaPathRequiredMiddleware, createOpaEnvironmentMiddleware } from '../middlewares/opaMiddleware';

const opaRouterFactory: FactoryFunction<Router> = (dependencyContainer) => {
  const config = dependencyContainer.resolve<ConfigType>(SERVICES.CONFIG);
  const router = Router();

  if (!config.get('opa.enabled')) {
    router.use('/', (req, res) => {
      res.status(httpStatus.SERVICE_UNAVAILABLE).json({ message: 'OPA capabilities are disabled on this node' });
    });
    return router;
  }

  // without timeouts a hung upstream keeps the client's request open indefinitely; on timeout the proxy ends in on.error (502)
  const timeoutMs = config.get('opa.timeoutMs') ?? DEFAULT_PROXY_TIMEOUT_MS;
  const opaHandler = createProxyMiddleware({
    target: 'http://placeholder',
    changeOrigin: true,
    proxyTimeout: timeoutMs,
    timeout: timeoutMs + PROXY_CLIENT_TIMEOUT_GRACE_MS,
    router: (req) => {
      const environment = (req as Request).params['environment'] ?? '';
      return config.get('opa.servers')?.[environment];
    },
    pathRewrite: (path) => `/v1/data${path}`,
    on: {
      proxyRes: stripUpstreamCorsHeaders,
      error: (err, req, res) => {
        const environment = (req as Request).params['environment'] ?? '';
        const targetUrl = config.get('opa.servers')?.[environment];
        (res as Response).status(httpStatus.BAD_GATEWAY).json({
          message: 'OPA server is unreachable',
          environment,
          targetUrl,
        });
      },
    },
  });

  router.use(
    '/:environment/evaluate',
    opaMethodFilterMiddleware,
    createOpaEnvironmentMiddleware(config),
    opaPathRequiredMiddleware,
    authMiddleware,
    // @typescript-eslint/no-misused-promises: the proxy handles its own promise via on.error
    (req, res, next) => {
      void opaHandler(req, res, next);
    }
  );

  return router;
};

export const OPA_ROUTER_SYMBOL = Symbol('opaRouterFactory');
export { opaRouterFactory };
