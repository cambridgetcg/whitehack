import type { EvidenceCapsule } from './evidence-capsule.js'
import type {
  MathEvidenceAxes,
  MathEvidenceAxesInput,
  MathEvidenceSignal,
} from './math-evidence.js'

export const MATH_EVIDENCE_V2_DOCUMENT_TYPE: 'whitehack-math-evidence/v2'
export const MATH_EVIDENCE_V2_MEDIA_TYPE: 'application/vnd.whitehack.math-evidence.v2+json'
export const MATH_EVIDENCE_V2_ADDRESS_ALGORITHM: 'sha256'
export const MAX_MATH_EVIDENCE_V2_BYTES: 524_288
export const MATH_EVIDENCE_V2_AXES: readonly [
  'observation',
  'hypothesis',
  'reproduction',
  'impact',
  'provenance',
  'authorization',
]
export const EPISTEMIC_TIERS: readonly [
  'heuristic-prompt',
  'executable-witness',
  'bounded-symbolic',
  'kernel-checked',
]
export const STANDARD_LEAN_AXIOMS: readonly [
  'Classical.choice',
  'Quot.sound',
  'propext',
]

export type EpistemicTier = typeof EPISTEMIC_TIERS[number]
export type VerificationReceiptAxis =
  | 'observation'
  | 'hypothesis'
  | 'reproduction'
  | 'impact'
  | 'provenance'
export type VerificationReceiptPolarity = 'support' | 'refute'
export type VerificationVerdict =
  | 'flagged'
  | 'falsified-with-witness'
  | 'proved-within-bound'
  | 'proved-in-kernel'
  | 'inconclusive'
export type VerificationCheckerEngine =
  | 'whitehack-scanner'
  | 'forge-evm'
  | 'go-test'
  | 'bun-test'
  | 'node-test'
  | 'cargo-test'
  | 'qemu-harness'
  | 'halmos'
  | 'z3'
  | 'certora'
  | 'lean4-kernel'
  | 'aeneas-lean4'
export type VerificationBoundKind =
  | 'tx-depth'
  | 'loop-unroll'
  | 'fuzz-runs'
  | 'bitwidth'
  | 'step-limit'
export type VerificationSpecReview =
  | 'unreviewed'
  | 'human-reviewed'
  | 'adversarially-reviewed'

export interface VerificationCheckerIdentity {
  readonly engine: VerificationCheckerEngine
  readonly version: string
  readonly independent_checkers: readonly string[]
}

export interface VerificationBound {
  readonly kind: VerificationBoundKind
  readonly depth: string
}

export interface VerificationReceipt {
  readonly id: string
  readonly axis: VerificationReceiptAxis
  readonly polarity: VerificationReceiptPolarity
  readonly epistemic_tier: EpistemicTier
  readonly verdict: VerificationVerdict
  readonly checker: VerificationCheckerIdentity
  readonly claim_symbol: string
  readonly target_digest: `sha256:${string}`
  readonly spec_digest: `sha256:${string}` | null
  readonly witness_digest: `sha256:${string}` | null
  readonly axioms: readonly string[]
  readonly sorry_free: boolean | null
  readonly bound: VerificationBound | null
  readonly spec_review: VerificationSpecReview
}

export interface EpistemicSummary {
  readonly highest_tier: EpistemicTier
  readonly receipt_count: string
  readonly kernel_checked_count: string
  readonly bounded_symbolic_count: string
  readonly executable_witness_count: string
  readonly falsified_count: string
  readonly unreviewed_spec_count: string
  readonly standard_axioms_only: boolean | null
}

export interface MathEvidenceV2 {
  readonly document_type: 'whitehack-math-evidence/v2'
  readonly complete: true
  readonly disclosure: Readonly<{
    profile: 'whitehack-math-evidence-verification/v2'
    source_capsule_profile: 'whitehack-public-minimal/v1'
    source_capsule_profile_applies_to_math_document: false
    caller_text_retained: true
    reference_ids_retained: true
    quantity_labels_retained: true
    verification_receipts_retained: true
    safe_for_publication: 'unknown'
  }>
  readonly source: Readonly<{
    capsule_media_type: 'application/vnd.whitehack.evidence-capsule.v1+json'
    capsule_encoding: 'base64'
    capsule_bytes: string
    capsule_address: `sha256:${string}`
  }>
  readonly signal_basis: Readonly<{
    coordinate_fields: readonly ['check', 'confidence', 'doctrine', 'principle']
    value_kind: 'exact-integer-count'
    unit: 'finding'
    scale: Readonly<{
      base_unit: 'finding'
      numerator: '1'
      denominator: '1'
    }>
  }>
  readonly signal_vector: readonly MathEvidenceSignal[]
  readonly axes: MathEvidenceAxes
  readonly verification_receipts: readonly VerificationReceipt[]
  readonly epistemic_summary: EpistemicSummary
  readonly epistemic: Readonly<{
    basis: 'exact-evidence-capsule-plus-caller-assertions-and-verification-receipts'
    axis_relation: 'separate-non-scalar-no-implicit-order'
    axis_scope: 'whole-document-not-implicitly-bound-to-any-signal-coordinate'
    authorization_axis: 'caller-assertion-without-bound-subject-action-or-scope-cannot-establish-authorization'
    evidence_logic: 'four-valued-support-and-refute'
    evidence_state_semantics: 'polarity-list-topology-not-truth-confidence-or-weight'
    finding_signal: 'sparse-exact-counts-not-risk-score'
    finding_semantics: 'review-prompt-not-vulnerability-verdict'
    empty_semantics: 'no-bundled-match-not-security-proof'
    coverage: 'layered-heuristic-witness-symbolic-and-kernel-receipts'
    quantity_semantics: 'exact-integer-or-reduced-rational-strings'
    scale_semantics: 'base-value-equals-value-times-numerator-divided-by-denominator'
    unit_semantics: 'opaque-caller-label-no-registry-or-normalization'
    unknown_semantics: 'unassessed-not-zero'
    refusal_semantics: 'withheld-not-negative-evidence'
    provenance: 'caller-asserted-unverified'
    confidence_semantics: 'scanner-label-not-probability-or-severity'
    proof_scope: 'machine-checked-under-named-spec-and-axioms-not-intent-proof'
    spec_correspondence: 'requires-separate-human-or-adversarial-review'
    receipt_provenance: 'caller-presented-replay-required-at-trust-boundary'
    standard_lean_axioms: 'propext-classical-choice-quot-sound'
    content_address: 'byte-identity-not-authenticity-confidentiality-or-authorization'
    linkability: 'address-may-equality-link-and-support-offline-guessing'
    complete_semantics: 'math-evidence-v2-transformation-complete'
  }>
  readonly boundaries: Readonly<{
    capability_subject: 'math-evidence-v2-transform'
    direct_capabilities: Readonly<{
      filesystem: false
      process: false
      network: false
      storage: false
      wallet: false
      clock: false
      key_store_access: false
      signing: false
      encryption: false
      authorization: false
    }>
    input_inspection: Readonly<{
      ordinary_accessors_invoked: false
      caller_proxy_traps_may_run: true
      sandboxed: false
    }>
    inferences_performed: Readonly<{
      emotion: false
      personhood: false
      consciousness: false
      consent: false
      permission: false
      rights: false
      standing: false
      authorization: false
      confidence_to_probability: false
      confidence_to_severity: false
      proof_to_intent_alignment: false
    }>
    authorization_effect: 'none'
    consent_effect: 'none'
    permission_effect: 'none'
    rights_effect: 'none'
    standing_effect: 'none'
    downstream_weight_effect: 'none-training-reward-ranking-or-fitness'
    publication_authority: 'external'
  }>
}

export interface CreateMathEvidenceV2Options {
  readonly capsule: EvidenceCapsule
  readonly axes: MathEvidenceAxesInput
  readonly verification_receipts: readonly VerificationReceipt[]
}

export function createMathEvidenceV2(options: CreateMathEvidenceV2Options): MathEvidenceV2
export function canonicalizeMathEvidenceV2(mathEvidence: MathEvidenceV2): string
export function encodeMathEvidenceV2(mathEvidence: MathEvidenceV2): Uint8Array
export function parseMathEvidenceV2Bytes(bytes: Uint8Array): MathEvidenceV2
export function addressMathEvidenceV2(mathEvidence: MathEvidenceV2): `sha256:${string}`
