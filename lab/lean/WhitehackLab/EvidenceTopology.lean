/-
  WhitehackLab.EvidenceTopology
  Formally verifies the four-valued support/refute evidence topology and
  unknown/refused projection invariant of Whitehack math-evidence
  (target_digest: sha256:fb3be804dd6654f305d86a52f4e9d8ccb017aef6807b3959b20a8f8e26059070).
-/

namespace WhitehackLab.EvidenceTopology

inductive Disposition where
  | assessed
  | unknown
  | refused
  deriving DecidableEq, Repr

inductive EvidenceState where
  | neither
  | supportOnly
  | refuteOnly
  | both
  deriving DecidableEq, Repr

def deriveState (supportCount refuteCount : Nat) : EvidenceState :=
  if supportCount > 0 ∧ refuteCount > 0 then .both
  else if supportCount > 0 then .supportOnly
  else if refuteCount > 0 then .refuteOnly
  else .neither

structure AxisRecord where
  disposition : Disposition
  supportCount : Nat
  refuteCount : Nat
  wf : disposition ≠ .assessed → supportCount = 0 ∧ refuteCount = 0

/-- Unassessed or refused axes always derive exact `neither` topology (never silent negative evidence). -/
theorem non_assessed_always_neither (a : AxisRecord) (h : a.disposition ≠ .assessed) :
    deriveState a.supportCount a.refuteCount = .neither := by
  have ⟨hs, hr⟩ := a.wf h
  simp [deriveState, hs, hr]

/-- Positive evidence on both sides always preserves conflict visibility (`both`, never collapses to scalar). -/
theorem conflict_always_visible (s r : Nat) (hs : s > 0) (hr : r > 0) :
    deriveState s r = .both := by
  simp [deriveState, hs, hr]

end WhitehackLab.EvidenceTopology
