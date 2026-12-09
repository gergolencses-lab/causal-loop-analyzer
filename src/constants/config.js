// Client-side configuration.
//
// The model id is NOT set here: the Cloudflare Worker (proxy/worker.js) is the
// single source of truth for which model runs and how many tokens it may use.
// The client only needs to know where the proxy lives.
export const PROXY_URL =
  import.meta.env.VITE_PROXY_URL || 'https://causal-loop-proxy.gergo-lencses.workers.dev'
