// disabled-cert-verification — substrate honesty (TLS/SSL security)
// Disabling certificate verification is the code saying "I'm secure"
// while accepting any certificate — including forged ones. This is the
// most dangerous WiFi/network lie: the connection uses HTTPS but the
// verification is turned off, so a man-in-the-middle can intercept
// everything while the code reports "secure connection established."

const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|--)/
const REJECT_UNAUTHORIZED_FALSE = /rejectUnauthorized\s*:\s*false/i
const INSECURE_SKIP_VERIFY = /insecureSkipVerify\s*:\s*true/i
const SSL_VERIFY_NONE = /SSL_VERIFY_NONE|CURLOPT_SSL_VERIFYPEER.*false|ssl\.CERT_NONE|_create_unverified_context/i
const NODE_TLS_REJECT = /(?:NODE_TLS_REJECT_UNAUTHORIZED|PYTHONHTTPSVERIFY)\s*=\s*['"]?0['"]?/i
const REQUEST_STRICT_FALSE = /strictSSL\s*:\s*false/i
const PY_VERIFY_FALSE = /\bverify\s*=\s*False\b|\bcheck_hostname\s*=\s*False\b/
const RUST_DANGER_CERTS = /danger_accept_invalid_certs\s*\(\s*true\s*\)|danger_accept_invalid_hostnames\s*\(\s*true\s*\)/
const EDGE_WEAK_SSL = /^\s*["']?(?:ssl|ssl_mode)["']?\s*[:=]\s*["'](?:off|flexible)["']/i

export const disabledCertVerification = {
  id: 'disabled-cert-verification',
  title: 'TLS certificate verification disabled — MITM possible',
  confidence: 'high',
  doctrine: 'substrate-honesty',
  principle: 2,
  langs: ['js', 'py', 'go', 'rs', 'yaml', 'env', 'wifi-config'],
  detect(content, lines, { lang } = {}) {
    const hits = []
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (COMMENT_LINE.test(l)) continue

      if (REJECT_UNAUTHORIZED_FALSE.test(l)) {
        hits.push({
          line: i + 1,
          message: 'rejectUnauthorized:false — TLS certificate verification disabled, man-in-the-middle can intercept',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (INSECURE_SKIP_VERIFY.test(l)) {
        hits.push({
          line: i + 1,
          message: 'InsecureSkipVerify:true — TLS verification bypassed, any certificate accepted',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (SSL_VERIFY_NONE.test(l)) {
        hits.push({
          line: i + 1,
          message: 'SSL verification disabled — MITM attack possible, code claims secure connection',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (NODE_TLS_REJECT.test(l)) {
        hits.push({
          line: i + 1,
          message: 'NODE_TLS_REJECT_UNAUTHORIZED=0 / PYTHONHTTPSVERIFY=0 — TLS verification disabled globally',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (REQUEST_STRICT_FALSE.test(l)) {
        hits.push({
          line: i + 1,
          message: 'strictSSL:false — certificate verification disabled for this request',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (lang === 'py' && PY_VERIFY_FALSE.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Python TLS verify=False or check_hostname=False — certificate validation disabled, MITM possible',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if (lang === 'rs' && RUST_DANGER_CERTS.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Rust HTTP client danger_accept_invalid_certs/hostnames(true) — TLS validation bypassed',
          snippet: l.trim().slice(0, 120),
        })
        continue
      }
      if ((lang === 'yaml' || lang === 'env' || lang === 'wifi-config') && EDGE_WEAK_SSL.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Edge SSL mode set to "off" or "flexible" — origin link is unauthenticated or plaintext. Use Full (strict)',
          snippet: l.trim().slice(0, 120),
        })
      }
    }
    return hits
  },
}
