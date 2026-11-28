import path from "node:path";
import fs from "node:fs";

// Load .env if present (Node 22 has this built in). Real environment variables win.
const envFile = path.resolve(process.cwd(), ".env");
if (process.env.NODE_ENV !== "test" && fs.existsSync(envFile)) {
  try {
    process.loadEnvFile(envFile);
  } catch {
    /* an unreadable .env is not fatal */
  }
}

const bool = (v: string | undefined, fallback: boolean) => (v == null || v === "" ? fallback : /^(1|true|yes|on)$/i.test(v));

export interface Config {
  env: "development" | "production" | "test";
  port: number;
  host: string;
  dataDir: string;
  baseUrl: string;
  cookieSecure: boolean;
  scheduler: boolean;
  demoGuest: boolean;
  anthropicApiKey: string | null;
  aiModel: string;
  aiAnalysisModel: string;
  lobApiKey: string | null;
  allowLiveOrders: boolean;
  webDir: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = (process.env.NODE_ENV as Config["env"]) || "development";
  const port = Number(process.env.PORT ?? 8787);
  const baseUrl = (process.env.AFTERGLOW_BASE_URL ?? `http://localhost:${env === "production" ? port : 5173}`).replace(/\/$/, "");
  const aiModel = process.env.AFTERGLOW_AI_MODEL || "claude-opus-5-5";
  return {
    env,
    port,
    host: process.env.HOST ?? "127.0.0.1",
    dataDir: path.resolve(process.env.AFTERGLOW_DATA_DIR ?? "./data"),
    baseUrl,
    cookieSecure: baseUrl.startsWith("https://"),
    scheduler: bool(process.env.AFTERGLOW_SCHEDULER, env !== "test"),
    demoGuest: bool(process.env.AFTERGLOW_DEMO_GUEST, env !== "production"),
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || null,
    aiModel,
    aiAnalysisModel: process.env.AFTERGLOW_AI_ANALYSIS_MODEL || aiModel,
    lobApiKey: process.env.LOB_API_KEY || null,
    // Real, paid mail needs this switch AND a live key AND an explicit approval in the app.
    allowLiveOrders: bool(process.env.AFTERGLOW_ALLOW_LIVE_ORDERS, false),
    webDir: path.resolve(process.env.AFTERGLOW_WEB_DIR ?? "./dist/web"),
    ...overrides,
  };
}
