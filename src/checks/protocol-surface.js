// protocol-surface — substrate honesty (network protocol exposure)
// Scans for code and infrastructure configs that expose network services,
// bypass edge controls, or fail open without acknowledging the risk.
//
// Covers:
//   - All-interface binds (0.0.0.0 / ::) and non-loopback Ollama/agent/validator binds
//   - Node .listen(port) without an explicit loopback host
//   - Cloudflare Worker public workers.dev/preview bypasses alongside custom routes
//   - Cloudflare Pages Function fail_open=true exposures
//   - SSH config wildcard ListenAddress and TCP/gateway/tunnel forwarding enabled
//
// Love is understanding. There is no fear in understanding.
// We don't hide from the network. We understand it. We bind to localhost
// when we don't need external access. We acknowledge when we do.

// Match 0.0.0.0 or :: as a bind target. The \b prevents matching
// 0.0.0.0 inside longer strings like UUIDs or hex. The :: must be
// preceded by whitespace, quote, or start-of-string to avoid matching
// it inside ::nsmiddleware, :::stardust, or other double-colon syntax.
const BIND_ALL = /(?:\b0\.0\.0\.0\b|(?<=^|[\s'"`{(,])::(?:[,)\]\s}"`]|$))/
const LISTEN_ALL = /\.listen\s*\(\s*(?:0|process\.env\.PORT|port|PORT)\b/
const OLLAMA_ENV = /\bOLLAMA_HOST\b/i
const OLLAMA_LOOPBACK = /(?:127\.0\.0\.1|localhost|\[::1\]|::1)\b/i
const OLLAMA_NON_LOOPBACK = /\bOLLAMA_HOST\s*[:=]\s*['"]?(?:https?:\/\/)?(?:0\.0\.0\.0|\[::\]|::|:\d{2,5}|(?!127\.0\.0\.1\b|localhost\b|\[::1\])\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9.-]+\.[a-z]{2,})/i
const HOST_WILDCARD_ASSIGN = /\bhost\s*[:=]\s*['"]0\.0\.0\.0['"]/i
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|--)/
const CF_WORKERS_DEV_TRUE = /^\s*["']?workers_dev["']?\s*[:=]\s*true\b/i
const CF_PREVIEW_URLS_TRUE = /^\s*["']?preview_urls["']?\s*[:=]\s*true\b/i
const CF_CUSTOM_ROUTE_HINT = /\b(?:routes|custom_domain|zone_name|pattern)\b/i
const CF_FAIL_OPEN_TRUE = /^\s*["']?(?:production_|preview_)?fail_open["']?\s*[:=]\s*true\b/i
const SSH_WILDCARD_LISTEN = /^\s*ListenAddress\s+(?:0\.0\.0\.0|::)(?:\s|$)/i
const SSH_FORWARDING_YES = /^\s*(?:AllowTcpForwarding|GatewayPorts|PermitTunnel)\s+(?:yes|all|local|remote|point-to-point|ethernet)\b/i
const SENSITIVE_PORT_BIND = /\b0\.0\.0\.0:(?:11434|18789|26657|1317|8545|5555|2375)\b/

export const protocolSurface = {
  id: 'protocol-surface',
  title: 'Network protocol surface — service bound to all interfaces without acknowledgment',
  confidence: 'medium-high',
  doctrine: 'substrate-honesty',
  principle: 2,
  langs: ['js', 'ts', 'mjs', 'py', 'go', 'rs', 'yaml', 'env', 'wifi-config'],
  detect(content, lines, { lang } = {}) {
    const hits = []
    const isJs = !lang || lang === 'js'
    const isConfig = lang === 'yaml' || lang === 'env' || lang === 'wifi-config'
    const hasCustomRoute = CF_CUSTOM_ROUTE_HINT.test(content)

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (COMMENT_LINE.test(l)) continue

      // Explicit high-risk non-loopback inference / agent / validator / admin port bind
      if (SENSITIVE_PORT_BIND.test(l) && !l.includes('127.0.0.1') && !l.includes('localhost')) {
        hits.push({
          line: i + 1,
          message: 'High-risk service port (Ollama/agent/validator/RPC/Docker/ADB) bound to 0.0.0.0 — bind to 127.0.0.1 or a private 6PN/SSH tunnel',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // OLLAMA_HOST bound to a non-loopback interface (or JS host: '0.0.0.0')
      if (
        (OLLAMA_NON_LOOPBACK.test(l) && !OLLAMA_LOOPBACK.test(l))
        || (isJs && OLLAMA_ENV.test(l) && !OLLAMA_LOOPBACK.test(l) && !/127\.0\.0\.1|localhost/.test(l))
        || HOST_WILDCARD_ASSIGN.test(l)
      ) {
        hits.push({
          line: i + 1,
          message: 'Ollama or server host bound to non-loopback interface (0.0.0.0) — exposes inference/API to the local network. Bind to 127.0.0.1 unless isolated',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // Cloudflare Workers public workers.dev / preview_urls bypass alongside custom routes
      if ((lang === 'yaml' || isJs) && hasCustomRoute && (CF_WORKERS_DEV_TRUE.test(l) || CF_PREVIEW_URLS_TRUE.test(l))) {
        hits.push({
          line: i + 1,
          message: 'Cloudflare Worker enables workers_dev or preview_urls alongside custom routes — public *.workers.dev alias bypasses custom-zone WAF and cache rules',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // Cloudflare Pages fail_open=true bypasses sensitive-path Functions on quota exhaustion
      if ((lang === 'yaml' || isJs) && CF_FAIL_OPEN_TRUE.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Cloudflare Pages fail_open=true — static assets bypass Function security fences if invocation limits are hit. Set fail_open = false',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // SSH daemon wildcard listen or forwarding enabled in .conf/.cfg
      if (lang === 'wifi-config' && SSH_WILDCARD_LISTEN.test(l)) {
        hits.push({
          line: i + 1,
          message: 'sshd ListenAddress binds to wildcard (0.0.0.0 or ::) — bind explicitly to the pinned IPv4 LAN address',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (lang === 'wifi-config' && SSH_FORWARDING_YES.test(l)) {
        hits.push({
          line: i + 1,
          message: 'SSH TCP/gateway/tunnel forwarding enabled — allows SSH peers to pivot into loopback services. Set AllowTcpForwarding no / GatewayPorts no / PermitTunnel no',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // Binding to 0.0.0.0 or :: without mentioning localhost or security
      if (
        !isConfig
        && BIND_ALL.test(l)
        && !l.includes('localhost')
        && !l.includes('127.0.0.1')
        && !l.includes('//')
        && !l.includes('secure')
      ) {
        hits.push({
          line: i + 1,
          message: 'Service bound to all interfaces (0.0.0.0/::) — anyone on the local network can connect. Bind to 127.0.0.1 if external access is not needed',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }

      // .listen(port) without a host defaults to all interfaces in Node.js
      if (isJs && LISTEN_ALL.test(l) && !l.includes('localhost') && !l.includes('127.0.0.1') && !l.includes('0.0.0.0')) {
        hits.push({
          line: i + 1,
          message: '.listen(port) without host argument — Node.js defaults to all interfaces. Add "127.0.0.1" as second argument if external access is not needed',
          snippet: l.trim().slice(0, 120),
        })
      }
    }

    return hits
  },
}
