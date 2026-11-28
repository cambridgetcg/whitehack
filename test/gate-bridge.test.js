import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

import { CHECK_MANIFEST } from '../src/core.js'
import {
  CHECK_NEN,
  TITLE_TO_CHECK,
  classifyFindings,
  parseWhitehackJson,
  parseWhitehackOutput,
  scanRepo,
} from '../bin/whitehack-gate-bridge.js'

describe('whitehack-gate-bridge dynamic CHECK_MANIFEST parity', () => {
  it('covers 100% of bundled CHECK_MANIFEST checks in CHECK_NEN and TITLE_TO_CHECK', () => {
    assert.equal(Object.keys(CHECK_NEN).length, CHECK_MANIFEST.length)
    for (const check of CHECK_MANIFEST) {
      const entry = CHECK_NEN[check.id]
      assert.ok(entry, `missing CHECK_NEN entry for ${check.id}`)
      assert.equal(entry.cs, check.principle)
      assert.equal(entry.severity, check.confidence)
      assert.equal(TITLE_TO_CHECK[check.title], check.id)
    }
  })

  it('classifies WiFi, Bluetooth, network, API, and wallet findings without dropping them', () => {
    const sample = [
      { check_id: 'protocol-surface', file: 'a.js', line: 1, severity: 'medium-high', message: 'bind' },
      { check_id: 'wifi-evil-twin', file: 'b.js', line: 2, severity: 'medium-high', message: 'ssid' },
      { check_id: 'bluetooth-protocol', file: 'c.js', line: 3, severity: 'high', message: 'bt' },
      { check_id: 'api-status-lie', file: 'd.js', line: 4, severity: 'high', message: 'api' },
      { check_id: 'wallet-key-egress', file: 'e.js', line: 5, severity: 'medium-high', message: 'wallet' },
    ]
    const classified = classifyFindings(sample)
    assert.equal(Object.values(classified.checkCounts).reduce((a, b) => a + b, 0), 5)
    assert.equal(classified.checkCounts['protocol-surface'], 1)
    assert.equal(classified.checkCounts['wifi-evil-twin'], 1)
    assert.equal(classified.checkCounts['bluetooth-protocol'], 1)
    assert.equal(classified.checkCounts['api-status-lie'], 1)
    assert.equal(classified.checkCounts['wallet-key-egress'], 1)
  })

  it('fails closed on invalid or incomplete scanner JSON output', () => {
    const broken = parseWhitehackJson('not json')
    assert.equal(broken._scannerBroken, true)

    const incomplete = parseWhitehackJson(JSON.stringify({ document_type: 'whitehack-scan/v1', complete: false, status: 'error', findings: [] }))
    assert.equal(incomplete._scannerBroken, true)
  })

  it('parses legacy text report format and scans examples/ end-to-end via JSON', () => {
    const parsed = parseWhitehackOutput(
      '  src/server.js\n    ! L12  Network protocol surface — service bound to all interfaces without acknowledgment  (substrate-honesty · medium-high · CS#2)\n',
    )
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0].check_id, 'protocol-surface')

    const findings = scanRepo(resolve('examples'))
    assert.ok(Array.isArray(findings), 'examples/ scan should return findings array')
    assert.ok(findings.length > 0, 'examples/ contains intentional findings')
  })
})
