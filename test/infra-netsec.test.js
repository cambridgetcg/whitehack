import assert from 'node:assert/strict'
import test from 'node:test'

import { CHECK_MANIFEST, scanText } from '../src/core.js'
import { evidenceCapsuleScannerProfile } from '../src/evidence-capsule-profiles.js'
import { SENSITIVE_SNIPPET } from '../src/redaction.js'

test('keeps bundled manifest count (52) and immutable 0.10.0 capsule profile (47) intact', () => {
  assert.equal(CHECK_MANIFEST.length, 52)
  assert.equal(evidenceCapsuleScannerProfile('0.10.0').check_count, 47)
  const ids = new Set(CHECK_MANIFEST.map((c) => c.id))
  for (const id of ['protocol-surface', 'disabled-cert-verification', 'insecure-protocol', 'password-auth']) {
    assert.ok(ids.has(id), `expected ${id} in CHECK_MANIFEST`)
  }
})

test('protocol-surface flags Cloudflare wrangler workers_dev/preview_urls bypass and fail_open', () => {
  const badWrangler = [
    'name = "edge-proxy"',
    'workers_dev = true',
    'preview_urls = true',
    'fail_open = true',
    'routes = [{ pattern = "api.example.test/*", zone_name = "example.test" }]',
  ].join('\n')

  const hits = scanText(badWrangler, { file: 'wrangler.toml' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(hits.length, 3)
  assert.match(hits[0].message, /workers_dev/i)
  assert.match(hits[2].message, /fail_open/i)

  const cleanWrangler = [
    'name = "edge-proxy"',
    '# workers_dev = true (comment must not trigger)',
    'workers_dev = false',
    'preview_urls = false',
    'fail_open = false',
    'routes = [{ pattern = "api.example.test/*", zone_name = "example.test" }]',
  ].join('\n')

  const cleanHits = scanText(cleanWrangler, { file: 'wrangler.toml' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(cleanHits.length, 0)
})

test('protocol-surface distinguishes loopback vs non-loopback OLLAMA_HOST and sensitive port binds', () => {
  const badEnv = [
    'OLLAMA_HOST=0.0.0.0:11434',
    'RPC_LISTEN=0.0.0.0:26657',
  ].join('\n')
  const envHits = scanText(badEnv, { file: '.env' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(envHits.length, 2)

  const cleanEnv = [
    'OLLAMA_HOST=http://127.0.0.1:11434',
    'RPC_LISTEN=127.0.0.1:26657',
  ].join('\n')
  const cleanEnvHits = scanText(cleanEnv, { file: '.env' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(cleanEnvHits.length, 0)

  const badPy = 'app.run(host="0.0.0.0", port=18789)\n'
  const pyHits = scanText(badPy, { file: 'gateway.py' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(pyHits.length, 1)

  const cleanJs = 'const ollama = process.env.OLLAMA_HOST || "http://127.0.0.1:11434"\n'
  const cleanJsHits = scanText(cleanJs, { file: 'client.js' })
    .filter(({ check }) => check === 'protocol-surface')
  assert.equal(cleanJsHits.length, 0)
})

test('protocol-surface and password-auth audit sshd hardening configs (.conf)', () => {
  const weakSshd = [
    'ListenAddress ::',
    'PasswordAuthentication yes',
    'KbdInteractiveAuthentication yes',
    'PermitRootLogin yes',
    'AllowTcpForwarding yes',
    'GatewayPorts yes',
  ].join('\n')

  const findings = scanText(weakSshd, { file: '000-sshd.conf' })
  const surfaceHits = findings.filter(({ check }) => check === 'protocol-surface')
  const authHits = findings.filter(({ check }) => check === 'password-auth')
  assert.equal(surfaceHits.length, 3)
  assert.equal(authHits.length, 3)
  assert.ok(authHits.every((h) => h.snippet === SENSITIVE_SNIPPET))

  const hardenedSshd = [
    '# Hardened LAN sshd drop-in',
    'ListenAddress 10.50.0.88',
    'PasswordAuthentication no',
    'KbdInteractiveAuthentication no',
    'PermitRootLogin no',
    'AllowTcpForwarding no',
    'GatewayPorts no',
    'PermitTunnel no',
  ].join('\n')
  const hardenedFindings = scanText(hardenedSshd, { file: '000-sshd.conf' })
    .filter(({ check }) => check === 'protocol-surface' || check === 'password-auth')
  assert.equal(hardenedFindings.length, 0)
})

test('disabled-cert-verification covers Python, Go, Rust, Env, and weak edge SSL config', () => {
  assert.ok(
    scanText('requests.get(url, verify=False)\n', { file: 'fetch.py' })
      .some(({ check }) => check === 'disabled-cert-verification'),
  )
  assert.ok(
    scanText('cfg := &tls.Config{InsecureSkipVerify: true}\n', { file: 'client.go' })
      .some(({ check }) => check === 'disabled-cert-verification'),
  )
  assert.ok(
    scanText('Client::builder().danger_accept_invalid_certs(true)\n', { file: 'client.rs' })
      .some(({ check }) => check === 'disabled-cert-verification'),
  )
  assert.ok(
    scanText('ssl = "flexible"\n', { file: 'edge.toml' })
      .some(({ check }) => check === 'disabled-cert-verification'),
  )
  assert.equal(
    scanText('ssl = "strict"\n# ssl = "flexible"\n', { file: 'edge.toml' })
      .filter(({ check }) => check === 'disabled-cert-verification').length,
    0,
  )
})

test('insecure-protocol flags plaintext chain RPC/REST across Python/Go/TOML and skips loopback', () => {
  const chainConfig = [
    'rpc_url = "http://validator.kingdom.internal:26657"',
    'rest_url = "http://validator.kingdom.internal:1317"',
    'local_rpc = "http://127.0.0.1:26657"',
    '# http://validator.kingdom.internal:26657',
  ].join('\n')
  const hits = scanText(chainConfig, { file: 'chain.toml' })
    .filter(({ check }) => check === 'insecure-protocol')
  assert.equal(hits.length, 2)
  assert.ok(hits.every((h) => h.snippet === SENSITIVE_SNIPPET))
  assert.match(hits[0].message, /26657/)
})
