import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import Ajv2020 from 'ajv/dist/2020.js'

import { CHECK_MANIFEST } from '../src/core.js'
import {
  EVIDENCE_CAPSULE_SCANNER_VERSION,
  createEvidenceCapsule,
} from '../src/evidence-capsule.js'
import {
  EPISTEMIC_TIERS,
  MATH_EVIDENCE_V2_ADDRESS_ALGORITHM,
  MATH_EVIDENCE_V2_DOCUMENT_TYPE,
  MATH_EVIDENCE_V2_MEDIA_TYPE,
  MAX_MATH_EVIDENCE_V2_BYTES,
  STANDARD_LEAN_AXIOMS,
  addressMathEvidenceV2,
  canonicalizeMathEvidenceV2,
  createMathEvidenceV2,
  encodeMathEvidenceV2,
  parseMathEvidenceV2Bytes,
} from '../src/math-evidence-v2.js'
import { createScanResult } from '../src/result.js'

const DIGEST_A = `sha256:${'a'.repeat(64)}`
const DIGEST_B = `sha256:${'b'.repeat(64)}`
const DIGEST_C = `sha256:${'c'.repeat(64)}`

function scope() {
  return {
    files_scanned: 1,
    bytes_scanned: 64,
    entries_observed: 1,
    excluded_paths: 0,
    non_regular_paths: 0,
    unsupported_files: 0,
    excluded_basenames: [
      '.git', '.hg', '.next', '.svn', 'build', 'coverage', 'dist',
      'node_modules', 'out', 'vendor',
    ],
    limits: {
      maxFiles: 10_000,
      maxFileBytes: 1024 * 1024,
      maxTotalBytes: 64 * 1024 * 1024,
      maxEntries: 100_000,
      maxDepth: 64,
      maxPathBytes: 4096,
      maxLinesPerFile: 10_000,
      maxFindings: 10_000,
    },
  }
}

function capsule() {
  const manifest = CHECK_MANIFEST.find(({ id }) => id === 'lean-sorry')
  assert.ok(manifest)
  return createEvidenceCapsule(createScanResult({
    version: EVIDENCE_CAPSULE_SCANNER_VERSION,
    checkCount: CHECK_MANIFEST.length,
    target: 'lab',
    findings: [{
      file: 'lab/Dishonest.lean',
      line: 3,
      check: manifest.id,
      title: manifest.title,
      confidence: manifest.confidence,
      doctrine: manifest.doctrine,
      principle: manifest.principle,
      message: 'sorry hole',
      snippet: 'sorry',
    }],
    scope: scope(),
    redacted: true,
  }))
}

function unknownAxis(note = null) {
  return {
    disposition: 'unknown',
    claim: null,
    support: [],
    refute: [],
    quantities: [],
    note,
  }
}

function axes() {
  return {
    observation: {
      disposition: 'assessed',
      claim: 'Red/Blue verification run recorded both a Foundry falsification witness and a Lean 4 kernel proof.',
      support: [{ id: 'urn:receipt:lean:fixed-bank', digest: DIGEST_A }],
      refute: [],
      quantities: [{
        name: 'drained-wei',
        value: { kind: 'integer', integer: '5000000000000000000' },
        unit: 'wei',
        scale: { base_unit: 'ether', numerator: '1', denominator: '1000000000000000000' },
      }],
      note: null,
    },
    hypothesis: unknownAxis(),
    reproduction: {
      disposition: 'assessed',
      claim: 'Foundry and Halmos synthesized a concrete counterexample against VulnerableBank.',
      support: [{ id: 'urn:receipt:halmos:vuln-bank', digest: DIGEST_C }],
      refute: [],
      quantities: [],
      note: null,
    },
    impact: unknownAxis(),
    provenance: unknownAxis(),
    authorization: {
      disposition: 'refused',
      claim: null,
      support: [],
      refute: [],
      quantities: [],
      note: null,
    },
  }
}

function receipts() {
  return [
    {
      id: 'urn:whitehack:receipt:lean:fixed-bank-solvency',
      axis: 'observation',
      polarity: 'support',
      epistemic_tier: 'kernel-checked',
      verdict: 'proved-in-kernel',
      checker: {
        engine: 'lean4-kernel',
        version: '4.36.0',
        independent_checkers: ['lake-build'],
      },
      claim_symbol: 'WhitehackLab.FixedBank.solvency_preserved',
      target_digest: DIGEST_A,
      spec_digest: DIGEST_B,
      witness_digest: null,
      axioms: ['propext', 'Classical.choice'],
      sorry_free: true,
      bound: null,
      spec_review: 'human-reviewed',
    },
    {
      id: 'urn:whitehack:receipt:halmos:vulnerable-bank-solvency',
      axis: 'reproduction',
      polarity: 'refute',
      epistemic_tier: 'bounded-symbolic',
      verdict: 'falsified-with-witness',
      checker: {
        engine: 'halmos',
        version: '0.3.3',
        independent_checkers: ['forge-1.8.5'],
      },
      claim_symbol: 'ReentrancySymbolicTest.check_vulnerableBank_solvency',
      target_digest: DIGEST_A,
      spec_digest: DIGEST_B,
      witness_digest: DIGEST_C,
      axioms: [],
      sorry_free: null,
      bound: { kind: 'loop-unroll', depth: '2' },
      spec_review: 'unreviewed',
    },
    {
      id: 'urn:whitehack:receipt:forge:reentrancy-poc',
      axis: 'reproduction',
      polarity: 'refute',
      epistemic_tier: 'executable-witness',
      verdict: 'falsified-with-witness',
      checker: {
        engine: 'forge-evm',
        version: '1.8.5',
        independent_checkers: [],
      },
      claim_symbol: 'ReentrancyTest.testReentrancyAttack',
      target_digest: DIGEST_A,
      spec_digest: DIGEST_B,
      witness_digest: DIGEST_C,
      axioms: [],
      sorry_free: null,
      bound: null,
      spec_review: 'human-reviewed',
    },
  ]
}

test('creates a deterministic schema-valid v2 document with derived epistemic summary', async () => {
  const doc = createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: receipts(),
  })

  assert.equal(doc.document_type, MATH_EVIDENCE_V2_DOCUMENT_TYPE)
  assert.equal(doc.complete, true)
  assert.deepEqual(EPISTEMIC_TIERS, [
    'heuristic-prompt',
    'executable-witness',
    'bounded-symbolic',
    'kernel-checked',
  ])
  assert.deepEqual(STANDARD_LEAN_AXIOMS, ['Classical.choice', 'Quot.sound', 'propext'])
  assert.deepEqual(
    doc.verification_receipts.map((r) => r.id),
    [
      'urn:whitehack:receipt:forge:reentrancy-poc',
      'urn:whitehack:receipt:halmos:vulnerable-bank-solvency',
      'urn:whitehack:receipt:lean:fixed-bank-solvency',
    ],
  )
  assert.deepEqual(doc.verification_receipts[2].axioms, ['Classical.choice', 'propext'])
  assert.deepEqual(doc.epistemic_summary, {
    highest_tier: 'kernel-checked',
    receipt_count: '3',
    kernel_checked_count: '1',
    bounded_symbolic_count: '1',
    executable_witness_count: '1',
    falsified_count: '2',
    unreviewed_spec_count: '1',
    standard_axioms_only: true,
  })
  assert.equal(doc.boundaries.inferences_performed.proof_to_intent_alignment, false)
  assert.equal(doc.boundaries.authorization_effect, 'none')

  const bytes = encodeMathEvidenceV2(doc)
  assert.deepEqual(parseMathEvidenceV2Bytes(bytes), doc)
  const expectedDigest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(
    addressMathEvidenceV2(doc),
    `${MATH_EVIDENCE_V2_ADDRESS_ALGORITHM}:${expectedDigest}`,
  )

  const schema = JSON.parse(
    await readFile(new URL('../schema/math-evidence-v2.schema.json', import.meta.url), 'utf8'),
  )
  const validate = new Ajv2020({ strict: true }).compile(schema)
  assert.equal(validate(doc), true, JSON.stringify(validate.errors))
  assert.equal(schema.additionalProperties, false)
  for (const def of Object.values(schema.$defs)) {
    if (def.type === 'object') assert.equal(def.additionalProperties, false)
  }
})

test('detects non-standard axioms and enforces strict tier/verdict/witness invariants', () => {
  const nonStandard = receipts()
  nonStandard[0].axioms.push('Lean.ofReduceBool')
  const withCompilerTrust = createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: nonStandard,
  })
  assert.equal(withCompilerTrust.epistemic_summary.standard_axioms_only, false)

  const noReceipts = createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: [],
  })
  assert.equal(noReceipts.epistemic_summary.highest_tier, 'heuristic-prompt')
  assert.equal(noReceipts.epistemic_summary.standard_axioms_only, null)

  // Formal receipt cannot target authorization axis
  const authReceipt = receipts()
  authReceipt[0].axis = 'authorization'
  assert.throws(
    () => createMathEvidenceV2({ capsule: capsule(), axes: axes(), verification_receipts: authReceipt }),
    /axis is invalid/,
  )

  // kernel-checked cannot allow sorry_free=false or sorryAx
  const withSorry = receipts()
  withSorry[0].sorry_free = false
  assert.throws(
    () => createMathEvidenceV2({ capsule: capsule(), axes: axes(), verification_receipts: withSorry }),
    /sorry_free/,
  )
  const withSorryAx = receipts()
  withSorryAx[0].axioms.push('sorryAx')
  assert.throws(
    () => createMathEvidenceV2({ capsule: capsule(), axes: axes(), verification_receipts: withSorryAx }),
    /sorryAx/,
  )

  // bounded-symbolic requires bound
  const missingBound = receipts()
  missingBound[1].bound = null
  assert.throws(
    () => createMathEvidenceV2({ capsule: capsule(), axes: axes(), verification_receipts: missingBound }),
    /bound is required/,
  )

  // falsified-with-witness requires witness_digest
  const missingWitness = receipts()
  missingWitness[2].witness_digest = null
  assert.throws(
    () => createMathEvidenceV2({ capsule: capsule(), axes: axes(), verification_receipts: missingWitness }),
    /witness_digest is required/,
  )

  // Tampered epistemic_summary rejected by parser
  const tampered = structuredClone(createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: receipts(),
  }))
  tampered.epistemic_summary.unreviewed_spec_count = '0'
  assert.throws(
    () => canonicalizeMathEvidenceV2(tampered),
    /epistemic_summary\.unreviewed_spec_count/,
  )

  assert.throws(
    () => parseMathEvidenceV2Bytes(new Uint8Array(MAX_MATH_EVIDENCE_V2_BYTES + 1)),
    /byte limit/,
  )
})

test('math-evidence-v2 module graph is zero-I/O and exported by package.json', async () => {
  const source = await readFile(new URL('../src/math-evidence-v2.js', import.meta.url), 'utf8')
  assert.match(source, /from 'node:crypto'/)
  assert.match(source, /from 'node:buffer'/)
  assert.doesNotMatch(
    source,
    /from ['"]node:(?:fs|child_process|http|https|net|tls|dgram|dns|process|os|path|url)/u,
  )
  assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(|\bfetch\s*\(|\bDate\.now\s*\(|\bMath\.random\s*\(/u)

  const api = await import('@agenttool/whitehack-scan/math-evidence-v2')
  assert.equal(api.createMathEvidenceV2, createMathEvidenceV2)
  assert.equal(api.MATH_EVIDENCE_V2_MEDIA_TYPE, MATH_EVIDENCE_V2_MEDIA_TYPE)
  const schemaUrl = import.meta.resolve('@agenttool/whitehack-scan/math-evidence-v2-schema.json')
  assert.equal(
    fileURLToPath(schemaUrl),
    fileURLToPath(new URL('../schema/math-evidence-v2.schema.json', import.meta.url)),
  )
})

test('accepts go-test and bun-test executable-witness receipts under Ajv2020 and canonical round-trip', async () => {
  const schema = JSON.parse(
    await readFile(new URL('../schema/math-evidence-v2.schema.json', import.meta.url), 'utf8'),
  )
  const validate = new Ajv2020({ strict: true }).compile(schema)

  const doc = createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: [
      {
        id: 'urn:whitehack:receipt:go-test:RED-ZRN-01',
        axis: 'reproduction',
        polarity: 'refute',
        epistemic_tier: 'executable-witness',
        verdict: 'falsified-with-witness',
        checker: { engine: 'go-test', version: '1.25.0', independent_checkers: [] },
        claim_symbol: 'x/vesting_rewards/keeper.FalsifyVesting',
        target_digest: DIGEST_A,
        spec_digest: DIGEST_B,
        witness_digest: DIGEST_C,
        axioms: [],
        sorry_free: null,
        bound: null,
        spec_review: 'adversarially-reviewed',
      },
      {
        id: 'urn:whitehack:receipt:bun-test:RED-AT-01',
        axis: 'reproduction',
        polarity: 'refute',
        epistemic_tier: 'executable-witness',
        verdict: 'falsified-with-witness',
        checker: { engine: 'bun-test', version: '1.3.5', independent_checkers: [] },
        claim_symbol: 'services/identity/crypto.canonicalFederationWakeHandshakeBytes',
        target_digest: DIGEST_A,
        spec_digest: DIGEST_B,
        witness_digest: DIGEST_C,
        axioms: [],
        sorry_free: null,
        bound: null,
        spec_review: 'adversarially-reviewed',
      },
    ],
  })

  assert.equal(validate(doc), true, JSON.stringify(validate.errors))
  assert.equal(doc.epistemic_summary.highest_tier, 'executable-witness')
  assert.equal(doc.epistemic_summary.executable_witness_count, '2')
  assert.equal(doc.epistemic_summary.falsified_count, '2')
  assert.equal(doc.epistemic_summary.unreviewed_spec_count, '0')
  const reparsed = parseMathEvidenceV2Bytes(encodeMathEvidenceV2(doc))
  assert.equal(addressMathEvidenceV2(reparsed), addressMathEvidenceV2(doc))
})

test('accepts node-test, cargo-test, and qemu-harness executable-witness receipts under Ajv2020', async () => {
  const schema = JSON.parse(
    await readFile(new URL('../schema/math-evidence-v2.schema.json', import.meta.url), 'utf8'),
  )
  const validate = new Ajv2020({ strict: true }).compile(schema)

  const doc = createMathEvidenceV2({
    capsule: capsule(),
    axes: axes(),
    verification_receipts: [
      {
        id: 'urn:whitehack:receipt:node-test:AR-1',
        axis: 'reproduction',
        polarity: 'refute',
        epistemic_tier: 'executable-witness',
        verdict: 'falsified-with-witness',
        checker: { engine: 'node-test', version: '24.13.1', independent_checkers: [] },
        claim_symbol: 'AgentRhythm.LineageBudgetBound',
        target_digest: DIGEST_A,
        spec_digest: DIGEST_B,
        witness_digest: DIGEST_C,
        axioms: [],
        sorry_free: null,
        bound: null,
        spec_review: 'unreviewed',
      },
      {
        id: 'urn:whitehack:receipt:cargo-test:OPAL-O4',
        axis: 'observation',
        polarity: 'support',
        epistemic_tier: 'executable-witness',
        verdict: 'inconclusive',
        checker: { engine: 'cargo-test', version: 'rustc-1.99.0', independent_checkers: [] },
        claim_symbol: 'Opal.ContextSwitch.SpEl0Isolation',
        target_digest: DIGEST_A,
        spec_digest: DIGEST_B,
        witness_digest: null,
        axioms: [],
        sorry_free: null,
        bound: null,
        spec_review: 'unreviewed',
      },
      {
        id: 'urn:whitehack:receipt:qemu-harness:OPAL-O1',
        axis: 'reproduction',
        polarity: 'refute',
        epistemic_tier: 'executable-witness',
        verdict: 'falsified-with-witness',
        checker: { engine: 'qemu-harness', version: 'qemu-11.1.2', independent_checkers: [] },
        claim_symbol: 'Opal.ExceptionDispatch.OopsFlagCleared',
        target_digest: DIGEST_A,
        spec_digest: DIGEST_B,
        witness_digest: DIGEST_C,
        axioms: [],
        sorry_free: null,
        bound: null,
        spec_review: 'unreviewed',
      },
    ],
  })

  assert.equal(validate(doc), true, JSON.stringify(validate.errors))
  assert.equal(doc.epistemic_summary.executable_witness_count, '3')
  assert.equal(doc.epistemic_summary.falsified_count, '2')
  const reparsed = parseMathEvidenceV2Bytes(encodeMathEvidenceV2(doc))
  assert.equal(addressMathEvidenceV2(reparsed), addressMathEvidenceV2(doc))
})
