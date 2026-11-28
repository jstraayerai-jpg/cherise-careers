import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import compress from "@fastify/compress";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import path from "node:path";
import { ZodError } from "zod";
import { principalFromSession, principalFromToken, SESSION_COOKIE, type Principal } from "../auth.ts";
import type { Ctx } from "../context.ts";
import { HttpError } from "../util.ts";
import { coreRoutes } from "./routes-core.ts";
import { mediaRoutes } from "./routes-media.ts";
import { cardRoutes } from "./routes-cards.ts";

declare module "fastify" {
  interface FastifyRequest {
    principal?: Principal;
  }
}

/** The signed-in parent (or an API token with full scope). Ingest-only tokens are refused. */
export function who(req: FastifyRequest): Principal {
  const p = req.principal;
  if (!p) throw new HttpError(401, "Please sign in.", "unauthenticated");
  if (p.scope === "ingest") throw new HttpError(403, "This token may only add photographs.", "ingest_only");
  return p;
}

/** Anyone allowed to add photographs: a session, an API token or an ingest token. */
export function uploader(req: FastifyRequest): Principal {
  if (!req.principal) throw new HttpError(401, "A valid token is required.", "unauthenticated");
  return req.principal;
}

export function setSessionCookie(ctx: Ctx, reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, { path: "/", httpOnly: true, sameSite: "lax", secure: ctx.config.cookieSecure, maxAge: 60 * 86400 });
}

export async function buildApp(ctx: Ctx): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024, trustProxy: true });
  // Text compresses 3–4×; photographs and PDFs are already compressed and are left alone.
  await app.register(compress, { global: true, threshold: 1024, encodings: ["br", "gzip"], customTypes: /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg\+xml)/ });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: 800 * 1024 * 1024, files: 80, fields: 20 } });

  app.addHook("onRequest", async (req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    // A child's archive must never be indexed, whatever it is deployed behind.
    reply.header("x-robots-tag", "noindex, nofollow, noarchive");
    if (!req.url.startsWith("/api/")) return;
    reply.header("cache-control", "no-store");
    const auth = req.headers.authorization;
    const bearer = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : undefined;
    req.principal = principalFromToken(ctx, bearer) ?? principalFromSession(ctx, req.cookies[SESSION_COOKIE]) ?? undefined;
    // State-changing requests from a browser must come from this origin (cookies are SameSite=Lax as well).
    if (req.principal?.kind === "session" && req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      if (origin && origin !== ctx.config.baseUrl) {
        // "null" (sandboxed pages, some redirects) and anything unparsable are refused, not trusted.
        let host: string | null = null;
        try {
          host = new URL(origin).host;
        } catch {
          host = null;
        }
        if (!host || host !== req.headers.host) throw new HttpError(403, "Cross-site request refused.", "bad_origin");
      }
    }
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return reply.status(400).send({ error: { code: "invalid", message: first?.message ?? "That doesn't look right.", details: { path: first?.path, issues: err.issues.length } } });
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      const message = e.code === "FST_REQ_FILE_TOO_LARGE" ? "That file is too large (the limit is 800 MB)." : e.statusCode === 429 ? "Too many attempts. Wait a minute and try again." : (e.message ?? "Bad request");
      return reply.status(e.statusCode).send({ error: { code: e.code ?? "bad_request", message } });
    }
    ctx.log.error(`unhandled: ${e.message ?? String(err)}`, err instanceof Error ? err.stack : undefined);
    return reply.status(500).send({ error: { code: "internal", message: "Something went wrong on our side. Nothing was sent or charged." } });
  });

  app.get("/api/health", async () => ({ ok: true, name: "afterglow", time: new Date().toISOString() }));
  coreRoutes(app, ctx);
  mediaRoutes(app, ctx);
  cardRoutes(app, ctx);
  app.all("/api/*", async () => {
    throw new HttpError(404, "No such endpoint.", "not_found");
  });

  // In production the server also serves the built web app.
  if (fs.existsSync(path.join(ctx.config.webDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: ctx.config.webDir,
      wildcard: false,
      maxAge: "1h",
      // Built assets carry a content hash in their name, so they can be cached for good.
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.header("cache-control", "public, max-age=31536000, immutable");
        else if (file.endsWith(".html")) res.header("cache-control", "no-cache");
      },
    });
    app.get("/*", async (_req, reply) => reply.header("cache-control", "no-cache").sendFile("index.html"));
  }
  return app;
}
