import { EventEmitter } from 'node:events';
import type { ClientRequest } from 'node:http';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createUpstreamDeadline } from '@common/proxy';

const TIMEOUT_MS = 100;

const createFakeProxyReq = (): { proxyReq: ClientRequest; destroy: ReturnType<typeof vi.fn> } => {
  const destroy = vi.fn();
  const proxyReq = Object.assign(new EventEmitter(), { destroy }) as unknown as ClientRequest;
  return { proxyReq, destroy };
};

describe('createUpstreamDeadline', function () {
  beforeEach(function () {
    vi.useFakeTimers();
  });

  afterEach(function () {
    vi.useRealTimers();
  });

  it('should destroy the request when the upstream never connects or responds', function () {
    const { proxyReq, destroy } = createFakeProxyReq();

    createUpstreamDeadline(TIMEOUT_MS)(proxyReq);
    vi.advanceTimersByTime(TIMEOUT_MS);

    expect(destroy).toHaveBeenCalledOnce();
    expect(destroy.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it('should not destroy the request once the upstream responded', function () {
    const { proxyReq, destroy } = createFakeProxyReq();

    createUpstreamDeadline(TIMEOUT_MS)(proxyReq);
    proxyReq.emit('response');
    vi.advanceTimersByTime(TIMEOUT_MS);

    expect(destroy).not.toHaveBeenCalled();
  });

  it('should not destroy the request once it closed', function () {
    const { proxyReq, destroy } = createFakeProxyReq();

    createUpstreamDeadline(TIMEOUT_MS)(proxyReq);
    proxyReq.emit('close');
    vi.advanceTimersByTime(TIMEOUT_MS);

    expect(destroy).not.toHaveBeenCalled();
  });
});
