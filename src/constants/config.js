// Client-side configuration.
//
// The browser talks only to the local dev/preview server (see vite.config.js),
// which holds the Anthropic API key from the machine's own .env file. The key
// is never part of the bundle and never leaves this computer except to Anthropic.
// base is '/causal-loop-analyzer/', so the endpoint is resolved against it.
export const PROXY_URL = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/analyze`
