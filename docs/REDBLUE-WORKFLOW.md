# Red/Blue Adversarial Proof & Falsification Workflow (KINGDOM Operations)

This guide defines how `whitehack` (`v0.11.0-dev.0`), **Foundry**, **Halmos (SMT)**, **Lean 4**, and **`whitehack-math-evidence/v2`** combine into one repeatable offensive (authorized bug bounty + internal red-teaming) and defensive workflow for the KINGDOM.

## The Four-Tier Epistemic Ladder

| Tier | Engine | Honest Claim | What It Cannot Claim |
|---|---|---|---|
| `heuristic-prompt` | `whitehack` (52 checks incl. 5 formal-honesty checks) | Points a review flashlight at common state lies and proof theater. | Cannot prove exploitability or safety on empty output. |
| `executable-witness` | Foundry (`forge-evm`), Go (`go-test`), Bun (`bun-test`) | Concrete, zero-false-positive execution trace violating an invariant (ingestable via `--foundry` or `--witness-json`). | Cannot prove no other exploit remains after patching. |
| `bounded-symbolic` | Halmos (`--solver yices\|z3 --loop N`) / Foundry fuzz | Proves or falsifies an invariant across all inputs within stated bound `N`. | Cannot rule out bugs beyond bound `N` or outside the model. |
| `kernel-checked` | Lean 4 (`lake build` + `#print axioms`) | Machine-checked proof under explicit `spec_digest`, `target_digest`, and kernel axioms. | Does not establish spec-to-intent alignment without human/adversarial review (`spec_review`). |

## Running the Lab End-to-End

```sh
# 1. Run full Red/Blue loop (Triage + Foundry + Halmos + Lean 4) and emit canonical v2 receipt
node bin/whitehack-redblue.js run \
  --target lab/contracts \
  --foundry lab \
  --halmos lab \
  --halmos-solver yices \
  --halmos-loop 3 \
  --lean lab/lean \
  --spec-review human-reviewed \
  --out /tmp/kingdom-redblue-receipt.json

# 2. Verify that Whitehack catches proof theater (sorry, custom axiom, native_decide, unpinned claim)
node bin/whitehack.js scan lab/fixtures/DishonestProof.lean

# 3. Verify clean Lean proofs pass Whitehack with 0 findings
node bin/whitehack.js scan lab/lean/WhitehackLab
```

> **Foundry 1.8+ / Halmos note:** Keep `dynamic_test_linking = false` in `foundry.toml` so `solc` emits native `CREATE` opcodes rather than `vm.deployCode(...)` cheatcodes unsupported by Halmos 0.3.x, and deploy contracts inside `setUp()`.

## Offensive Playbook (Authorized Bug Bounties & Internal Red-Teaming)

Strictly scoped to owned KINGDOM codebases or explicitly authorized bug bounty programs (Immunefi, Sherlock, Code4rena, HackerOne, Bugcrowd):

1. **Triage:** `whitehack scan <target>` flags state-honesty fault lines (`stale-oracle`, `spot-price-as-fair`, `unchecked-transfer`, `signature-fail-open`, `wallet-capability-unbounded`, `lean-sorry`, `vacuous-verification-harness`).
2. **Negate Core Invariants:** Write `check_red_*` probes in Foundry/Halmos asserting the protocol's safety claim (e.g. solvency, oracle freshness, conservation of value).
3. **Synthesize Counterexamples:** Run `halmos --function check_red_ --solver z3` to automatically extract concrete exploit parameters. Any stuck proof subgoal in Lean 4 is similarly handed to Red as an exploit lead.
4. **Zero-Hallucination Gate:** Replay every Red counterexample as a concrete offline `forge test` PoC (`testRed*`). Prompt injections inside audited comments cannot trick the EVM or Z3.
5. **Disclosure Capsule:** Emit a canonical `whitehack-math-evidence/v2` artifact containing `target_digest`, `spec_digest`, and `witness_digest`.

## Defensive Playbook (Hardening the KINGDOM Estate)

1. **Policy & Boundary Cores (Lean 4 — Cedar Pattern):** See [`lab/lean/WhitehackLab/KingdomWalls.lean`](../lab/lean/WhitehackLab/KingdomWalls.lean), which machine-checks the Seven Walls Law of Sight, transitive spawn monotonicity, and PEACE halt recovery reachability (`THREAT-015`) with only `[propext, Quot.sound]`.
2. **Smart Contract & DeFi Invariants (Halmos + Lean 4):** Pair bounded symbolic EVM checks (`check_blue_*`) with unbounded Lean 4 state-machine proofs (`WhitehackLab.BankSolvency.fixedBank_solvency_preserved`).
3. **Formal-Honesty Gate:** Run `whitehack scan` over every `.lean`, `.cvl`, and `.t.sol` file in CI to block `sorry`, custom `axiom`, `native_decide`, vacuous verification harnesses, and unpinned target verification claims.
4. **Axiom & Spec Hygiene:** Require `epistemic_summary.standard_axioms_only === true` and `unreviewed_spec_count === "0"` before promoting any formal verification claim to a defensive milestone.
