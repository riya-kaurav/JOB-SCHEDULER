import { setTimeout } from 'node:timers';
import { reconcileJobs } from '../services/reconcile.service.js';

// Schedule the next run only after this one ends, so runs never overlap
export function startReconciler(intervalMs = 60_000) {
  const run = async () => {
    await reconcileJobs().catch((e) => console.error('Reconciler failed:', e.message));
    setTimeout(run, intervalMs);
  };
  run();
}
