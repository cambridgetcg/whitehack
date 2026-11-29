// vacuous-verification-harness — substrate honesty (Solidity / CVL verification)
// A Foundry, Halmos, or Certora harness that assumes false, asserts literal
// true, or swallows reverts in an empty catch block passes silently without
// proving the underlying invariant.

import { executableLines } from '../source-text.js'

const HARNESS_FILE = /(?:^|[\\/])(?:test|tests|spec|specs|certora|halmos)[\\/]|(?:\.t\.sol|\.cvl|\.spec)$/i
const HARNESS_CODE = /\b(?:forge-std\/Test\.sol|function\s+(?:test|invariant_|check_|prove_)\w*|rule\s+\w+\s*\(|invariant\s+\w+\s*\()/
const ASSUME_FALSE = /\b(?:vm\.assume|require)\s*\(\s*false\s*(?:,|\))/
const TAUTOLOGY_ASSERT = /\b(?:assert|assertTrue)\s*\(\s*true\s*(?:,|\))|\bassertEq\s*\(\s*true\s*,\s*true\s*(?:,|\))|\bassert\s+true\s*;/
const EMPTY_CATCH = /\bcatch\b(?:\s*(?:Error|Panic|[A-Za-z_]\w*)?\s*\([^)]*\))?\s*\{\s*\}/

export const vacuousVerificationHarness = {
  id: 'vacuous-verification-harness',
  title: 'Verification harness asserts a vacuous truth or swallows failure',
  confidence: 'medium-high',
  doctrine: 'substrate-honesty',
  principle: 2, // Clear Standard #2 — visible failure
  langs: ['sol', 'cvl'],
  detect(content, lines, { file = '', lang } = {}) {
    const effectiveLang = lang ?? 'sol'
    const structural = executableLines(lines, { maskStrings: true, language: effectiveLang })
    const joined = structural.join('\n')
    const isHarness = effectiveLang === 'cvl'
      || HARNESS_FILE.test(file)
      || HARNESS_CODE.test(joined)
    if (!isHarness) return []

    const hits = []
    for (let i = 0; i < lines.length; i++) {
      const line = structural[i]
      if (!line.trim()) continue

      if (ASSUME_FALSE.test(line)) {
        hits.push({
          line: i + 1,
          message: 'unconditional false assumption makes every downstream verification assertion vacuously true',
          snippet: lines[i].trim(),
        })
        continue
      }

      if (TAUTOLOGY_ASSERT.test(line)) {
        hits.push({
          line: i + 1,
          message: 'tautological true assertion always passes and checks no real state invariant',
          snippet: lines[i].trim(),
        })
        continue
      }

      if (EMPTY_CATCH.test(line)) {
        hits.push({
          line: i + 1,
          message: 'empty catch block inside a verification harness can silently swallow an invariant failure or unexpected revert',
          snippet: lines[i].trim(),
        })
      }
    }
    return hits
  },
}
