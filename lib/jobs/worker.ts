import "server-only";
import { getQueueAdapter } from "@/lib/queue";
import type { JobRecord } from "@/lib/queue/types";
import { handleIncrementalSync, handleInitialSync, handleReminderDigest } from "@/lib/jobs/handlers";
import { log } from "@/lib/server/logger";

const POLL_INTERVAL_MS = Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000);
const MAX_ATTEMPTS = Number(process.env.JOB_MAX_ATTEMPTS ?? 5);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processJob(job: JobRecord) {
  if (job.type === "INITIAL_SYNC") {
    await handleInitialSync(job.user_id, job.payload ?? {});
    return;
  }
  if (job.type === "INCREMENTAL_SYNC") {
    await handleIncrementalSync(job.user_id, job.payload ?? {});
    return;
  }
  if (job.type === "REMINDER_DIGEST") {
    await handleReminderDigest(job.user_id);
    return;
  }
  throw new Error(`Unknown job type: ${job.type}`);
}

export async function runWorker() {
  const queue = getQueueAdapter();
  log("info", "worker_started", { pollIntervalMs: POLL_INTERVAL_MS });

  while (true) {
    const job = await queue.lockNext();
    if (!job) {
      await sleep(POLL_INTERVAL_MS);
      continue;
    }

    try {
      await processJob(job);
      await queue.markComplete(job.id);
    } catch (error) {
      const message = (error as Error).message;
      const attempts = job.attempts ?? 1;
      log("error", "job_failed", { jobId: job.id, type: job.type, attempts, message });

      if (attempts < MAX_ATTEMPTS) {
        const backoff = Math.pow(2, attempts) * 1000;
        const retryAt = new Date(Date.now() + backoff);
        await queue.markFailed(job.id, message, retryAt);
      } else {
        await queue.markFailed(job.id, message);
      }
    }
  }
}
