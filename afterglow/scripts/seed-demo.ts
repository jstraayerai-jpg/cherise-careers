/**
 * Prepare (or rebuild) the demonstration household ahead of time, so the first visitor
 * does not wait for it.
 *
 *   npm run demo:seed            # create it if missing
 *   npm run demo:seed -- --reset # throw it away and build it again
 */
import { createContext } from "../server/src/index.ts";
import { ensureDemo, resetDemo } from "../server/src/demo/seed.ts";

const ctx = createContext({ scheduler: false });
const id = process.argv.includes("--reset") ? await resetDemo(ctx) : await ensureDemo(ctx);
const count = (table: string) => (ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE household_id = ?`).get(id) as { n: number }).n;
console.log(`Demonstration household ${id}: ${count("media")} memories, ${count("recipients")} recipients, ${count("editions")} weeks, ${count("orders")} simulated orders.`);
ctx.db.close();
