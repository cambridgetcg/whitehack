import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import Ajv2020 from 'ajv/dist/2020.js'

import {
  MATH_EVIDENCE_V2_DOCUMENT_TYPE,
  addressMathEvidenceV2,
  parseMathEvidenceV2Bytes,
} from '../src/math-evidence-v2.js'
import { loadWitnessBundle, parseLeanAxiomsOutput, runRedBlue } from '../bin/whitehack-redblue.js'

const LAB_CONTRACTS = fileURLToPath(new URL('../lab/contracts', import.meta.url))
const LAB_LEAN = fileURLToPath(new URL('../lab/lean', import.meta.url))

function hasLakeToolchain() {
  const elanLake = join(homedir(), '.elan/bin/lake')
  const bin = existsSync(elanLake) ? elanLake : 'lake'
  try {
    execFileSync(bin, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

test('parseLeanAxiomsOutput parses standard, zero-axiom, multiline, and sorryAx lines accurately', () => {
  const sample = [
    "'WhitehackLab.BankSolvency.fixedBank_solvency_preserved' depends on axioms: [Quot.sound, propext]",
    "'WhitehackLab.Pure.id_eq' does not depend on any axioms",
    "'WhitehackLab.LongSymbol.multiline_axiom_list' depends on axioms: [propext,\n Classical.choice,\n Quot.sound]",
    "'WhitehackLab.Broken.cheat' depends on axioms: [sorryAx]",
  ].join('\n')
  assert.deepEqual(parseLeanAxiomsOutput(sample), [
    { symbol: 'WhitehackLab.BankSolvency.fixedBank_solvency_preserved', axioms: ['Quot.sound', 'propext'] },
    { symbol: 'WhitehackLab.Pure.id_eq', axioms: [] },
    { symbol: 'WhitehackLab.LongSymbol.multiline_axiom_list', axioms: ['Classical.choice', 'Quot.sound', 'propext'] },
    { symbol: 'WhitehackLab.Broken.cheat', axioms: ['sorryAx'] },
  ])
})

test('redblue runner emits schema-valid math-evidence/v2 with scanner + witness-json without external toolchains', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'whitehack-redblue-e2e-'))
  try {
    const bundlePath = join(dir, 'witness.json')
    await writeFile(bundlePath, JSON.stringify({
      engine: 'bun-test',
      version: '1.3.5',
      probes: [
        { id: 'RED-LAB-01', target: 'StaleOracleVault.sol:14', falsified: true, witness: { stalePrice: 100 } },
      ],
    }))
    const result = await runRedBlue({
      target: LAB_CONTRACTS,
      foundry: null,
      halmos: null,
      halmosSolver: 'yices',
      halmosLoop: 3,
      lean: null,
      leanAudit: 'AxiomAudit.lean',
      witnessJson: bundlePath,
      specReview: 'human-reviewed',
      out: null,
      json: true,
    })

    assert.equal(result.document.document_type, MATH_EVIDENCE_V2_DOCUMENT_TYPE)
    assert.equal(result.document.epistemic_summary.highest_tier, 'executable-witness')
    assert.equal(result.document.epistemic_summary.executable_witness_count, '1')
    assert.equal(result.document.epistemic_summary.falsified_count, '1')
    assert.ok(result.document.signal_vector.some((s) => s.check === 'stale-oracle'))

    const schema = JSON.parse(
      await readFile(new URL('../schema/math-evidence-v2.schema.json', import.meta.url), 'utf8'),
    )
    const validate = new Ajv2020({ strict: true }).compile(schema)
    assert.equal(validate(result.document), true, JSON.stringify(validate.errors))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test(
  'redblue runner builds real Lean 4 proofs and emits schema-valid math-evidence/v2',
  { skip: !hasLakeToolchain() ? 'Lean 4 (lake) toolchain not installed on this runner' : false },
  async () => {
  const result = await runRedBlue({
    target: LAB_CONTRACTS,
    foundry: null,
    halmos: null,
    halmosSolver: 'yices',
    halmosLoop: 3,
    lean: LAB_LEAN,
    leanAudit: 'AxiomAudit.lean',
    specReview: 'human-reviewed',
    out: null,
    json: true,
  })

  assert.equal(result.document.document_type, MATH_EVIDENCE_V2_DOCUMENT_TYPE)
  assert.equal(result.document.epistemic_summary.highest_tier, 'kernel-checked')
  assert.equal(result.document.epistemic_summary.kernel_checked_count, '10')
  assert.equal(result.document.epistemic_summary.standard_axioms_only, true)
  assert.equal(result.document.epistemic_summary.unreviewed_spec_count, '0')
  assert.match(result.address, /^sha256:[0-9a-f]{64}$/)

  const reparsed = parseMathEvidenceV2Bytes(new TextEncoder().encode(result.canonicalText))
  assert.equal(addressMathEvidenceV2(reparsed), result.address)

  // Verify whitehack triage actually flagged StaleOracleVault.sol in lab/contracts!
  assert.ok(
    result.document.signal_vector.some((s) => s.check === 'stale-oracle'),
    'expected stale-oracle finding in lab/contracts signal_vector',
  )

  const schema = JSON.parse(
    await readFile(new URL('../schema/math-evidence-v2.schema.json', import.meta.url), 'utf8'),
  )
  const validate = new Ajv2020({ strict: true }).compile(schema)
  assert.equal(validate(result.document), true, JSON.stringify(validate.errors))
})

test('loadWitnessBundle ingests go-test and bun-test probes into executable-witness receipts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'whitehack-witness-'))
  try {
    const bundlePath = join(dir, 'witness.json')
    await writeFile(bundlePath, JSON.stringify({
      engine: 'go-test',
      version: '1.25.0',
      probes: [
        { id: 'RED-1', target: 'x/foo.go:10', falsified: true, witness: { wrapped: 999 } },
        { id: 'CHECK-2', target: 'x/foo.go:20', falsified: false, witness: { blocked: true } },
      ],
    }))
    const loaded = loadWitnessBundle(bundlePath, `sha256:${'a'.repeat(64)}`, 'adversarially-reviewed')
    assert.equal(loaded.engine, 'go-test')
    assert.equal(loaded.receipts.length, 2)
    assert.equal(loaded.receipts[0].verdict, 'falsified-with-witness')
    assert.match(loaded.receipts[0].witness_digest, /^sha256:[0-9a-f]{64}$/)
    assert.equal(loaded.receipts[1].verdict, 'inconclusive')
    assert.equal(loaded.receipts[1].witness_digest, null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('loadWitnessBundle ingests node-test, cargo-test, and qemu-harness bundles and skipGenerated skips oversized .pb.go', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'whitehack-multi-engine-'))
  try {
    const srcDir = join(dir, 'repo')
    await mkdir(srcDir, { recursive: true })
    await writeFile(join(srcDir, 'clean.go'), 'package x\nfunc Ok() int { return 1 }\n')
    await writeFile(join(srcDir, 'query.pb.go'), 'package x\n' + '// generated\n'.repeat(10_500))

    for (const engine of ['node-test', 'cargo-test', 'qemu-harness']) {
      const bundlePath = join(dir, `${engine}.json`)
      await writeFile(bundlePath, JSON.stringify({
        engine,
        version: '1.0.0',
        probes: [{ id: 'P1', target: 'x.rs:1', falsified: false }],
      }))
      const loaded = loadWitnessBundle(bundlePath, `sha256:${'b'.repeat(64)}`, 'unreviewed')
      assert.equal(loaded.engine, engine)
      assert.equal(loaded.receipts.length, 1)
    }

    await assert.rejects(
      () => runRedBlue({ target: srcDir, skipGenerated: false, specReview: 'unreviewed' }),
      /line limit exceeded/i,
    )

    const bundlePath = join(dir, 'node-test.json')
    const result = await runRedBlue({
      target: srcDir,
      witnessJson: bundlePath,
      skipGenerated: true,
      specReview: 'unreviewed',
    })
    assert.equal(result.scanned.scope.files_scanned, 1)
    assert.equal(result.scanned.scope.excluded_paths, 1)
    assert.equal(result.document.epistemic_summary.executable_witness_count, '1')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
