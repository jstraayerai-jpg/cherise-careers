import fs from "node:fs";
import path from "node:path";
import { buildApp } from "./api/app.ts";
import { loadConfig, type Config } from "./config.ts";
import { consoleLogger, type Ctx } from "./context.ts";
import { openDatabase } from "./db/index.ts";
import { registerOrderJobs } from "./fulfillment/orders.ts";
import { onJobFailed, startWorker, type Worker } from "./jobs/queue.ts";
import { startScheduler } from "./jobs/scheduler.ts";
import { notify } from "./notify.ts";
import { registerPipelineJobs } from "./pipeline.ts";
import { loadFonts } from "./postcards/fonts.ts";
import { LocalStorage } from "./storage.ts";

let jobsRegistered = false;

/** Build an isolated instance. Tests call this with a temporary data directory. */
export function createContext(overrides: Partial<Config> = {}, extras: Partial<Pick<Ctx, "fetch" | "log">> = {}): Ctx {
  const config = loadConfig(overrides);
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const ctx: Ctx = {
    config,
    db: openDatabase(config.dataDir),
    storage: new LocalStorage(path.join(config.dataDir, "storage")),
    fonts: loadFonts(),
    log: extras.log ?? consoleLogger(config.env === "test"),
    fetch: extras.fetch ?? ((...args) => fetch(...args)),
    wake: () => {},
  };
  if (!jobsRegistered) {
    registerPipelineJobs();
    registerOrderJobs();
    onJobFailed((c, job) => {
      if (!job.householdId || job.type === "order.submit" || job.type === "order.poll") return; // orders raise their own, more specific notices
      void notify(c, job.householdId, { level: "error", title: `${job.label} did not finish`, body: `${job.error} You can retry it from Automation.`, link: "/automation", dedupeKey: `job.failed:${job.id}`, event: "job.failed", data: { jobId: job.id } });
    });
    jobsRegistered = true;
  }
  return ctx;
}

export async function start(): Promise<{ ctx: Ctx; stop: () => Promise<void> }> {
  const ctx = createContext();
  const app = await buildApp(ctx);
  const worker: Worker = startWorker(ctx);
  ctx.wake = () => worker.wake();
  const scheduler = ctx.config.scheduler ? startScheduler(ctx) : null;
  await app.listen({ port: ctx.config.port, host: ctx.config.host });
  ctx.log.info(`listening on http://${ctx.config.host}:${ctx.config.port} · data in ${ctx.config.dataDir}`);
  ctx.log.info(
    `AI: ${ctx.config.anthropicApiKey ? `Anthropic (${ctx.config.aiAnalysisModel})` : "not connected"} · printer: ${ctx.config.lobApiKey ? `Lob (${ctx.config.lobApiKey.startsWith("live_") ? (ctx.config.allowLiveOrders ? "LIVE" : "live key, orders off") : "test"})` : "simulated only"} · scheduler: ${ctx.config.scheduler ? "on" : "off"}`,
  );
  const stop = async () => {
    scheduler?.stop();
    await app.close();
    await worker.stop();
    ctx.db.close();
  };
  return { ctx, stop };
}

const isMain = process.argv[1] && (import.meta.url.endsWith(path.basename(process.argv[1])) || process.argv[1].endsWith("server/src/index.ts") || process.argv[1].endsWith("dist/server/index.js"));
if (isMain) {
  start()
    .then(({ stop }) => {
      const shutdown = () => {
        stop().finally(() => process.exit(0));
        setTimeout(() => process.exit(1), 10_000).unref();
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err) => {
      console.error("[afterglow] failed to start:", err);
      process.exit(1);
    });
}
