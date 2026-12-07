// Vercel function for /api/ai/:task (only used if SurfLab is deployed privately;
// see docs/ARCHITECTURE.md §7). Uses the Web Request/Response signature.
import { handleAi } from '../../server/ai/handler'

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const task = url.pathname.split('/').filter(Boolean).pop() ?? ''
  let body: unknown
  if (request.method === 'POST') {
    const raw = await request.text()
    if (raw.length > 256 * 1024) return Response.json({ error: 'bad_request', message: 'Request too large.' }, { status: 413 })
    try {
      body = raw ? JSON.parse(raw) : undefined
    } catch {
      return Response.json({ error: 'bad_request', message: 'Body is not JSON.' }, { status: 400 })
    }
  }
  const result = await handleAi({ task, method: request.method, authorization: request.headers.get('authorization'), body, env: process.env })
  return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } })
}

export const GET = handle
export const POST = handle
