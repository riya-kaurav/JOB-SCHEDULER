import logger from '../utils/logger.js';
import { setTimeout, clearTimeout } from 'node:timers';
import { reconcileJobs } from '../services/reconcile.service.js';

export function startReconciler(intervalMs = 60_000) {
  let timer, running, stopped = false;
  const run = async () => {
    await reconcileJobs().catch((e) => logger.error({ err: e }, 'Reconciler failed'));
    if (!stopped) timer = setTimeout(() => { running = run(); }, intervalMs);
  };
  running = run();
  return async () => { stopped = true; clearTimeout(timer); await running; };
}
