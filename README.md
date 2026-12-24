# Auth Manager BFF

A Backend-For-Frontend (BFF) service that acts as the single entry point for the `auth-ui`. It routes traffic to the `auth-manager` service and multiple environment-specific Open Policy Agent (OPA) servers.

## Overview

The BFF shields the frontend from backend complexity — the UI never needs to know how many backends exist, where they are, or whether they are enabled on a given deployment. The BFF handles routing, guards, error normalisation, and capability discovery on the UI's behalf.

## Tech Stack

| Concern | Choice |
|---|---|
| Runtime | Node.js with TypeScript |
| Framework | Express (via `ts-server-boilerplate`) |
| Dependency Injection | TSyringe |
| Proxying | `http-proxy-middleware` |
| Request Validation | `express-openapi-validator` against `openapi3.yaml` |
| Configuration | `@map-colonies/config` |
| Observability | `@map-colonies/telemetry` (OpenTelemetry) |

## API

### `GET /capabilities`

Returns the current state of the BFF so the `auth-ui` can adapt its interface at startup.

```json
{
  "site": "AZURE",
  "environments": ["prod", "stage", "np"],
  "features": {
    "managerEnabled": true,
    "opaEnabled": true
  }
}
```

### `/manager/*` — Auth Manager Proxy

Proxies all traffic transparently to the `auth-manager` service. The `/manager` prefix is stripped before forwarding.

```
GET /manager/client  →  GET http://auth-manager.internal:8080/client
```

| Condition | Response |
|---|---|
| `manager.enabled: false` | `503 { "message": "Auth Manager capabilities are disabled on this node" }` |
| Manager unreachable | `502 { "message": "Auth Manager is currently unreachable" }` |

### `/opa/{environment}/evaluate/*` — OPA Proxy

Proxies evaluation requests to the appropriate OPA server. Applies guards before forwarding.

```
POST /opa/prod/evaluate/authz/allow  →  POST http://opa-prod:8181/v1/data/authz/allow
```

| Guard | Condition | Response |
|---|---|---|
| Toggle | `opa.enabled: false` | `503` |
| Method filter | Any method except `GET` / `POST` | `405` |
| Environment validation | Environment not in config | `404` |
| Path required | Empty document path (`/opa/{env}/evaluate/`) | `400 { "message": "Missing OPA document path" }` |
| Proxy error | OPA server unreachable or timed out (`opa.timeoutMs`) | `502 { message, environment, targetUrl }` |

Only `GET` and `POST` are permitted — `PUT`, `PATCH`, and `DELETE` are blocked to prevent policy modification through the BFF.

## Project Structure

```
src/
  capabilities/
    controllers/capabilitiesController.ts   HTTP layer
    models/capabilitiesManager.ts           Business logic
    routes/capabilitiesRouter.ts            Route wiring
  manager/
    routes/managerRouter.ts                 Toggle, proxy configuration
  opa/
    middlewares/opaMiddleware.ts            Method filter, env validation
    routes/opaRouter.ts                     Toggle, proxy configuration
  common/
    config.ts                               Unified config (boilerplate + BFF fields)
    constants.ts                            DI service tokens
  containerConfig.ts                        DI container wiring
  serverBuilder.ts                          Express setup and middleware chain
config/
  default.json                              Local development defaults
openapi3.yaml                               API contract (capabilities endpoint)
```

## Configuration

All configuration is managed through `@map-colonies/config`. In development, it reads from `config/default.json`. The service schema (`opala/bff/v1`) is defined locally in `src/common/config.ts` and is not yet published in `@map-colonies/schemas` ([MAPCO-12756](https://mapcolonies.atlassian.net/browse/MAPCO-12756)), so online mode (remote config server) will not work until it is moved there.

### BFF-specific fields

```json
{
  "site": "AZURE",
  "cors": {
    "allowedDomains": ["http://localhost:3000", "https://auth.mapcolonies.net"]
  },
  "manager": {
    "enabled": true,
    "url": "http://auth-manager.internal:8080",
    "timeoutMs": 30000
  },
  "opa": {
    "enabled": true,
    "timeoutMs": 30000,
    "servers": {
      "prod": "http://opa-prod.internal:8181",
      "stage": "http://opa-stage.internal:8181",
      "np": "http://opa-np.internal:8181"
    }
  }
}
```

The `manager.enabled` and `opa.enabled` flags allow individual proxy routes to be disabled per deployment without a code change or redeployment of the UI.

`config/default.json` deliberately does **not** set `site` or `manager.url`: they must come from the environment (`SITE`, `MANAGER_URL`), so a pod that is missing them fails schema validation at startup instead of booting and returning `502` forever. For local development, set them in a git-ignored `config/local.json` or as environment variables.

| Field | Env variable |
|---|---|
| `site` | `SITE` |
| `cors.allowedDomains` | `CORS_ALLOWED_DOMAINS` (JSON array) |
| `manager.enabled` / `manager.url` / `manager.timeoutMs` | `MANAGER_ENABLED` / `MANAGER_URL` / `MANAGER_TIMEOUT_MS` |
| `opa.enabled` / `opa.servers` / `opa.timeoutMs` | `OPA_ENABLED` / `OPA_SERVERS` (JSON object) / `OPA_TIMEOUT_MS` |

`manager.timeoutMs` and `opa.timeoutMs` (default `30000`) bound how long a request waits for a hung upstream before it ends in a `502`.

## Development

### Prerequisites

- Node.js (see `.nvmrc` for version)
- npm

### Install dependencies

```bash
npm install
```

### Run locally

```bash
npm run start:dev
```

This enables `CONFIG_OFFLINE_MODE`, which reads configuration from `config/default.json` instead of connecting to the remote config server.

### Run tests

```bash
npm run test          # all tests
npm run test:unit     # unit tests only
npm run test:integration  # integration tests only
```

### Regenerate OpenAPI types

Run this after any change to `openapi3.yaml`:

```bash
npm run generate:openapi-types
```

## Request Flow

```
Request
  │
  ├── CORS middleware          validates origin against cors.allowedDomains
  ├── Metrics + HTTP logger
  ├── Compression
  ├── Body parser              scoped to /capabilities only
  ├── OpenAPI validator        native routes only — /manager and /opa are bypassed
  │
  ├── /capabilities ──────────► CapabilitiesController → CapabilitiesManager → config
  │
  ├── /manager/* ─────────────► authMiddleware → proxy          (503 if manager.enabled is false)
  │                                                                           │
  │                                                               http://auth-manager
  │
  └── /opa/{env}/evaluate/* ──► methodFilter → environment → pathRequired
                                  → authMiddleware → proxy      (503 if opa.enabled is false)
                                                                              │
                                                              http://opa-{env}:8181
                                                              /v1/data/{policy path}
```

## OpenAPI Spec

The `openapi3.yaml` file is the source of truth for native BFF endpoints. Proxy routes (`/manager/*`, `/opa/*`) are intentionally excluded from the spec — their contracts belong to `auth-manager` and OPA respectively.

The interactive Swagger UI is available at `/docs` when the server is running.

## Future: Authentication Phase

An `authMiddleware` placeholder is already in place on both the `/manager/*` and `/opa/*` routes, currently passing all requests through. In the next phase this middleware will be populated to validate JWTs, making the BFF the Policy Enforcement Point for the `auth-ui`. No structural changes to the router or proxy logic will be required.

## Contributing

PR titles must include a Jira issue key (format: `MAPCO-1234`), e.g. [MAPCO-9305](https://mapcolonies.atlassian.net/browse/MAPCO-9305). Enforced by CI lint `jira/issue-validation`.

## Deployment

> **Not deployable yet.**
>
> - The Helm chart in `helm/` is still the boilerplate chart ([MAPCO-12424](https://mapcolonies.atlassian.net/browse/MAPCO-12424)): it injects none of the BFF variables (`SITE`, `MANAGER_*`, `OPA_*`, `CORS_ALLOWED_DOMAINS`), and there are no per-environment values files.
> - The image as built crashes on startup unless `CONFIG_OFFLINE_MODE=true` is set, because the `opala/bff/v1` schema is not on the config server yet ([MAPCO-12756](https://mapcolonies.atlassian.net/browse/MAPCO-12756)).
>
> Once both are done, the image stays identical across environments and configuration is injected per environment via Helm values.
