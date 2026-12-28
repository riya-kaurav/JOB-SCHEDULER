import { setTimeout, clearTimeout } from 'node:timers';

export const limits = { handlerMs: 20_000 };

export async function runWithTimeout(handler, job) {
  const controller = new globalThis.AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Handler timed out after ${limits.handlerMs}ms`);
      controller.abort(err); // ask the handler to stop
      reject(err);           // fail this attempt either way
    }, limits.handlerMs);
  });
  try {
    await Promise.race([handler(job, { signal: controller.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
