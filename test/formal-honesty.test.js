import assert from 'node:assert/strict'
import test from 'node:test'

import { scanText } from '../src/core.js'

test('lean-sorry catches unproved proof holes while ignoring comments, strings, and identifiers', () => {
  const dishonest = [
    'theorem bank_holds : True := by',
    '  sorry',
    'theorem other : 1 = 1 := by admit',
    'def sneaky := sorryAx Prop false',
  ].join('\n')
  const hits = scanText(dishonest, { file: 'Bank.lean' }).filter((f) => f.check === 'lean-sorry')
  assert.deepEqual(hits.map((h) => h.line), [2, 3, 4])
  assert.equal(hits[0].confidence, 'high')
  assert.equal(hits[0].principle, 2)

  const honest = [
    '-- Never use sorry or admit in production proofs',
    '/- Nested /- sorry -/ block comment -/',
    'def msg : String := "sorry is rejected"',
    'def sorry_free : Bool := true',
    'theorem real_proof (x : Nat) : x + 0 = x := by omega',
  ].join('\n')
  assert.deepEqual(
    scanText(honest, { file: 'Honest.lean' }).filter((f) => f.check === 'lean-sorry'),
    [],
  )
})

test('lean-custom-axiom flags custom axioms, unsafe declarations, and kernel bypass attributes', () => {
  const dishonest = [
    'axiom magic_solvency : False',
    'unsafe def cheat : Nat := 0',
    '@[implemented_by fastFake] def verifiedFn : Nat := 1',
  ].join('\n')
  const hits = scanText(dishonest, { file: 'Bypass.lean' }).filter((f) => f.check === 'lean-custom-axiom')
  assert.deepEqual(hits.map((h) => h.line), [1, 2, 3])
  assert.equal(hits[0].principle, 1)

  const honest = [
    '-- axiom discussion in comment only',
    'def axiomName : String := "propext"',
    'theorem add_comm_nat (a b : Nat) : a + b = b + a := by omega',
  ].join('\n')
  assert.deepEqual(
    scanText(honest, { file: 'Clean.lean' }).filter((f) => f.check === 'lean-custom-axiom'),
    [],
  )
})

test('lean-native-decide flags compiler-trusted tactics while allowing kernel decide and omega', () => {
  const dishonest = [
    'theorem fast : 2 + 2 = 4 := by native_decide',
    '-- comment mentioning native_decide is ignored',
    'def tag := Lean.ofReduceBool',
  ].join('\n')
  const hits = scanText(dishonest, { file: 'Native.lean' }).filter((f) => f.check === 'lean-native-decide')
  assert.deepEqual(hits.map((h) => h.line), [1, 3])

  const honest = 'theorem kernel_checked : 2 + 2 = 4 := by decide\n'
  assert.deepEqual(
    scanText(honest, { file: 'Kernel.lean' }).filter((f) => f.check === 'lean-native-decide'),
    [],
  )
})

test('vacuous-verification-harness flags false assumptions, tautologies, and empty catches in harnesses', () => {
  const dishonestSol = [
    'import "forge-std/Test.sol";',
    'contract BadTest is Test {',
    '  function check_solvency(uint256 x) public {',
    '    vm.assume(false);',
    '    assertTrue(true);',
    '    try target.withdraw() {} catch {}',
    '  }',
    '}',
  ].join('\n')
  const hits = scanText(dishonestSol, { file: 'test/BadTest.t.sol' })
    .filter((f) => f.check === 'vacuous-verification-harness')
  assert.deepEqual(hits.map((h) => h.line), [4, 5, 6])

  const honestSol = [
    'import "forge-std/Test.sol";',
    'contract GoodTest is Test {',
    '  function check_solvency(uint256 x) public {',
    '    vm.assume(x > 0 && x <= 10 ether);',
    '    assertGe(address(bank).balance, bank.totalDeposits());',
    '  }',
    '}',
  ].join('\n')
  assert.deepEqual(
    scanText(honestSol, { file: 'test/GoodTest.t.sol' })
      .filter((f) => f.check === 'vacuous-verification-harness'),
    [],
  )

  const dishonestCvl = [
    'rule solvency_never_fails {',
    '  require(false);',
    '  assert true;',
    '}',
  ].join('\n')
  const cvlHits = scanText(dishonestCvl, { file: 'specs/vault.cvl' })
    .filter((f) => f.check === 'vacuous-verification-harness')
  assert.deepEqual(cvlHits.map((h) => h.line), [2, 3])
})

test('unpinned-formal-claim flags unpinned target verification claims and stays quiet when pinned', () => {
  const unpinned = [
    '/- Formally verifies solvency of FixedBank.sol without any hash pin. -/',
    'theorem solvency : True := trivial',
  ].join('\n')
  const hits = scanText(unpinned, { file: 'FixedBankProof.lean' })
    .filter((f) => f.check === 'unpinned-formal-claim')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].confidence, 'heuristic')
  assert.equal(hits[0].principle, 4)

  const pinned = [
    `/- Formally verifies solvency of FixedBank.sol (target_digest: sha256:${'a'.repeat(64)}). -/`,
    'theorem solvency : True := trivial',
  ].join('\n')
  assert.deepEqual(
    scanText(pinned, { file: 'FixedBankProof.lean' })
      .filter((f) => f.check === 'unpinned-formal-claim'),
    [],
  )
})
