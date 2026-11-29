// lean-custom-axiom — substrate honesty (formal verification / Lean 4)
// Standard Lean 4 proofs rest on at most {propext, Classical.choice, Quot.sound}.
// Declaring custom axioms, unsafe definitions, or compiler-substituted
// implementations widens the trusted computing base and can smuggle unsoundness
// past the kernel.

import { executableLines } from '../source-text.js'

const CUSTOM_AXIOM = /^\s*(?:(?:private|protected|noncomputable|scoped|local)\s+)*axiom\s+[A-Za-z_]/
const UNSAFE_DECL = /^\s*(?:(?:private|protected|partial|noncomputable|scoped|local)\s+)*unsafe\s+(?:def|theorem|opaque|inductive|structure|instance|axiom|abbrev)\b/
const KERNEL_BYPASS_ATTR = /@\[[^\]]*\b(?:implemented_by|extern|csimp)\b/

export const leanCustomAxiom = {
  id: 'lean-custom-axiom',
  title: 'Lean proof introduces a custom axiom or unsafe bypass',
  confidence: 'medium-high',
  doctrine: 'substrate-honesty',
  principle: 1, // Clear Standard #1 — truth of state
  langs: ['lean'],
  detect(content, lines, { lang } = {}) {
    const hits = []
    const structural = executableLines(lines, { maskStrings: true, language: lang ?? 'lean' })
    for (let i = 0; i < lines.length; i++) {
      const line = structural[i]
      if (!line.trim()) continue
      if (CUSTOM_AXIOM.test(line)) {
        hits.push({
          line: i + 1,
          message: 'custom axiom extends the trusted kernel beyond standard Lean foundations — prove it or document it as an explicit external assumption',
          snippet: lines[i].trim(),
        })
        continue
      }
      if (UNSAFE_DECL.test(line)) {
        hits.push({
          line: i + 1,
          message: 'unsafe Lean declaration bypasses kernel termination or soundness checks',
          snippet: lines[i].trim(),
        })
        continue
      }
      if (KERNEL_BYPASS_ATTR.test(line)) {
        hits.push({
          line: i + 1,
          message: 'compiler-replacement attribute (implemented_by / extern / csimp) diverges executed code from the kernel-checked definition',
          snippet: lines[i].trim(),
        })
      }
    }
    return hits
  },
}
