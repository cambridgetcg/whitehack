// unpinned-formal-claim — substrate honesty (formal specifications)
// A formal proof or specification that claims to verify a real contract,
// protocol, or binary without pinning its target SHA-256 digest or full git
// commit hash allows the implementation to drift silently away from the proof.

const VERIFICATION_CLAIM = /\b(?:formally\s+verif(?:ies|ied)|verifies\s+(?:the\s+)?(?:contract|protocol|kernel|binary|implementation|invariant)|security\s+proof\s+for|proves\s+(?:the\s+)?(?:solvency|safety|security|non-interference|conservation)\s+(?:of|for))\b/i
const TARGET_PIN = /\bsha256:[0-9a-f]{64}\b|\b(?:target_digest|target_commit|pinned_commit|commit)\s*[:=]\s*[0-9a-f]{40}\b/i

export const unpinnedFormalClaim = {
  id: 'unpinned-formal-claim',
  title: 'Formal specification claims target verification without pinning target digest',
  confidence: 'heuristic',
  doctrine: 'substrate-honesty',
  principle: 4, // Clear Standard #4 — stated freshness
  langs: ['lean', 'cvl'],
  detect(content, lines) {
    if (TARGET_PIN.test(content)) return []
    for (let i = 0; i < lines.length; i++) {
      if (VERIFICATION_CLAIM.test(lines[i])) {
        return [{
          line: i + 1,
          message: 'formal spec claims verification of an external target without pinning a sha256 digest or 40-char commit hash — target drift would go undetected',
          snippet: lines[i].trim(),
        }]
      }
    }
    return []
  },
}
