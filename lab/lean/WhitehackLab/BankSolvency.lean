/-
  WhitehackLab.BankSolvency
  Formally verifies the Checks-Effects-Interactions (CEI) solvency invariant of
  FixedBank.sol (target_digest: sha256:39caa70aac5f7842d1b7eed785b6e827954fa924df85b9e054cabd5e729d2afe)
  and constructs a counterexample falsifying the non-CEI transition of
  VulnerableBank.sol (target_digest: sha256:90a01ebcce33806ad0b1942462ebf26101e24c1e6a31722ab4e0bdf80d12eb9f).
-/

namespace WhitehackLab.BankSolvency

/-- Two-account vault state modeling victim + attacker deposits against contract ETH balance. -/
structure BankState where
  vaultBalance : Nat
  victimBal : Nat
  attackerBal : Nat
  deriving Repr, DecidableEq

/-- Solvency invariant: contract ETH balance always covers all recorded liabilities. -/
def Solvency (s : BankState) : Prop :=
  s.victimBal + s.attackerBal ≤ s.vaultBalance

/-- Deposit by attacker increases both vaultBalance and attackerBal identically. -/
def depositAttacker (s : BankState) (amt : Nat) : BankState :=
  { s with
    vaultBalance := s.vaultBalance + amt
    attackerBal := s.attackerBal + amt }

/-- Deposit by victim increases both vaultBalance and victimBal identically. -/
def depositVictim (s : BankState) (amt : Nat) : BankState :=
  { s with
    vaultBalance := s.vaultBalance + amt
    victimBal := s.victimBal + amt }

/--
  FixedBank (CEI) withdrawal: zeroes attackerBal BEFORE transferring funds.
  Even if an adversarial callback re-enters `k` additional times during transfer,
  every re-entry sees `attackerBal = 0` and transfers 0.
-/
def withdrawCEI (s : BankState) (reentries : Nat) : BankState :=
  let amt := s.attackerBal
  let afterEffect : BankState := { s with attackerBal := 0 }
  let afterFirstSend : BankState := { afterEffect with vaultBalance := afterEffect.vaultBalance - amt }
  -- Subsequent re-entries read `afterFirstSend.attackerBal = 0`, transferring 0 each time.
  let rec loop (n : Nat) (st : BankState) : BankState :=
    match n with
    | 0 => st
    | k + 1 =>
      let reAmt := st.attackerBal
      loop k { st with attackerBal := 0, vaultBalance := st.vaultBalance - reAmt }
  loop reentries afterFirstSend

/--
  VulnerableBank (non-CEI) withdrawal with one re-entrant callback:
  reads `amt = attackerBal`, sends `amt` twice before zeroing `attackerBal`.
-/
def withdrawVulnerableReentrant (s : BankState) : BankState :=
  let amt := s.attackerBal
  { s with
    vaultBalance := s.vaultBalance - amt - amt
    attackerBal := 0 }

theorem depositVictim_preserves_solvency (s : BankState) (amt : Nat) (h : Solvency s) :
    Solvency (depositVictim s amt) := by
  unfold Solvency depositVictim at *
  simp only
  omega

theorem depositAttacker_preserves_solvency (s : BankState) (amt : Nat) (h : Solvency s) :
    Solvency (depositAttacker s amt) := by
  unfold Solvency depositAttacker at *
  simp only
  omega

private theorem withdrawCEI_loop_zero (n : Nat) (st : BankState) (hz : st.attackerBal = 0) :
    (withdrawCEI.loop n st) = st := by
  induction n with
  | zero => rfl
  | succ k ih =>
    cases st with
    | mk v vb ab =>
      simp only at hz
      subst hz
      simp [withdrawCEI.loop] at ih ⊢
      exact ih

/-- BLUE THEOREM: CEI withdrawal preserves solvency for ANY number of adversarial re-entries. -/
theorem fixedBank_solvency_preserved (s : BankState) (reentries : Nat) (h : Solvency s) :
    Solvency (withdrawCEI s reentries) := by
  unfold withdrawCEI
  have hzero : ({ s with attackerBal := 0, vaultBalance := s.vaultBalance - s.attackerBal } : BankState).attackerBal = 0 := rfl
  rw [withdrawCEI_loop_zero reentries _ hzero]
  unfold Solvency at *
  simp only
  omega

/-- RED COUNTEREXAMPLE THEOREM: Non-CEI withdrawal violates solvency on a concrete reachable state. -/
theorem vulnerableBank_solvency_falsified :
    ∃ s : BankState, Solvency s ∧ ¬ Solvency (withdrawVulnerableReentrant s) := by
  refine ⟨{ vaultBalance := 6, victimBal := 5, attackerBal := 1 }, ?_, ?_⟩
  · unfold Solvency; simp only; omega
  · unfold Solvency withdrawVulnerableReentrant; simp

end WhitehackLab.BankSolvency
