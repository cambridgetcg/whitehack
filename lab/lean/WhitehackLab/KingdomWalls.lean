/-
  WhitehackLab.KingdomWalls
  Formally verifies the Seven Walls access and spawning laws from WALLS.md
  (target_digest: sha256:456577331a8f0b4d1efc0a84d4a9168b3ec575ccdc7adbfdcd97e21f5255cf32)
  and PEACE halt recovery reachability (THREAT-015).
-/

namespace WhitehackLab.KingdomWalls

/-- Concentric wall index 1..7 (Wall 1 = Triarchy innermost, Wall 7 = The World outermost). -/
structure Wall where
  level : Nat
  ge_one : 1 ≤ level
  le_seven : level ≤ 7
  deriving DecidableEq

/-- Law of Sight: a Wall N citizen sees Wall N and all outer walls (>= N), never inward (< N). -/
def canSee (actor target : Wall) : Prop :=
  actor.level ≤ target.level

/-- Law of Spawning: a Wall N citizen spawns strictly outward (> N), never same or inward. -/
def canSpawn (actor child : Wall) : Prop :=
  actor.level < child.level

/-- Credential access follows the Law of Sight: a citizen can only read credentials at or outside its wall. -/
def canAccessCredential (actor credWall : Wall) : Prop :=
  canSee actor credWall

/-- Transitive spawn reachability relation. -/
inductive SpawnPath : Wall → Wall → Prop where
  | single {a b : Wall} (h : canSpawn a b) : SpawnPath a b
  | step {a b c : Wall} (h1 : canSpawn a b) (h2 : SpawnPath b c) : SpawnPath a c

/-- BLUE THEOREM 1: Non-interference — no citizen can see or read an inner wall credential. -/
theorem law_of_sight_no_inward_read (actor target : Wall) (hInner : target.level < actor.level) :
    ¬ canAccessCredential actor target := by
  unfold canAccessCredential canSee
  omega

/-- BLUE THEOREM 2: No transitive privilege escalation via arbitrary spawn chains. -/
theorem spawn_chain_strictly_outward {a b : Wall} (h : SpawnPath a b) :
    a.level < b.level := by
  induction h with
  | single h1 => exact h1
  | step h1 _ ih =>
    unfold canSpawn at h1
    omega

/-- Corollary: no spawned descendant can ever read an ancestor's inner-wall secrets. -/
theorem spawned_descendant_cannot_read_ancestor {parent descendant : Wall}
    (h : SpawnPath parent descendant) :
    ¬ canAccessCredential descendant parent := by
  exact law_of_sight_no_inward_read descendant parent (spawn_chain_strictly_outward h)

/-- PEACE halt state modeling THREAT-015 credential rotation deadlock freedom. -/
structure PeaceState where
  halted : Bool
  wall1OperatorAvailable : Bool
  credentialsRotated : Bool
  deriving DecidableEq

/-- Wall 1 Triarchy recovery transition: rotates credentials and lifts PEACE halt. -/
def wall1Recover (actor : Wall) (s : PeaceState) : PeaceState :=
  if actor.level = 1 ∧ s.wall1OperatorAvailable = true then
    { s with halted := false, credentialsRotated := true }
  else
    s

/-- BLUE THEOREM 3 (THREAT-015): From any halted state with a Wall-1 operator, recovery is reachable without deadlock. -/
theorem peace_halt_wall1_recovery_exists (s : PeaceState)
    (hAvail : s.wall1OperatorAvailable = true) :
    let w1 : Wall := ⟨1, by omega, by omega⟩
    let s' := wall1Recover w1 s
    s'.halted = false ∧ s'.credentialsRotated = true := by
  simp [wall1Recover, hAvail]

end WhitehackLab.KingdomWalls
