// Serves /api/ai/:task from the Vite dev and preview servers, so the AI layer
// works locally with a key in .env.local and nothing deployed.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { handleAi, type Env } from './ai/handler'

const MAX_BODY = 256 * 1024

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('too_large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve(undefined)
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('bad_json'))
      }
    })
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function middleware(env: Env): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = req.url ?? ''
    const m = /^\/api\/ai\/([a-z-]+)(?:\?.*)?$/.exec(url)
    if (!m) return next()
    void (async () => {
      let body: unknown
      if (req.method === 'POST') {
        try {
          body = await readBody(req)
        } catch (e) {
          const tooLarge = e instanceof Error && e.message === 'too_large'
          return send(res, tooLarge ? 413 : 400, { error: 'bad_request', message: tooLarge ? 'Request too large.' : 'Body is not JSON.' })
        }
      }
      const result = await handleAi({ task: m[1], method: req.method ?? 'GET', authorization: req.headers.authorization, body, env })
      send(res, result.status, result.body)
    })().catch(() => send(res, 500, { error: 'provider_error', message: 'Unexpected server error.' }))
  }
}

export function surflabApi(): Plugin {
  let env: Env = {}
  return {
    name: 'surflab-api',
    configResolved(config) {
      // Load every variable from .env files (not only VITE_ ones) for server use only.
      // Real process env wins over files.
      env = { ...loadEnv(config.mode, config.root, ''), ...process.env }
    },
    configureServer(server) {
      server.middlewares.use(middleware(env))
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(env))
    },
  }
}
