import { setTimeout, clearTimeout } from 'node:timers';

export const limits = { handlerMs: 20_000 };

export async function runWithTimeout(handler, job, stopSignal) {
  const controller = new globalThis.AbortController();
  let timer, onStop;
  const stopped = new Promise((_, reject) => {
    const stop = (err) => {
      controller.abort(err); // ask the handler to stop
      reject(err);           // fail this attempt either way
    };
    timer = setTimeout(
      () => stop(new Error(`Handler timed out after ${limits.handlerMs}ms`)),
      limits.handlerMs);
    onStop = () => stop(stopSignal.reason);
    stopSignal?.addEventListener('abort', onStop);
  });
  try {
    await Promise.race([handler(job, { signal: controller.signal }), stopped]);
  } finally {
    clearTimeout(timer);
    stopSignal?.removeEventListener('abort', onStop);
  }
}
