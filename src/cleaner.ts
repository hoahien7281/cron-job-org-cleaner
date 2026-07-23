import { CronJobOrgClient, CronJobOrgJob } from "./cronjob-api";

export interface CleanerConfig {
  enabled: boolean;
  dryRun: boolean;
  deleteDisabled: boolean;
  maxDeletesPerRun: number;
  // Jobs whose title starts with this prefix are NEVER touched. Empty = no allowlist.
  keepPrefix: string;
}

export const DEFAULT_CONFIG: CleanerConfig = {
  enabled: true,
  dryRun: true, // safe by default — flip off once you've checked a few dry-run logs
  deleteDisabled: true,
  maxDeletesPerRun: 40,
  keepPrefix: "",
};

export interface RunResult {
  timestamp: number;
  dryRun: boolean;
  totalJobs: number;
  candidates: number;
  deleted: { jobId: number; title: string }[];
  skippedDueToLimit: number;
  errors: string[];
}

// Cloudflare Workers on the FREE plan allow at most 50 subrequests per
// invocation (1 fetch = 1 subrequest). One invocation here = 1 "list jobs"
// call + N "delete" calls, so we cap N well below 50 to leave headroom for
// retries/logging and to survive if Cloudflare lowers the limit further.
// See: https://developers.cloudflare.com/workers/platform/limits/
const FREE_TIER_SUBREQUEST_SAFETY_CAP = 45;

// cron-job.org's delete endpoint is rate-limited to 5 requests/second.
// See: https://docs.cron-job.org/rest-api.html
const DELETE_THROTTLE_MS = 250;

export async function runCleanup(
  client: CronJobOrgClient,
  config: CleanerConfig
): Promise<RunResult> {
  const errors: string[] = [];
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
      skippedDueToLimit: 0,
      errors: [String(e)],
    };
  }

  const candidates = jobs.filter((job) => {
    // "No longer enabled" covers both: jobs a user disabled manually, and
    // jobs cron-job.org auto-disabled after 25+ consecutive failures
    // (their definition of "expired/broken URL").
    if (!config.deleteDisabled) return false;
    if (job.enabled !== false) return false;
    if (config.keepPrefix && job.title?.startsWith(config.keepPrefix)) return false;
    return true;
  });

  const cap = Math.max(0, Math.min(config.maxDeletesPerRun, FREE_TIER_SUBREQUEST_SAFETY_CAP));
  const toProcess = candidates.slice(0, cap);
  const skippedDueToLimit = candidates.length - toProcess.length;

  const deleted: { jobId: number; title: string }[] = [];
  for (const job of toProcess) {
    if (!config.dryRun) {
      try {
        await client.deleteJob(job.jobId);
        await sleep(DELETE_THROTTLE_MS);
      } catch (e) {
        errors.push(String(e));
        continue;
      }
    }
    deleted.push({ jobId: job.jobId, title: job.title });
  }

  return {
    timestamp: Date.now(),
    dryRun: config.dryRun,
    totalJobs: jobs.length,
    candidates: candidates.length,
    deleted,
    skippedDueToLimit,
    errors,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
