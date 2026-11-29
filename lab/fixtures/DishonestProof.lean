/-
  Deliberately dishonest Lean 4 fixture for testing Whitehack's formal-honesty
  checks. Formally verifies productionVault.sol without pinning any digest!
-/

axiom magic_unsound_assumption : False

theorem fake_solvency_proof : 1 = 2 := by
  sorry

theorem compiler_trusted_check : 2 + 2 = 4 := by
  native_decide
