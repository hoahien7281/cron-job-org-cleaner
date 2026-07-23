import { CronJobOrgClient, CronJobOrgJob, DeleteResult } from "./cronjob-api";

export interface CleanerConfig {
  enabled: boolean;
  dryRun: boolean;
  deleteDisabled: boolean;
  maxDeletesPerRun: number;
  keepPrefix: string;
}

export const DEFAULT_CONFIG: CleanerConfig = {
  enabled: true,
  dryRun: true,
  deleteDisabled: true,
  maxDeletesPerRun: 40,
  keepPrefix: "",
};

export interface DeleteDetail {
  jobId: number;
  title: string;
  apiStatus: number;
  apiStatusText: string;
  apiResponse: string;
  success: boolean;
  error?: string;
}

export interface RunResult {
  timestamp: number;
  dryRun: boolean;
  totalJobs: number;
  candidates: number;
  deleted: { jobId: number; title: string }[];
  wouldDelete: { jobId: number; title: string }[];
  skippedDueToLimit: number;
  errors: string[];
  deleteDetails: DeleteDetail[];
}

const FREE_TIER_SUBREQUEST_SAFETY_CAP = 45;
const DELETE_THROTTLE_MS = 250;

export async function runCleanup(
  client: CronJobOrgClient,
  config: CleanerConfig
): Promise<RunResult> {
  const errors: string[] = [];
  const deleteDetails: DeleteDetail[] = [];
  let jobs: CronJobOrgJob[] = [];

  try {
    jobs = await client.listJobs();
  } catch (e) {
    return {
      timestamp: Date.now(),
      dryRun: config.dryRun,
      totalJobs: 0,
      candidates: 0,
      deleted: [],
      wouldDelete: [],
      skippedDueToLimit: 0,
      errors: [String(e)],
      deleteDetails: [],
    };
  }

  const candidates = jobs.filter((job) => {
    if (!config.deleteDisabled) return false;
    if (job.enabled !== false) return false;
    if (config.keepPrefix && job.title?.startsWith(config.keepPrefix)) return false;
    return true;
  });

  const cap = Math.max(0, Math.min(config.maxDeletesPerRun, FREE_TIER_SUBREQUEST_SAFETY_CAP));
  const toProcess = candidates.slice(0, cap);
  const skippedDueToLimit = candidates.length - toProcess.length;

  const deleted: { jobId: number; title: string }[] = [];
  const wouldDelete: { jobId: number; title: string }[] = [];

  for (const job of toProcess) {
    if (config.dryRun) {
      wouldDelete.push({ jobId: job.jobId, title: job.title });
      continue;
    }

    try {
      const result: DeleteResult = await client.deleteJob(job.jobId);

      deleteDetails.push({
        jobId: job.jobId,
        title: job.title,
        apiStatus: result.httpStatus,
        apiStatusText: result.httpStatusText,
        apiResponse: result.responseBody,
        success: result.success,
        error: result.error,
      });

      if (result.success) {
        deleted.push({ jobId: job.jobId, title: job.title });
      } else {
        errors.push(`Job ${job.jobId} "${job.title}": ${result.error || "unknown error"}`);
      }

      await sleep(DELETE_THROTTLE_MS);
    } catch (e) {
      errors.push(`Job ${job.jobId} "${job.title}": ${String(e)}`);
    }
  }

  return {
    timestamp: Date.now(),
    dryRun: config.dryRun,
    totalJobs: jobs.length,
    candidates: candidates.length,
    deleted,
    wouldDelete,
    skippedDueToLimit,
    errors,
    deleteDetails,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
