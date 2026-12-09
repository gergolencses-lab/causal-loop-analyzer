import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Local-only Anthropic proxy. The API key is read from the .env file on this
// machine (ANTHROPIC_API_KEY, deliberately WITHOUT the VITE_ prefix so Vite never
// bundles it) and is used only here, in the dev/preview server process.
// The browser calls /api/analyze; model, token limit and streaming are fixed here.
const MODEL = 'claude-opus-5-5'
const MAX_OUTPUT_TOKENS = 8192
const MAX_BODY_BYTES = 1_500_000

function localAnalyzeProxy(apiKey) {
  const handler = async (req, res, next) => {
    // Registered before Vite's base-path handling, so match with or without the base prefix.
    if (!req.url.split('?')[0].endsWith('/api/analyze')) return next()
    if (req.method !== 'POST') { res.statusCode = 405; return res.end('Method Not Allowed') }

    // CSRF guard: only this app's own page may spend the key. A foreign site in
    // the same browser must not be able to POST here (a "simple" text/plain
    // request needs no preflight), so require same-origin and a JSON content type.
    const site = req.headers['sec-fetch-site']
    const origin = req.headers.origin
    // Host must be a loopback name (blocks DNS rebinding, where a foreign domain
    // resolves to 127.0.0.1 and then Origin and Host trivially match). Origin must
    // parse and be the same loopback host; "null" or garbage counts as cross-origin.
    const LOOPBACK = ['localhost', '127.0.0.1', '[::1]']
    const hostName = String(req.headers.host || '').replace(/:\d+$/, '')
    let sameOrigin = LOOPBACK.includes(hostName)
    if (sameOrigin && origin) {
      try { sameOrigin = new URL(origin).host === req.headers.host } catch { sameOrigin = false }
    }
    const fetchOk = !site || site === 'same-origin' || site === 'none'
    const isJson = (req.headers['content-type'] || '').toLowerCase().startsWith('application/json')
    if (!sameOrigin || !fetchOk || !isJson) {
      res.statusCode = 403
      return res.end('Forbidden')
    }
    if (!apiKey) {
      res.statusCode = 500
      return res.end('ANTHROPIC_API_KEY is not set in your local .env file.')
    }

    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_BODY_BYTES) { res.statusCode = 413; return res.end('Payload Too Large') }
      chunks.push(chunk)
    }

    let parsed
    try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { parsed = null }
    if (!parsed || !Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      res.statusCode = 400
      return res.end('Bad Request')
    }

    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        stream: true,
        messages: parsed.messages,
      }),
    })

    res.statusCode = upstream.status
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'text/event-stream')
    res.setHeader('Cache-Control', 'no-store')
    if (!upstream.body) return res.end()
    const reader = upstream.body.getReader()
    req.on('close', () => reader.cancel().catch(() => {}))
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      res.write(value)
    }
    res.end()
  }

  return {
    name: 'local-analyze-proxy',
    configureServer(server) { server.middlewares.use(handler) },
    configurePreviewServer(server) { server.middlewares.use(handler) },
  }
}

export default defineConfig(({ mode }) => {
  // Empty prefix = read every variable from .env, but only use them here (Node side).
  const env = loadEnv(mode, __dirname, '')
  return {
    root: __dirname,
    base: '/causal-loop-analyzer/',
    plugins: [react(), tailwindcss(), localAnalyzeProxy(env.ANTHROPIC_API_KEY)],
  }
})
