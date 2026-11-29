import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import Ajv2020 from 'ajv/dist/2020.js'

import {
  MATH_EVIDENCE_V2_DOCUMENT_TYPE,
  addressMathEvidenceV2,
  parseMathEvidenceV2Bytes,
} from '../src/math-evidence-v2.js'
import { parseLeanAxiomsOutput, runRedBlue } from '../bin/whitehack-redblue.js'

const LAB_CONTRACTS = fileURLToPath(new URL('../lab/contracts', import.meta.url))
const LAB_LEAN = fileURLToPath(new URL('../lab/lean', import.meta.url))

test('parseLeanAxiomsOutput parses standard, zero-axiom, and sorryAx lines accurately', () => {
  const sample = [
    "'WhitehackLab.BankSolvency.fixedBank_solvency_preserved' depends on axioms: [Quot.sound, propext]",
    "'WhitehackLab.Pure.id_eq' does not depend on any axioms",
    "'WhitehackLab.Broken.cheat' depends on axioms: [sorryAx]",
  ].join('\n')
  assert.deepEqual(parseLeanAxiomsOutput(sample), [
    { symbol: 'WhitehackLab.BankSolvency.fixedBank_solvency_preserved', axioms: ['Quot.sound', 'propext'] },
    { symbol: 'WhitehackLab.Pure.id_eq', axioms: [] },
    { symbol: 'WhitehackLab.Broken.cheat', axioms: ['sorryAx'] },
  ])
})

test('redblue runner builds real Lean 4 proofs and emits schema-valid math-evidence/v2', async () => {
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
