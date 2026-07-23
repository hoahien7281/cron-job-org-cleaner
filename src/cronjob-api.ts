// Minimal client for the cron-job.org REST API.
// Docs: https://docs.cron-job.org/rest-api.html

const API_BASE = "https://api.cron-job.org";

export interface CronJobOrgJob {
  jobId: number;
  enabled: boolean;
  title: string;
  url: string;
  lastStatus?: number;
  lastExecution?: number;
}

export class CronJobOrgClient {
  constructor(private apiKey: string) {}

  private headers(): HeadersInit {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`,
    };
  }

  async listJobs(): Promise<CronJobOrgJob[]> {
    const res = await fetch(`${API_BASE}/jobs`, { headers: this.headers() });
    if (!res.ok) {
      throw new Error(`cron-job.org: list jobs failed (${res.status}) ${await safeText(res)}`);
    }
    const data = (await res.json()) as { jobs?: CronJobOrgJob[] };
    return data.jobs ?? [];
  }

  async deleteJob(jobId: number): Promise<void> {
    const res = await fetch(`${API_BASE}/jobs/${jobId}`, {
      method: "DELETE",
      headers: this.headers(),
    });
    // 404 = already gone, treat as success (idempotent delete).
    if (!res.ok && res.status !== 404) {
      throw new Error(`cron-job.org: delete job ${jobId} failed (${res.status}) ${await safeText(res)}`);
    }
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}
