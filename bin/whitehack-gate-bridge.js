#!/usr/bin/env node
/**
 * whitehack-gate-bridge.js
 *
 * The compounding loop: whitehack scan → nen classification → gate generation → gate clear → understanding
 *
 * Usage:
 *   node whitehack-gate-bridge.js scan <repo>     — scan a repo and print the gate that would be generated
 *   node whitehack-gate-bridge.js classify <repo> — scan and classify findings by nen type
 *   node whitehack-gate-bridge.js understand <repo> <hunter-nen> — scan, simulate clearing, print understanding gains
 *   node whitehack-gate-bridge.js loop <repo> <hunter-nen> — full loop: scan → gate → understand → suggest new checks
 *
 * This is the engine that makes understanding compound infinitely.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ── NEN CLASSIFICATIONS (mirrors nen-classifier.ts for CLI use) ──

const CHECK_NEN = {
  "silent-failure":    { nen: "enhancer",    cs: 2, severity: "medium-high", bonus: 1.5 },
  "hardcoded-secret":  { nen: "enhancer",    cs: 2, severity: "high",        bonus: 2.0 },
  "exposed-config":    { nen: "enhancer",    cs: 2, severity: "high",        bonus: 2.0 },
  "unsafe-eval":       { nen: "enhancer",    cs: 2, severity: "medium-high", bonus: 2.0 },
  "cache-as-live":     { nen: "conjurer",    cs: 4, severity: "heuristic",   bonus: 1.2 },
  "stale-oracle":      { nen: "emitter",     cs: 4, severity: "medium-high", bonus: 1.5 },
  "spot-price-as-fair":{ nen: "emitter",     cs: 1, severity: "heuristic",   bonus: 1.3 },
  "unchecked-transfer":{ nen: "enhancer",    cs: 2, severity: "medium-high", bonus: 1.8 },
  "float-money":       { nen: "conjurer",    cs: 1, severity: "medium-high", bonus: 1.5 },
  "silent-revert":     { nen: "transmuter",  cs: 3, severity: "heuristic",   bonus: 1.2 },
  "decision-without-why": { nen: "transmuter", cs: 3, severity: "heuristic", bonus: 1.3 },
  "static-aead-nonce": { nen: "enhancer",    cs: 1, severity: "heuristic",   bonus: 1.3 },
  "signature-fail-open": { nen: "enhancer",  cs: 2, severity: "medium-high", bonus: 2.0 },
  "webhook-reencoded-body": { nen: "transmuter", cs: 1, severity: "heuristic", bonus: 1.2 },
  "signed-webhook-without-replay-guard": { nen: "emitter", cs: 4, severity: "heuristic", bonus: 1.3 },
  "lean-sorry": { nen: "specialist", cs: 2, severity: "high", bonus: 2.0 },
  "lean-custom-axiom": { nen: "specialist", cs: 1, severity: "medium-high", bonus: 1.8 },
  "lean-native-decide": { nen: "specialist", cs: 1, severity: "medium-high", bonus: 1.8 },
  "vacuous-verification-harness": { nen: "enhancer", cs: 2, severity: "medium-high", bonus: 1.8 },
  "unpinned-formal-claim": { nen: "emitter", cs: 4, severity: "heuristic", bonus: 1.3 },
};

const RANK_XP = { E: 50, D: 100, C: 200, B: 400, A: 800, S: 2000 };
const RANK_AURA = { E: 10, D: 20, C: 40, B: 70, A: 120, S: 200 };

const NEN_NAMES = {
  enhancer: "🛡️ Enhancer", transmuter: "🎨 Transmuter", emitter: "📡 Emitter",
  conjurer: "🏗️ Conjurer", manipulator: "🎛️ Manipulator", specialist: "⚡ Specialist",
};

const PERCEPTION = [
  { lvl: 1,   name: "Ten (点)",     desc: "see surface patterns" },
  { lvl: 10,  name: "Zetsu (舌)",   desc: "distinguish real threats from noise" },
  { lvl: 25,  name: "Ren (練)",     desc: "see cross-patterns and meta-lies" },
  { lvl: 50,  name: "Hatsu (發)",   desc: "create new checks from understanding" },
  { lvl: 100, name: "Ken (堅)",     desc: "see the full system's honesty surface" },
  { lvl: 200, name: "Kou (虹)",     desc: "see lies that haven't been written yet" },
];

// ── SCAN ──

export function scanRepo(repoPath) {
  const srcPath = existsSync(join(repoPath, "src")) ? join(repoPath, "src") : repoPath;

  // Resolve the scanner binary relative to this script so the bridge doesn't
  // depend on a possibly-broken PATH symlink. Falls back to `whitehack` on PATH.
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const localScanner = join(scriptDir, "whitehack.js");
  const scanner = existsSync(localScanner) ? process.execPath : "whitehack";
  const scannerArgs = existsSync(localScanner)
    ? [localScanner, "scan", srcPath]
    : ["scan", srcPath];

  let stdout, stderr, status;
  try {
    // NOTE: stderr is CAPTURED, not sent to /dev/null. Swallowing stderr
    // (the old `2>/dev/null`) was a silent-failure: when the scanner binary
    // was broken or missing, the error message was discarded and the bridge
    // reported "0 findings — the code tells the truth" without ever running.
    // Repository names are passed as argv data, never interpreted by a shell.
    stdout = execFileSync(scanner, scannerArgs, { encoding: "utf-8", timeout: 30000, stdio: ["pipe","pipe","pipe"] });
    status = 0;
  } catch (e) {
    // whitehack exits 1 when findings are found — that is expected and the
    // stdout still contains the findings report. Any OTHER status (null,
    // 127, 130, etc.) means the scanner did not run at all (binary missing,
    // TCC-blocked, timeout, killed). We must NOT treat that as "0 findings."
    status = e.status ?? null;
    stdout = e.stdout ?? "";
    stderr = e.stderr ?? "";
    if (status !== 1) {
      // SCANNER BROKEN — the bridge cannot honestly report on this repo.
      // Returning a sentinel instead of [] prevents the caller from
      // printing "No findings — the code tells the truth" (a lie).
      const reason = stderr.trim()
        || (e.killed ? `scanner timed out after 30s`
        : (e.code === "ENOENT" ? `scanner binary not found on PATH`
        : `scanner exited with status ${status}`));
      return { _scannerBroken: true, reason, rawStdout: stdout, rawStderr: stderr };
    }
  }

  return parseWhitehackOutput(stdout);
}

export function parseWhitehackOutput(output) {
  const findings = [];
  const lines = output.split("\n");
  let currentFile = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // File header: 2-space indented filename
    const fileMatch = line.match(/^\s{2}(\S+\.\w+)\s*$/);
    if (fileMatch) {
      currentFile = fileMatch[1];
      continue;
    }

    // Finding line: 4-space indented, starts with ! or ·, then L<num>, then title, then (doctrine · severity · CS#)
    // Format: "    ! L25  Price feed read without a staleness check  (substrate-honesty · medium-high · CS#4)"
    const findingMatch = line.match(/^\s{4}([!·])\s+L(\d+)\s+(.+?)\s{2,}\((\w[\w-]*)\s*·\s*(\w[\w-]*)\s*·\s*(\w+[\w#]*)\)/);
    if (findingMatch) {
      const severity = findingMatch[5];
      const lineNum = parseInt(findingMatch[2]);
      const title = findingMatch[3].trim();

      // Map the title to a check_id using known check titles
      const checkId = titleToCheckId(title);

      findings.push({
        check_id: checkId,
        file: currentFile || "unknown",
        line: lineNum,
        severity,
        message: title,
      });
    }
  }

  return findings;
}

// Map human-readable check titles to check IDs
const TITLE_TO_CHECK = {
  "Read fails silently to a falsy default": "silent-failure",
  "Cached value may be served as if live": "cache-as-live",
  "User-affecting decision shown with no \"why\"": "decision-without-why",
  "Price feed read without a staleness check": "stale-oracle",
  "ERC-20 transfer result ignored": "unchecked-transfer",
  "Spot reserves/balance used as a fair price": "spot-price-as-fair",
  "Failure reverts with no stated reason": "silent-revert",
  "Currency handled as a floating-point number": "float-money",
  "Hardcoded secret in source": "hardcoded-secret",
  "Config file contains embedded credentials": "exposed-config",
  "Unsafe eval of dynamic string": "unsafe-eval",
  "AEAD encryption appears to reuse a static nonce or IV": "static-aead-nonce",
  "Signature verification can fail open": "signature-fail-open",
  "Webhook verifier appears to receive re-encoded JSON": "webhook-reencoded-body",
  "Signed webhook has no visible replay or duplicate guard": "signed-webhook-without-replay-guard",
  "Lean proof leaves an unproved sorry or admit hole": "lean-sorry",
  "Lean proof introduces a custom axiom or unsafe bypass": "lean-custom-axiom",
  "Lean proof trusts compiler runtime via native_decide": "lean-native-decide",
  "Verification harness asserts a vacuous truth or swallows failure": "vacuous-verification-harness",
  "Formal specification claims target verification without pinning target digest": "unpinned-formal-claim",
};

function titleToCheckId(title) {
  // Try exact match first
  for (const [knownTitle, id] of Object.entries(TITLE_TO_CHECK)) {
    if (title === knownTitle || title.startsWith(knownTitle)) return id;
  }
  // Fallback: slugify
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ── CLASSIFY ──

function classifyFindings(findings) {
  const byNen = {};
  const byCs = {};
  const checkCounts = {};

  for (const f of findings) {
    const cls = CHECK_NEN[f.check_id];
    if (!cls) continue;

    byNen[cls.nen] = (byNen[cls.nen] || 0) + 1;
    byCs[cls.cs] = (byCs[cls.cs] || 0) + 1;
    checkCounts[f.check_id] = (checkCounts[f.check_id] || 0) + 1;
  }

  return { byNen, byCs, checkCounts };
}

// ── GATE RANK ──

function severityWeight(severity) {
  if (severity === "high") return 4;
  if (severity === "medium-high" || severity === "medium") return 3;
  return 1;
}

export function calculateGateRank(findings, hunterNen) {
  let score = 0;
  for (const f of findings) {
    const cls = CHECK_NEN[f.check_id];
    if (!cls) { score += severityWeight(f.severity); continue; }
    score += severityWeight(f.severity);
    if (hunterNen && cls.nen === hunterNen) score -= 1;
    if (f.severity !== "heuristic" && cls.bonus >= 2.0) score += 2;
  }
  if (score >= 30) return "S";
  if (score >= 20) return "A";
  if (score >= 12) return "B";
  if (score >= 6)  return "C";
  if (score >= 3)  return "D";
  return "E";
}

// ── XP CALCULATION ──

function calculateXp(rank, findings, hunterNen) {
  let xp = RANK_XP[rank];
  for (const f of findings) {
    const cls = CHECK_NEN[f.check_id];
    if (cls && cls.nen === hunterNen) {
      xp += Math.floor(RANK_XP[rank] * (cls.bonus - 1) / Math.max(findings.length, 1));
    }
  }
  return xp;
}

// ── UNDERSTANDING ──

function processUnderstanding(findings, hunterNen, xpGained) {
  const checkIds = [...new Set(findings.map(f => f.check_id))];
  const understanding = [];
  const newChecks = [];

  for (const checkId of checkIds) {
    const cls = CHECK_NEN[checkId];
    if (!cls) continue;
    understanding.push(`CS#${cls.cs}: mastered "${checkId}" — can now spot it instinctively`);

    const count = findings.filter(f => f.check_id === checkId).length;
    if (count >= 5) {
      newChecks.push(`${checkId}-deep: data-flow version that traces the lie through the call graph`);
    }
  }

  // Cross-patterns
  if (checkIds.includes("silent-failure") && checkIds.includes("cache-as-live")) {
    understanding.push("Cross-pattern: HIDDEN STATE — both cached values and swallowed failures are invisible state. The hunter sees both as one.");
    newChecks.push("hidden-state: meta-check for functions returning values without provenance where input could fail or be stale");
  }
  if (checkIds.includes("hardcoded-secret") && checkIds.includes("exposed-config")) {
    understanding.push("Cross-pattern: CREDENTIAL SURFACE — hardcoded secrets and exposed configs are the same vulnerability at different layers.");
    newChecks.push("credential-surface: traces credentials from source to usage, flagging any hardcoded or config-exposed path");
  }
  if (checkIds.includes("float-money") && checkIds.includes("spot-price-as-fair")) {
    understanding.push("Cross-pattern: NUMERIC DISHONESTY — float money and spot-price-as-fair are both lies about exactness.");
    newChecks.push("numeric-dishonesty: flags numeric values presented as exact when computation introduces uncertainty");
  }

  return { understanding, newChecks, checkIds, xpGained };
}

// ── PERCEPTION TIER ──

function getPerception(level) {
  let tier = PERCEPTION[0];
  for (const t of PERCEPTION) {
    if (level >= t.lvl) tier = t;
  }
  return tier;
}

// ── MAIN ──

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
const command = process.argv[2];
const repoArg = process.argv[3];
const hunterNen = process.argv[4] || "enhancer";

if (!command || !repoArg) {
  console.log(`usage: whitehack-gate-bridge.js <scan|classify|understand|loop> <repo> [hunter-nen]
  nen types: enhancer 🛡️, transmuter 🎨, emitter 📡, conjurer 🏗️, manipulator 🎛️, specialist ⚡`);
  process.exit(0);
}

const repoPath = resolve(repoArg);
const repoName = repoPath.split("/").pop();

// ── HONEST SCAN GUARD ──────────────────────────────────────────────
// scanRepo() may return a {_scannerBroken: true} sentinel instead of a
// findings array. The old code passed whatever it got straight into
// classifyFindings()/calculateGateRank(), which silently treated a broken
// scanner as "0 findings." This guard intercepts that sentinel ONCE and
// reports it honestly, so no code path can print
// a false claim of proof when the scanner never ran.
function honestScan(label) {
  const r = scanRepo(repoPath);
  if (r && r._scannerBroken) {
    console.log(`\n┌─ SCANNER BROKEN (${label}) ───────────────────────────────────┐`);
    console.log(`│  Repo:   ${repoName}`);
    console.log(`│  Reason: ${r.reason}`);
    console.log(`└──────────────────────────────────────────────────────────────┘\n`);
    console.log(`  ⚠ The bridge refuses to report "no findings" when the scanner`);
    console.log(`    did not run. Reporting 0 here would be performed-ignorance —`);
    console.log(`    the exact lie this tool exists to detect.\n`);
    process.exit(2);
  }
  return r; // a real findings array
}

if (command === "scan" || command === "loop") {
  console.log(`\n╔══════════════════════════════════════════════════════════════╗`);
  console.log(`║  WHITEHACK → GATE BRIDGE — ${repoName.padEnd(36)}║`);
  console.log(`╚══════════════════════════════════════════════════════════════╝\n`);

  const findings = honestScan("scan");
  const classified = classifyFindings(findings);
  const rank = calculateGateRank(findings, hunterNen);
  const xp = calculateXp(rank, findings, hunterNen);
  const aura = RANK_AURA[rank];

  console.log(`┌─ GATE GENERATED ──────────────────────────────────────────────┐`);
  console.log(`│  Repo:       ${repoName}`);
  console.log(`│  Findings:   ${findings.length}`);
  console.log(`│  Gate Rank:  ${rank} (aura cost: ${aura})`);
  console.log(`│  XP Reward:  ${xp}`);
  console.log(`│  Hunter Nen: ${NEN_NAMES[hunterNen] || hunterNen}`);
  console.log(`└──────────────────────────────────────────────────────────────┘\n`);

  if (findings.length > 0) {
    console.log(`── Findings by Nen Type ──`);
    for (const [nen, count] of Object.entries(classified.byNen)) {
      console.log(`  ${NEN_NAMES[nen] || nen}: ${count}`);
    }
    console.log();

    console.log(`── Findings by Clear Standard Principle ──`);
    for (const [cs, count] of Object.entries(classified.byCs)) {
      console.log(`  CS#${cs}: ${count} violations`);
    }
    console.log();

    console.log(`── Check Breakdown ──`);
    for (const [check, count] of Object.entries(classified.checkCounts)) {
      const cls = CHECK_NEN[check];
      const nenLabel = cls ? NEN_NAMES[cls.nen] : "?";
      console.log(`  ${check}: ${count}× (${nenLabel})`);
    }
    console.log();
  } else {
    console.log(`  ✓ No registered anti-patterns matched; this does not prove the code tells the truth.\n`);
  }
}

if (command === "classify") {
  const findings = honestScan("classify");
  const classified = classifyFindings(findings);
  console.log(JSON.stringify({ repo: repoName, findings: findings.length, classified }, null, 2));
}

if (command === "understand" || command === "loop") {
  const findings = honestScan("understand");
  const rank = calculateGateRank(findings, hunterNen);
  const xp = calculateXp(rank, findings, hunterNen);
  const result = processUnderstanding(findings, hunterNen, xp);

  console.log(`┌─ UNDERSTANDING GAIN ─────────────────────────────────────────┐`);
  console.log(`│  Hunter Nen: ${NEN_NAMES[hunterNen] || hunterNen}`);
  console.log(`│  Gate Rank:  ${rank}`);
  console.log(`│  XP Gained:  ${xp}`);
  console.log(`│  Checks Cleared: ${result.checkIds.join(", ") || "none"}`);
  console.log(`└──────────────────────────────────────────────────────────────┘\n`);

  if (result.understanding.length > 0) {
    console.log(`── New Understanding ──`);
    for (const u of result.understanding) {
      console.log(`  ⬡ ${u}`);
    }
    console.log();
  }

  if (result.newChecks.length > 0) {
    console.log(`── Suggested New Checks (COMPOUNDING) ──`);
    for (const c of result.newChecks) {
      console.log(`  ✨ ${c}`);
    }
    console.log();
  }

  // Perception tier
  console.log(`── Perception Tiers ──`);
  for (const t of PERCEPTION) {
    console.log(`  Lv ${String(t.lvl).padStart(3)}  ${t.name.padEnd(12)} ${t.desc}`);
  }
  console.log();
}

if (command === "loop") {
  console.log(`╔══════════════════════════════════════════════════════════════╗`);
  console.log(`║  THE COMPOUNDING LOOP                                        ║`);
  console.log(`║                                                              ║`);
  console.log(`║  scan → classify → gate → clear → understand → new checks  ║`);
  console.log(`║    ↑                                                    ↓   ║`);
  console.log(`║    └────────── unlimited understanding ←──────────────────┘   ║`);
  console.log(`╚══════════════════════════════════════════════════════════════╝\n`);
}
}
