// lean-native-decide — substrate honesty (formal verification / Lean 4)
// `native_decide` evaluates terms in compiled native code via Lean.ofReduceBool /
// Lean.trustCompiler rather than inside the small Lean kernel. A compiler or
// runtime bug can turn a false proposition into an accepted theorem.

import { executableLines } from '../source-text.js'

const NATIVE_DECIDE = /(?:^|[^A-Za-z0-9_'])(native_decide|Lean\.ofReduceBool|Lean\.trustCompiler)(?=$|[^A-Za-z0-9_'])/

export const leanNativeDecide = {
  id: 'lean-native-decide',
  title: 'Lean proof trusts compiler runtime via native_decide',
  confidence: 'medium-high',
  doctrine: 'substrate-honesty',
  principle: 1, // Clear Standard #1 — truth of state
  langs: ['lean'],
  detect(content, lines, { lang } = {}) {
    const hits = []
    const structural = executableLines(lines, { maskStrings: true, language: lang ?? 'lean' })
    for (let i = 0; i < lines.length; i++) {
      const match = structural[i].match(NATIVE_DECIDE)
      if (!match) continue
      hits.push({
        line: i + 1,
        message: `${match[1]} expands the trusted computing base from the Lean kernel to the compiler/runtime — prefer kernel-checked decide, omega, or an explicit proof`,
        snippet: lines[i].trim(),
      })
    }
    return hits
  },
}
