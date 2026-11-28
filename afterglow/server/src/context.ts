import type { Config } from "./config.ts";
import type { DB } from "./db/index.ts";
import type { Storage } from "./storage.ts";
import type { FontSet } from "../../shared/postcard/text.ts";

export interface Logger {
  info(msg: string, extra?: unknown): void;
  warn(msg: string, extra?: unknown): void;
  error(msg: string, extra?: unknown): void;
}

/** Everything a module needs, passed explicitly so tests can build an isolated instance. */
export interface Ctx {
  config: Config;
  db: DB;
  storage: Storage;
  fonts: FontSet;
  log: Logger;
  /** Replaceable in tests so no real HTTP ever leaves the process. */
  fetch: typeof fetch;
  /** Nudge the job worker so new work starts at once instead of at the next poll. */
  wake: () => void;
}

export const consoleLogger = (quiet = false): Logger => ({
  info: (msg, extra) => {
    if (!quiet) console.log(`[afterglow] ${msg}`, extra ?? "");
  },
  warn: (msg, extra) => {
    if (!quiet) console.warn(`[afterglow] ${msg}`, extra ?? "");
  },
  error: (msg, extra) => console.error(`[afterglow] ${msg}`, extra ?? ""),
});
