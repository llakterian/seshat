/**
 * The Seshash night crew.
 *
 * Four roles that hand work to each other, run by Omega, with a hash chained
 * role signed log underneath them. The log is what turns the morning report
 * from a claim about the night into a proof of it.
 *
 *   Scout      reads SonarQube, runs the tests, compares the docs to the code
 *              and produces a ranked work queue. It fixes nothing.
 *   Fixer      takes one item and drives Tirion headlessly against it, in a
 *              sandbox that cannot read the operator's environment.
 *   Gatekeeper runs the quality gate and the test suite against the change.
 *              Nothing merges until both pass.
 *   Scribe     writes one line per step into the run log and assembles the
 *              morning report from the same log.
 *
 * Every step appends a record to a hash chained log. Each record carries the
 * hash of the record before it and the name of the role that produced it, so
 * a reader can recompute the chain and see that nothing was edited after the
 * fact.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
/**
 * Where the night writes its log, its queue and its reports.
 *
 * SESSHAT_RUNS_DIR overrides it. The override exists because test runs and
 * stub runs must never share this directory with a real night: a stub entry
 * in the real log makes the crew believe an item is already fixed, and it
 * will skip real work. This bit was learned the hard way, twice.
 */
export const RUNS_DIR = process.env.SESHAT_RUNS_DIR ?? join(REPO_ROOT, "runs");

/** The four roles, in the order the night runs them. */
export const ROLES = ["scout", "fixer", "gatekeeper", "scribe"];

/**
 * The hash chained role signed log.
 *
 * Each entry is one JSON line with the role, what happened, the timestamp and
 * the hash of the entry before it. The hash covers the previous hash and the
 * body of the entry, so changing any earlier line invalidates every line
 * after it.
 */
export class NightLog {
  constructor(path = join(RUNS_DIR, "night-log.jsonl")) {
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
  }

  /** The hash of the last entry, or the genesis hash for an empty log. */
  lastHash() {
    if (!existsSync(this.path)) return "0".repeat(64);
    const lines = readFileSync(this.path, "utf8").split("\n").filter(Boolean);
    if (lines.length === 0) return "0".repeat(64);
    const last = JSON.parse(lines[lines.length - 1]);
    return last.hash;
  }

  /** The body of an entry, without its hash. */
  static body(role, action, detail, previousHash, timestamp) {
    return JSON.stringify({ role, action, detail, previousHash, timestamp });
  }

  /** Append one entry and return it, hash included. */
  append(role, action, detail, timestamp = new Date().toISOString()) {
    if (!ROLES.includes(role)) throw new Error(`unknown role: ${role}`);
    const previousHash = this.lastHash();
    const body = NightLog.body(role, action, detail, previousHash, timestamp);
    const hash = createHash("sha256").update(body).digest("hex");
    const entry = { role, action, detail, previousHash, timestamp, hash };
    appendFileSync(this.path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    return entry;
  }

  /** Every entry, oldest first. */
  entries() {
    if (!existsSync(this.path)) return [];
    return readFileSync(this.path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  /**
   * Recompute the chain and report the first entry that does not hold.
   *
   * This is the check a reader runs to decide whether the log is worth
   * believing. It returns null when every entry checks out.
   */
  verify() {
    let previousHash = "0".repeat(64);
    for (const entry of this.entries()) {
      const body = NightLog.body(entry.role, entry.action, entry.detail, entry.previousHash, entry.timestamp);
      const expected = createHash("sha256").update(body).digest("hex");
      if (entry.previousHash !== previousHash) {
        return { ok: false, index: this.entries().indexOf(entry), reason: "chain break" };
      }
      if (entry.hash !== expected) {
        return { ok: false, index: this.entries().indexOf(entry), reason: "hash mismatch" };
      }
      previousHash = entry.hash;
    }
    return { ok: true, index: -1, reason: null };
  }

  /** The morning report, assembled from the log rather than from memory. */
  report() {
    const entries = this.entries();
    const byRole = {};
    for (const entry of entries) byRole[entry.role] = (byRole[entry.role] ?? 0) + 1;
    const verification = this.verify();
    const fixes = entries.filter((e) => e.role === "fixer" && e.action === "fix-applied");
    const accepted = entries.filter((e) => e.role === "gatekeeper" && e.action === "accepted");
    const rejected = entries.filter((e) => e.role === "gatekeeper" && e.action === "rejected");
    return {
      generated_at: new Date().toISOString(),
      steps: entries.length,
      by_role: byRole,
      fixes_applied: fixes.length,
      fixes_accepted: accepted.length,
      fixes_rejected: rejected.length,
      chain_verified: verification.ok,
      chain_problem: verification.reason,
      entries: entries.map((e) => ({ role: e.role, action: e.action, detail: e.detail, timestamp: e.timestamp })),
    };
  }
}

/** The work item Scout hands to Fixer. */
export function workItem({ id, rule, severity, file, line, message, why }) {
  return { id, rule, severity, file, line, message, why };
}

/**
 * The queue Scout produces. It is plain data so it can be written to disk and
 * read back after a restart, which is what lets the night survive a kill.
 */
export class WorkQueue {
  constructor(path = join(RUNS_DIR, "work-queue.json")) {
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
  }

  read() {
    if (!existsSync(this.path)) return [];
    return JSON.parse(readFileSync(this.path, "utf8"));
  }

  write(items) {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    // Write to a temporary file and rename it, so a kill mid-write leaves
    // the previous queue intact rather than a half written one.
    writeFileSync(tmp, JSON.stringify(items, null, 2));
    renameSync(tmp, this.path);
    return items;
  }

  /** Take the next item that has not been dealt with yet. */
  next(done = []) {
    const doneIds = new Set(done.map((d) => d.id));
    return this.read().find((item) => !doneIds.has(item.id)) ?? null;
  }
}
