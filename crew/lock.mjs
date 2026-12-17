/**
 * The crew lock.
 *
 * Two crew processes must never write to the same runs directory at once.
 * They would interleave entries in the hash chained log, each reading the
 * same previous hash before appending, and the chain would break in a way
 * that looks like tampering rather than like a mistake. This bit was learned
 * the hard way: a smoke test run beside a live night put stub entries into
 * the real night's log.
 *
 * The lock is a file holding the holder's process id. Taking it fails while
 * the holder is alive. Taking it succeeds when the holder is gone, because a
 * crashed run leaves a stale lock behind and the next night must not be
 * blocked by a corpse.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUNS_DIR } from "./night-log.mjs";

const LOCK_PATH = join(RUNS_DIR, ".crew.lock");

/** Whether a process id is alive. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Take the lock, or refuse.
 *
 * Returns null on success. Returns a reason string when another live crew
 * holds it, and the caller must not start.
 */
export function acquireCrewLock() {
  mkdirSync(RUNS_DIR, { recursive: true });
  if (existsSync(LOCK_PATH)) {
    let holder = null;
    try {
      holder = Number(readFileSync(LOCK_PATH, "utf8").trim());
    } catch {
      holder = null;
    }
    if (holder !== null && Number.isFinite(holder) && alive(holder) && holder !== process.pid) {
      return `another crew process is running here (pid ${holder}); start nothing else against this runs directory`;
    }
    // A stale lock from a dead process, or one this process already holds.
    rmSync(LOCK_PATH, { force: true });
  }
  writeFileSync(LOCK_PATH, String(process.pid), { mode: 0o600 });
  return null;
}

/** Release the lock, but only if this process still holds it. */
export function releaseCrewLock() {
  if (!existsSync(LOCK_PATH)) return;
  try {
    if (Number(readFileSync(LOCK_PATH, "utf8").trim()) === process.pid) rmSync(LOCK_PATH, { force: true });
  } catch {
    rmSync(LOCK_PATH, { force: true });
  }
}
