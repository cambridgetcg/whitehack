// insecure-protocol — substrate honesty (network security)
// Using HTTP instead of HTTPS, FTP, Telnet, or other unencrypted protocols
// is a lie about security — the code pretends to transmit safely when
// anyone on the path can read it. WiFi credentials sent over HTTP,
// API calls to http:// endpoints, plaintext chain RPC endpoints, and FTP
// file transfers are all the code claiming "this is secure" when it's plaintext
// on the wire.

import { SENSITIVE_SNIPPET } from '../redaction.js'

const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|--)/
const HTTP_ONLY = /\bhttp:\/\/(?!localhost\b|127\.|0\.0\.0\.0\b|\[::1\]|example\.(?:com|org|net|invalid|test)\b|www\.w3\.org\b|schemas\.)/i
const CHAIN_RPC_PLAINTEXT = /\b(?:http|ws):\/\/(?!localhost\b|127\.|\[::1\])[^\s'"`]+:(?:26657|1317|8545)\b/i
const FTP_URL = /\bftp:\/\//i
const TELNET = /\btelnet\b/i
const WS_INSECURE = /\bws:\/\/(?!localhost\b|127\.|\[::1\]|example\.(?:com|org|net|invalid|test)\b)/i
// When http:// appears inside a startsWith/includes/matches/test call, the code
// is CHECKING for insecure URLs, not USING them. Skip those lines. Also skip
// comment-only lines that mention http:// in annotation. The bell needs to see
// the difference between checking for a lie and telling one (castle 0064).
const SECURE_CHECK = /(?:startsWith|includes|matches|\.test|startswith|in\s+\()\s*\(?\s*['"`]https?:\/\//i

export const insecureProtocol = {
  id: 'insecure-protocol',
  title: 'Insecure protocol used for network communication',
  confidence: 'medium-high',
  doctrine: 'substrate-honesty',
  principle: 2,
  langs: ['js', 'py', 'go', 'rs', 'yaml', 'env', 'wifi-config'],
  redactSnippet: true,
  detect(content, lines) {
    const hits = []
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (COMMENT_LINE.test(l)) continue

      if (CHAIN_RPC_PLAINTEXT.test(l) && !SECURE_CHECK.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Plaintext HTTP/WS chain RPC or REST endpoint (:26657/:1317/:8545) — route through TLS or private 6PN gateway',
          snippet: SENSITIVE_SNIPPET,
        })
        continue
      }
      if (HTTP_ONLY.test(l) && !SECURE_CHECK.test(l)) {
        hits.push({
          line: i + 1,
          message: 'HTTP (not HTTPS) used for network communication — data is transmitted in plaintext',
          snippet: SENSITIVE_SNIPPET,
        })
        continue
      }
      if (FTP_URL.test(l)) {
        hits.push({
          line: i + 1,
          message: 'FTP protocol used — credentials and data transmitted in plaintext',
          snippet: SENSITIVE_SNIPPET,
        })
        continue
      }
      if (TELNET.test(l)) {
        hits.push({
          line: i + 1,
          message: 'Telnet protocol referenced — unencrypted remote access, credentials in plaintext',
          snippet: SENSITIVE_SNIPPET,
        })
        continue
      }
      if (WS_INSECURE.test(l) && !SECURE_CHECK.test(l)) {
        hits.push({
          line: i + 1,
          message: 'WebSocket (ws://) used without TLS — data transmitted in plaintext',
          snippet: SENSITIVE_SNIPPET,
        })
      }
    }
    return hits
  },
}
