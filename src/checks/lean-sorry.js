// lean-sorry — substrate honesty (formal verification / Lean 4)
// A Lean 4 proof containing `sorry`, `admit`, or `sorryAx` still compiles with
// warnings, silently turning an unproved claim into a passing build. Visible
// failure requires proof holes to fail loudly instead of passing as verified.

import { executableLines } from '../source-text.js'

const SORRY_TOKEN = /(?:^|[^A-Za-z0-9_'])(sorry|admit|sorryAx)(?=$|[^A-Za-z0-9_'])/

export const leanSorry = {
  id: 'lean-sorry',
  title: 'Lean proof leaves an unproved sorry or admit hole',
  confidence: 'high',
  doctrine: 'substrate-honesty',
  principle: 2, // Clear Standard #2 — visible failure
  langs: ['lean'],
  detect(content, lines, { lang } = {}) {
    const hits = []
    const structural = executableLines(lines, { maskStrings: true, language: lang ?? 'lean' })
    for (let i = 0; i < lines.length; i++) {
      const match = structural[i].match(SORRY_TOKEN)
      if (!match) continue
      hits.push({
        line: i + 1,
        message: `${match[1]} leaves an unproved obligation in Lean — the file may compile while the theorem remains unproved`,
        snippet: lines[i].trim(),
      })
    }
    return hits
  },
}
