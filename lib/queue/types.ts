export type JobType = "INITIAL_SYNC" | "INCREMENTAL_SYNC" | "REMINDER_DIGEST";
export type JobStatus = "pending" | "processing" | "completed" | "failed";

export interface JobRecord {
  id: string;
  user_id: string;
  type: JobType;
  payload: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  run_at: string;
  locked_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface QueueAdapter {
  enqueue(job: { userId: string; type: JobType; payload?: Record<string, unknown>; runAt?: Date }): Promise<JobRecord>;
  lockNext(): Promise<JobRecord | null>;
  markComplete(jobId: string): Promise<void>;
  markFailed(jobId: string, errorMessage: string, retryAt?: Date): Promise<void>;
}
