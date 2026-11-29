#!/usr/bin/env node
/**
 * whitehack-redblue.js — Red/Blue Adversarial Proof & Falsification Runner
 *
 * Orchestrates:
 *   1. Whitehack static triage + formal-honesty scan -> whitehack-evidence-capsule/v1
 *   2. Red Worker (Falsifier): Foundry concrete PoCs + Halmos symbolic counterexample synthesis
 *   3. Blue Worker (Prover): Halmos bounded symbolic proofs + Lean 4 kernel build & axiom audit
 *   4. Gatekeeper: exact-byte whitehack-math-evidence/v2 assembly, self-parse verification, and SHA-256 addressing
 *
 * Scope boundary: run strictly against owned KINGDOM codebases or explicitly
 * authorized bug-bounty targets. This tool never uploads artifacts, accesses
 * credentials/wallets, or grants authorization.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { CHECKS, scanDetailed } from '../src/scan.js'
import { createEvidenceCapsule } from '../src/evidence-capsule.js'
import {
  STANDARD_LEAN_AXIOMS,
  addressMathEvidenceV2,
  canonicalizeMathEvidenceV2,
  createMathEvidenceV2,
  encodeMathEvidenceV2,
  parseMathEvidenceV2Bytes,
} from '../src/math-evidence-v2.js'
import { VERSION } from '../src/report.js'
import { createScanResult } from '../src/result.js'

const HELP = `whitehack-redblue (${VERSION}) — Red/Blue adversarial verification runner

usage:
  whitehack-redblue.js run --target <path> [options]

options:
  --target <path>         Target source directory or file for whitehack triage (default: .)
  --foundry <dir>         Run Foundry concrete PoC & fuzz tests in <dir>
  --halmos <dir>          Run Halmos Red (check_red_*) & Blue (check_blue_*) symbolic checks in <dir>
  --halmos-solver <name>  Halmos SMT solver: yices | z3 (default: yices)
  --halmos-loop <n>       Halmos loop unroll bound (default: 3)
  --lean <dir>            Run Lean 4 lake build & #print axioms audit in <dir>
  --lean-audit <file>     Lean file printing axioms (default: AxiomAudit.lean inside --lean dir)
  --witness-json <file>   Ingest executable-witness bundle JSON (forge-evm, go-test, bun-test, node-test, cargo-test, qemu-harness)
  --skip-generated        Skip generated protobuf/binding files (*.pb.go, *_pb2.py, *.generated.ts) during triage scan
  --spec-review <state>   Spec review state: unreviewed | human-reviewed | adversarially-reviewed
                          (default: unreviewed)
  --out <file>            Write exact canonical whitehack-math-evidence/v2 bytes to <file>
  --json                  Print exact canonical whitehack-math-evidence/v2 JSON to stdout
`

const EXCLUDED_DIRS = new Set(['.git', '.lake', 'node_modules', 'out', 'cache', 'dist', 'build', 'lib'])
const STANDARD_AXIOM_SET = new Set(STANDARD_LEAN_AXIOMS)

function sha256Hex(bufferOrString) {
  return `sha256:${createHash('sha256').update(bufferOrString).digest('hex')}`
}

function resolveTool(name, fallbacks) {
  for (const candidate of fallbacks) {
    if (existsSync(candidate)) return candidate
  }
  return name
}

function hashDirectoryTree(rootPath, extensions = null) {
  const abs = resolve(rootPath)
  const stat = statSync(abs)
  const hasher = createHash('sha256')
  if (stat.isFile()) {
    hasher.update(`${basename(abs)}\0`)
    hasher.update(readFileSync(abs))
    return `sha256:${hasher.digest('hex')}`
  }
  const files = []
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (EXCLUDED_DIRS.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) {
        if (!extensions || extensions.some((ext) => entry.name.endsWith(ext))) {
          files.push(full)
        }
      }
    }
  }
  walk(abs)
  files.sort()
  for (const file of files) {
    const rel = relative(abs, file).split('\\').join('/')
    hasher.update(`${rel}\0`)
    hasher.update(readFileSync(file))
    hasher.update('\0')
  }
  return `sha256:${hasher.digest('hex')}`
}

function parseVersionString(output, fallback) {
  const match = output.match(/\b(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)\b/)
  return match ? match[1] : fallback
}

function execSafe(binary, args, options = {}) {
  try {
    const stdout = execFileSync(binary, args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
      ...options,
    })
    return { ok: true, status: 0, stdout, stderr: '' }
  } catch (error) {
    return {
      ok: false,
      status: error.status ?? 1,
      stdout: error.stdout?.toString?.('utf8') ?? '',
      stderr: error.stderr?.toString?.('utf8') ?? error.message,
    }
  }
}

export function parseLeanAxiomsOutput(output) {
  const results = []
  const re = /^'([^']+)'\s+(?:depends on axioms:\s*\[([^\]]*)\]|does not depend on any axioms)/gm
  let match
  while ((match = re.exec(output)) !== null) {
    const symbol = match[1]
    const axioms = match[2] !== undefined
      ? match[2]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .sort()
      : []
    results.push({ symbol, axioms })
  }
  return results
}

function canonicalizeHalmosModel(models) {
  const normalized = (models ?? []).map((entry) => {
    const vars = Object.values(entry.model ?? {})
      .map((item) => ({
        name: String(item.variable_name ?? item.full_name ?? 'unknown'),
        type: String(item.solidity_type ?? 'unknown'),
        value: String(item.value),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return { is_valid: Boolean(entry.is_valid), vars }
  })
  return JSON.stringify(normalized)
}

function runFoundry(foundryDir, targetDigest, specReview) {
  const forgeBin = resolveTool('forge', ['/opt/homebrew/bin/forge', join(homedir(), '.foundry/bin/forge')])
  const verOut = execSafe(forgeBin, ['--version'])
  const version = parseVersionString(verOut.stdout, 'unknown')
  const specDigest = hashDirectoryTree(join(foundryDir, 'test'), ['.sol'])
  const run = execSafe(forgeBin, ['test', '--root', foundryDir, '--json'])

  const jsonStart = run.stdout.indexOf('{')
  if (jsonStart === -1) {
    throw new Error(`forge test did not emit JSON: ${run.stderr || run.stdout}`)
  }
  const parsed = JSON.parse(run.stdout.slice(jsonStart))
  const receipts = []

  for (const [contractKey, suite] of Object.entries(parsed)) {
    const contractName = contractKey.split(':').pop()
    for (const [fnName, result] of Object.entries(suite.test_results ?? {})) {
      const cleanName = fnName.replace(/\(.*\)$/, '')
      const symbol = `${contractName}.${cleanName}`
      const passed = result.status === 'Success'
      const isFuzz = Boolean(result.kind && 'Fuzz' in result.kind)
      const isRedPoc = /(?:Red|Attack|Exploit|Falsif)/i.test(cleanName)

      if (isRedPoc) {
        const witnessDigest = sha256Hex(JSON.stringify({ symbol, status: result.status, kind: result.kind }))
        receipts.push({
          id: `urn:whitehack:receipt:forge:${contractName}:${cleanName}`,
          axis: 'reproduction',
          polarity: 'refute',
          epistemic_tier: 'executable-witness',
          verdict: passed ? 'falsified-with-witness' : 'inconclusive',
          checker: { engine: 'forge-evm', version, independent_checkers: [] },
          claim_symbol: symbol,
          target_digest: targetDigest,
          spec_digest: specDigest,
          witness_digest: passed ? witnessDigest : null,
          axioms: [],
          sorry_free: null,
          bound: null,
          spec_review: specReview,
        })
      } else if (isFuzz) {
        const runs = String(result.kind.Fuzz?.runs ?? 256)
        receipts.push({
          id: `urn:whitehack:receipt:forge-fuzz:${contractName}:${cleanName}`,
          axis: 'observation',
          polarity: passed ? 'support' : 'refute',
          epistemic_tier: 'bounded-symbolic',
          verdict: passed ? 'proved-within-bound' : 'falsified-with-witness',
          checker: { engine: 'forge-evm', version, independent_checkers: [] },
          claim_symbol: symbol,
          target_digest: targetDigest,
          spec_digest: specDigest,
          witness_digest: passed ? null : sha256Hex(JSON.stringify(result.counterexample ?? result)),
          axioms: [],
          sorry_free: null,
          bound: { kind: 'fuzz-runs', depth: runs },
          spec_review: specReview,
        })
      }
    }
  }
  return { version, receipts }
}

function runHalmosMode(halmosBin, version, halmosDir, prefix, solver, loopBound, targetDigest, specDigest, specReview) {
  const workDir = mkdtempSync(join(tmpdir(), 'whitehack-halmos-'))
  const outPath = join(workDir, `${prefix}.json`)
  try {
    const res = execSafe(halmosBin, [
      '--root', halmosDir,
      '--function', prefix,
      '--loop', String(loopBound),
      '--solver', solver,
      '--json-output', outPath,
    ])
    if (!existsSync(outPath)) {
      throw new Error(`halmos (${prefix}) failed to emit JSON: ${res.stderr || res.stdout}`)
    }
    const data = JSON.parse(readFileSync(outPath, 'utf8'))
    const receipts = []
    for (const [contractKey, tests] of Object.entries(data.test_results ?? {})) {
      const contractName = contractKey.split(':').pop()
      for (const entry of tests) {
        const cleanName = entry.name.replace(/\(.*\)$/, '')
        const symbol = `${contractName}.${cleanName}`
        const isRed = prefix.startsWith('check_red')
        if (entry.exitcode === 0) {
          receipts.push({
            id: `urn:whitehack:receipt:halmos:${contractName}:${cleanName}`,
            axis: 'observation',
            polarity: 'support',
            epistemic_tier: 'bounded-symbolic',
            verdict: 'proved-within-bound',
            checker: { engine: 'halmos', version, independent_checkers: [`smt:${solver}`] },
            claim_symbol: symbol,
            target_digest: targetDigest,
            spec_digest: specDigest,
            witness_digest: null,
            axioms: [],
            sorry_free: null,
            bound: { kind: 'loop-unroll', depth: String(loopBound) },
            spec_review: specReview,
          })
        } else if (entry.num_models > 0) {
          const witnessDigest = sha256Hex(canonicalizeHalmosModel(entry.models))
          receipts.push({
            id: `urn:whitehack:receipt:halmos:${contractName}:${cleanName}`,
            axis: 'reproduction',
            polarity: 'refute',
            epistemic_tier: 'bounded-symbolic',
            verdict: 'falsified-with-witness',
            checker: { engine: 'halmos', version, independent_checkers: [`smt:${solver}`] },
            claim_symbol: symbol,
            target_digest: targetDigest,
            spec_digest: specDigest,
            witness_digest: witnessDigest,
            axioms: [],
            sorry_free: null,
            bound: { kind: 'loop-unroll', depth: String(loopBound) },
            spec_review: specReview,
          })
        } else {
          receipts.push({
            id: `urn:whitehack:receipt:halmos:${contractName}:${cleanName}`,
            axis: isRed ? 'reproduction' : 'observation',
            polarity: isRed ? 'refute' : 'support',
            epistemic_tier: 'bounded-symbolic',
            verdict: 'inconclusive',
            checker: { engine: 'halmos', version, independent_checkers: [`smt:${solver}`] },
            claim_symbol: symbol,
            target_digest: targetDigest,
            spec_digest: specDigest,
            witness_digest: null,
            axioms: [],
            sorry_free: null,
            bound: { kind: 'loop-unroll', depth: String(loopBound) },
            spec_review: specReview,
          })
        }
      }
    }
    return receipts
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

function runHalmos(halmosDir, solver, loopBound, targetDigest, specReview) {
  const halmosBin = resolveTool('halmos', [join(homedir(), '.local/bin/halmos')])
  const verOut = execSafe(halmosBin, ['--version'])
  const version = parseVersionString(verOut.stdout, 'unknown')
  const specDigest = hashDirectoryTree(join(halmosDir, 'test'), ['.sol'])
  const blue = runHalmosMode(halmosBin, version, halmosDir, 'check_blue_', solver, loopBound, targetDigest, specDigest, specReview)
  const red = runHalmosMode(halmosBin, version, halmosDir, 'check_red_', solver, loopBound, targetDigest, specDigest, specReview)
  return { version, receipts: [...blue, ...red] }
}

function runLean(leanDir, auditFile, targetDigest, specReview) {
  const elanBin = join(homedir(), '.elan/bin')
  const lakeBin = resolveTool('lake', [join(elanBin, 'lake')])
  const leanBin = resolveTool('lean', [join(elanBin, 'lean')])
  const verOut = execSafe(leanBin, ['--version'], { cwd: leanDir })
  const version = parseVersionString(verOut.stdout, 'unknown')
  const specDigest = hashDirectoryTree(leanDir, ['.lean'])

  const build = execSafe(lakeBin, ['build'], { cwd: leanDir })
  if (!build.ok) {
    throw new Error(`lake build failed in ${leanDir}: ${build.stderr || build.stdout}`)
  }

  const auditPath = resolve(leanDir, auditFile)
  if (!existsSync(auditPath)) {
    throw new Error(`Lean axiom audit file not found: ${auditPath}`)
  }
  const audit = execSafe(lakeBin, ['env', 'lean', auditPath], { cwd: leanDir })
  if (!audit.ok) {
    throw new Error(`Lean axiom audit failed: ${audit.stderr || audit.stdout}`)
  }

  const parsedAxioms = parseLeanAxiomsOutput(audit.stdout)
  if (parsedAxioms.length === 0) {
    throw new Error(`Lean axiom audit produced no theorem axiom lines from ${auditPath}`)
  }

  const receipts = []
  for (const { symbol, axioms } of parsedAxioms) {
    const hasSorry = axioms.includes('sorryAx')
    const isFalsificationTheorem = /falsif|counterexample|breaks/i.test(symbol)
    if (hasSorry) {
      receipts.push({
        id: `urn:whitehack:receipt:lean:${symbol}`,
        axis: 'hypothesis',
        polarity: 'refute',
        epistemic_tier: 'heuristic-prompt',
        verdict: 'inconclusive',
        checker: { engine: 'lean4-kernel', version, independent_checkers: ['lake-build', 'lean-print-axioms'] },
        claim_symbol: symbol,
        target_digest: targetDigest,
        spec_digest: specDigest,
        witness_digest: null,
        axioms,
        sorry_free: false,
        bound: null,
        spec_review: specReview,
      })
      continue
    }
    receipts.push({
      id: `urn:whitehack:receipt:lean:${symbol}`,
      axis: isFalsificationTheorem ? 'reproduction' : 'observation',
      polarity: isFalsificationTheorem ? 'refute' : 'support',
      epistemic_tier: 'kernel-checked',
      verdict: 'proved-in-kernel',
      checker: { engine: 'lean4-kernel', version, independent_checkers: ['lake-build', 'lean-print-axioms'] },
      claim_symbol: symbol,
      target_digest: targetDigest,
      spec_digest: specDigest,
      witness_digest: null,
      axioms,
      sorry_free: true,
      bound: null,
      spec_review: specReview,
    })
  }
  return { version, receipts }
}

const WITNESS_ENGINES = new Set([
  'forge-evm',
  'go-test',
  'bun-test',
  'node-test',
  'cargo-test',
  'qemu-harness',
])

export function loadWitnessBundle(bundlePath, targetDigest, specReview) {
  const abs = resolve(bundlePath)
  const raw = readFileSync(abs, 'utf8')
  const parsed = JSON.parse(raw)
  const engine = parsed?.engine
  if (!WITNESS_ENGINES.has(engine)) {
    throw new Error(`witness bundle engine must be one of ${[...WITNESS_ENGINES].join(', ')} (got ${String(engine)})`)
  }
  const version = typeof parsed.version === 'string' && parsed.version.length > 0 ? parsed.version : 'unknown'
  const probes = Array.isArray(parsed.probes) ? parsed.probes : []
  const specDigest = sha256Hex(raw)
  const receipts = []
  for (const probe of probes) {
    if (!probe || typeof probe.id !== 'string' || probe.id.length === 0) {
      throw new Error('each witness bundle probe must carry a non-empty string id')
    }
    const falsified = Boolean(probe.falsified)
    const claimSymbol = typeof probe.claim_symbol === 'string' && probe.claim_symbol.length > 0
      ? probe.claim_symbol
      : `${probe.id}:${typeof probe.target === 'string' ? probe.target : 'probe'}`
    const witnessDigest = falsified
      ? sha256Hex(JSON.stringify({ id: probe.id, target: probe.target ?? null, witness: probe.witness ?? null }))
      : null
    receipts.push({
      id: `urn:whitehack:receipt:${engine}:${probe.id}`,
      axis: falsified ? 'reproduction' : 'observation',
      polarity: falsified ? 'refute' : 'support',
      epistemic_tier: 'executable-witness',
      verdict: falsified ? 'falsified-with-witness' : 'inconclusive',
      checker: { engine, version, independent_checkers: [] },
      claim_symbol: claimSymbol.slice(0, 256),
      target_digest: targetDigest,
      spec_digest: specDigest,
      witness_digest: witnessDigest,
      axioms: [],
      sorry_free: null,
      bound: null,
      spec_review: specReview,
    })
  }
  return { engine, version, receipts }
}

function parseArgs(argv) {
  const opts = {
    command: argv[0],
    target: '.',
    foundry: null,
    halmos: null,
    halmosSolver: 'yices',
    halmosLoop: 3,
    lean: null,
    leanAudit: 'AxiomAudit.lean',
    witnessJson: null,
    skipGenerated: false,
    specReview: 'unreviewed',
    out: null,
    json: false,
  }
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${arg}`)
      i += 1
      return argv[i]
    }
    if (arg === '--target') opts.target = next()
    else if (arg === '--foundry') opts.foundry = next()
    else if (arg === '--halmos') opts.halmos = next()
    else if (arg === '--halmos-solver') opts.halmosSolver = next()
    else if (arg === '--halmos-loop') opts.halmosLoop = Number.parseInt(next(), 10)
    else if (arg === '--lean') opts.lean = next()
    else if (arg === '--lean-audit') opts.leanAudit = next()
    else if (arg === '--witness-json') opts.witnessJson = next()
    else if (arg === '--skip-generated') opts.skipGenerated = true
    else if (arg === '--spec-review') opts.specReview = next()
    else if (arg === '--out') opts.out = next()
    else if (arg === '--json') opts.json = true
    else throw new Error(`unknown option: ${arg}`)
  }
  return opts
}

function unassessed(note = null) {
  return { disposition: 'unknown', claim: null, support: [], refute: [], quantities: [], note }
}

export async function runRedBlue(opts) {
  const targetPath = resolve(opts.target)
  const scanned = await scanDetailed(
    targetPath,
    opts.skipGenerated ? { skipGenerated: true } : undefined,
  )
  const scanResult = createScanResult({
    version: VERSION.slice(1),
    checkCount: CHECKS.length,
    target: opts.target,
    findings: scanned.findings,
    scope: scanned.scope,
    redacted: true,
  })
  const capsule = createEvidenceCapsule(scanResult)
  const targetDigest = hashDirectoryTree(targetPath)

  const allReceipts = []
  const enginesRun = []

  if (opts.foundry) {
    const f = runFoundry(resolve(opts.foundry), targetDigest, opts.specReview)
    allReceipts.push(...f.receipts)
    enginesRun.push(`forge:${f.version}`)
  }
  if (opts.halmos) {
    const h = runHalmos(resolve(opts.halmos), opts.halmosSolver, opts.halmosLoop, targetDigest, opts.specReview)
    allReceipts.push(...h.receipts)
    enginesRun.push(`halmos:${h.version}(${opts.halmosSolver})`)
  }
  if (opts.lean) {
    const l = runLean(resolve(opts.lean), opts.leanAudit, targetDigest, opts.specReview)
    allReceipts.push(...l.receipts)
    enginesRun.push(`lean4:${l.version}`)
  }
  if (opts.witnessJson) {
    const w = loadWitnessBundle(resolve(opts.witnessJson), targetDigest, opts.specReview)
    allReceipts.push(...w.receipts)
    enginesRun.push(`${w.engine}:${w.version}`)
  }

  const supportRefs = allReceipts
    .filter((r) => r.polarity === 'support')
    .slice(0, 16)
    .map((r) => ({ id: r.id, digest: r.spec_digest ?? r.target_digest }))
  const refuteRefs = allReceipts
    .filter((r) => r.polarity === 'refute')
    .slice(0, 16)
    .map((r) => ({ id: r.id, digest: r.witness_digest ?? r.spec_digest ?? r.target_digest }))

  const doc = createMathEvidenceV2({
    capsule,
    axes: {
      observation: {
        disposition: 'assessed',
        claim: `Red/Blue verification run over target completed with engines: ${enginesRun.join(', ') || 'whitehack-scanner-only'}.`,
        support: supportRefs,
        refute: [],
        quantities: [
          {
            name: 'files-scanned',
            value: { kind: 'integer', integer: String(scanned.scope.files_scanned) },
            unit: 'file',
            scale: { base_unit: 'file', numerator: '1', denominator: '1' },
          },
          {
            name: 'whitehack-findings',
            value: { kind: 'integer', integer: String(scanned.findings.length) },
            unit: 'finding',
            scale: { base_unit: 'finding', numerator: '1', denominator: '1' },
          },
        ],
        note: null,
      },
      hypothesis: unassessed('Hypotheses remain external to the automated runner.'),
      reproduction: refuteRefs.length > 0
        ? {
            disposition: 'assessed',
            claim: `Red falsification probes produced ${refuteRefs.length} counterexample/witness receipt(s).`,
            support: refuteRefs,
            refute: [],
            quantities: [
              {
                name: 'falsified-receipts',
                value: { kind: 'integer', integer: String(refuteRefs.length) },
                unit: 'receipt',
                scale: { base_unit: 'receipt', numerator: '1', denominator: '1' },
              },
            ],
            note: null,
          }
        : unassessed('No counterexample witnesses were recorded in this run.'),
      impact: unassessed('Impact assessment requires separate domain and human review.'),
      provenance: {
        disposition: 'assessed',
        claim: 'Target and specification digests were hashed locally prior to receipt emission.',
        support: [{ id: 'urn:whitehack:target-tree', digest: targetDigest }],
        refute: [],
        quantities: [],
        note: null,
      },
      authorization: {
        disposition: 'refused',
        claim: null,
        support: [],
        refute: [],
        quantities: [],
        note: 'Authorization and disclosure scope stay outside automated verification receipts.',
      },
    },
    verification_receipts: allReceipts,
  })

  // Self-verify exact canonical round-trip before emitting.
  const canonicalBytes = encodeMathEvidenceV2(doc)
  const verified = parseMathEvidenceV2Bytes(canonicalBytes)
  const address = addressMathEvidenceV2(verified)
  const canonicalText = canonicalizeMathEvidenceV2(verified)

  return { document: verified, address, canonicalText, enginesRun, scanned }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null
if (invokedPath === import.meta.url) {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(HELP)
    process.exit(0)
  }
  if (argv[0] !== 'run') {
    process.stderr.write(`whitehack-redblue: unknown command ${JSON.stringify(argv[0])}\n`)
    process.exit(2)
  }
  try {
    const opts = parseArgs(argv)
    const { document, address, canonicalText, enginesRun, scanned } = await runRedBlue(opts)
    if (opts.out) {
      writeFileSync(resolve(opts.out), canonicalText, 'utf8')
    }
    if (opts.json) {
      process.stdout.write(canonicalText)
    } else {
      const s = document.epistemic_summary
      const nonStd = document.verification_receipts.filter(
        (r) => r.epistemic_tier === 'kernel-checked' && !r.axioms.every((a) => STANDARD_AXIOM_SET.has(a)),
      )
      console.log(`\nwhitehack-redblue ${VERSION} — Red/Blue Verification Receipt`)
      console.log(`  address              : ${address}`)
      console.log(`  engines              : ${enginesRun.join(', ') || 'whitehack-scanner-only'}`)
      console.log(`  triage findings      : ${scanned.findings.length} across ${scanned.scope.files_scanned} file(s)`)
      console.log(`  highest tier         : ${s.highest_tier}`)
      console.log(`  receipts             : ${s.receipt_count} total (${s.kernel_checked_count} kernel, ${s.bounded_symbolic_count} symbolic/bounded, ${s.executable_witness_count} witness)`)
      console.log(`  red falsifications   : ${s.falsified_count}`)
      console.log(`  unreviewed specs     : ${s.unreviewed_spec_count}`)
      console.log(`  standard axioms only : ${String(s.standard_axioms_only)}${nonStd.length ? ` (${nonStd.length} expanded-TCB receipt)` : ''}`)
      if (opts.out) console.log(`  written              : ${resolve(opts.out)}`)
      console.log('')
    }
  } catch (error) {
    process.stderr.write(`whitehack-redblue: ${error.message}\n`)
    process.exit(2)
  }
}
