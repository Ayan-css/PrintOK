import { AsyncLocalStorage } from 'node:async_hooks';
import type { IStorageProvider } from './storage';

/**
 * What belongs to one Worker invocation and nothing else.
 *
 * One isolate serves many requests at once. The storage provider used to live
 * in a module variable that every request reset, so a request could finish on a
 * connection opened by another one, which the runtime refuses. Keeping it here
 * ties it to the request that made it.
 */
export interface RequestContext {
  storage: IStorageProvider;
  waitUntil(promise: Promise<unknown>): void;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function currentContext(): RequestContext {
  const context = requestContext.getStore();
  if (!context) throw new Error('No request context: storage was used outside a Worker invocation.');
  return context;
}

/** An IStorageProvider that forwards to whichever request is running. */
export const requestStorage = new Proxy({} as IStorageProvider, {
  get(_target, prop) {
    const storage = currentContext().storage as any;
    const value = storage[prop];
    return typeof value === 'function' ? value.bind(storage) : value;
  },
});
