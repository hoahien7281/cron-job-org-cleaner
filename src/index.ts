import { CronJobOrgClient } from "./cronjob-api";
import { CleanerConfig, DEFAULT_CONFIG, RunResult, runCleanup } from "./cleaner";
import { renderDashboard } from "./ui";

export interface Env {
  CONFIG_KV: KVNamespace;
  CRON_JOB_ORG_API_KEY: string;
  ADMIN_TOKEN: string;
}

const CONFIG_KEY = "config";
const LOGS_KEY = "logs";
const MAX_LOGS_KEPT = 20;

function isAuthorized(request: Request, env: Env): boolean {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  return !!env.ADMIN_TOKEN && token === env.ADMIN_TOKEN;
}

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

async function getConfig(env: Env): Promise<CleanerConfig> {
  const raw = await env.CONFIG_KV.get(CONFIG_KEY);
  if (!raw) return { ...DEFAULT_CONFIG, dryRun: false };
  try {
    const parsed = { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    parsed.dryRun = false;
    return parsed;
  } catch {
    return { ...DEFAULT_CONFIG, dryRun: false };
  }
}

async function saveConfig(env: Env, config: CleanerConfig): Promise<void> {
  config.dryRun = false;
  await env.CONFIG_KV.put(CONFIG_KEY, JSON.stringify(config));
}

async function getLogs(env: Env): Promise<RunResult[]> {
  const raw = await env.CONFIG_KV.get(LOGS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as RunResult[];
  } catch {
    return [];
  }
}

async function appendLog(env: Env, result: RunResult): Promise<void> {
  const logs = await getLogs(env);
  logs.push(result);
  while (logs.length > MAX_LOGS_KEPT) logs.shift();
  await env.CONFIG_KV.put(LOGS_KEY, JSON.stringify(logs));
}

async function doRun(env: Env): Promise<RunResult> {
  const config = await getConfig(env);
  const client = new CronJobOrgClient(env.CRON_JOB_ORG_API_KEY);
  const result = await runCleanup(client, config);
  await appendLog(env, result);
  return result;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(renderDashboard(), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname.startsWith("/api/")) {
      if (!isAuthorized(request, env)) {
        return json({ error: "Unauthorized" }, { status: 401 });
      }

      if (url.pathname === "/api/config" && request.method === "GET") {
        return json(await getConfig(env));
      }

      if (url.pathname === "/api/config" && request.method === "POST") {
        const body = (await request.json()) as Partial<CleanerConfig>;
        const merged: CleanerConfig = {
          ...DEFAULT_CONFIG,
          ...(await getConfig(env)),
          ...body,
          dryRun: false,
          maxDeletesPerRun: Math.min(45, Math.max(1, Number(body.maxDeletesPerRun) || 40)),
        };
        await saveConfig(env, merged);
        return json({ ok: true, config: merged });
      }

      if (url.pathname === "/api/run" && request.method === "POST") {
        if (!env.CRON_JOB_ORG_API_KEY) {
          return json({ error: "CRON_JOB_ORG_API_KEY chưa được cấu hình" }, { status: 400 });
        }
        const result = await doRun(env);
        return json(result);
      }

      if (url.pathname === "/api/logs" && request.method === "GET") {
        return json(await getLogs(env));
      }

      return json({ error: "Not found" }, { status: 404 });
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const config = await getConfig(env);
        if (!config.enabled) return;
        if (!env.CRON_JOB_ORG_API_KEY) return;
        await doRun(env);
      })()
    );
  },
};
