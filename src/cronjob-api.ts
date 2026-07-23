const API_BASE = "https://api.cron-job.org";

export interface CronJobOrgJob {
  jobId: number;
  enabled: boolean;
  title: string;
  url: string;
  lastStatus?: number;
  lastExecution?: number;
}

export interface DeleteResult {
  jobId: number;
  success: boolean;
  httpStatus: number;
  httpStatusText: string;
  responseBody: string;
  error?: string;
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

  async deleteJob(jobId: number): Promise<DeleteResult> {
    const res = await fetch(`${API_BASE}/jobs/${jobId}`, {
      method: "DELETE",
      headers: this.headers(),
    });
    const body = await safeText(res);

    // 200 = success, 404 = already gone (idempotent)
    if (res.ok || res.status === 404) {
      return {
        jobId,
        success: true,
        httpStatus: res.status,
        httpStatusText: res.statusText,
        responseBody: body,
      };
    }

    return {
      jobId,
      success: false,
      httpStatus: res.status,
      httpStatusText: res.statusText,
      responseBody: body,
      error: `HTTP ${res.status}: ${body}`,
    };
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}
