#!/usr/bin/env node
/**
 * The pull-the-plug test.
 *
 * This is the proof that Omega's durable tool journal and checkpointing make
 * the night resumable without repeating finished work. It is the thing the
 * hackathon criterion "no finished work repeated after a restart" asks for.
 *
 * The run:
 *
 *   1. A child process runs the night with the stub tools. The first call of
 *      the gate is made to hang forever, so the child is stuck mid-superstep.
 *   2. The parent waits until the hang is visible in the effects file, then
 *      kills the child with SIGKILL. No clean-up, no signal handler.
 *   3. The parent resumes the night in a new process, from the last saved
 *      checkpoint, with the same run id and the same journal.
 *   4. The test reads the effects file and the hash chained log and checks
 *      what actually ran.
 *
 * What must hold, whatever the size of the queue the scout happened to find:
 *
 *   - The scout ran exactly once. It finished before the kill, so the journal
 *     reused it and the resume did not call it again.
 *   - Every item that was fixed was fixed exactly once. A finished fix is
 *     replayed from the journal, not run again.
 *   - The hung gate ran again, because it never finished. That is correct: an
 *     unfinished step is supposed to run again.
 *   - The night still ends in a passing quality gate and a verified chain.
 *
 * The hang is on the first gate rather than a later one, so the test holds on
 * a night whose queue has one item just as it does on a night with ten.
 *
 *     node crew/pull-the-plug.test.mjs
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// The test runs in its own runs directory, set before anything else loads,
// because every path the crew computes is read from this variable at module
// load. A test that wrote into the real runs directory would leave stub
// entries in the real log, and the next real night would skip real work.
process.env.SESHAT_RUNS_DIR = mkdtempSync(join(tmpdir(), "seshat-ptp-"));

const { NightLog, RUNS_DIR } = await import("./night-log.mjs");
const { CHECKPOINT_PATH, EFFECTS_PATH, HANG_CONFIG_PATH, JOURNAL_PATH, readEffects } = await import("./omega-night.mjs");

const HERE = dirname(fileURLToPath(import.meta.url));
const OMEGA_NIGHT = join(HERE, "omega-night.mjs");

/** Remove the night state so the test starts from a clean slate. */
function cleanState() {
  for (const path of [
    join(RUNS_DIR, "night-log.jsonl"),
    CHECKPOINT_PATH,
    JOURNAL_PATH,
    EFFECTS_PATH,
    HANG_CONFIG_PATH,
  ]) {
    if (existsSync(path)) rmSync(path);
  }
}

/**
 * Wait until the effects file shows the gate about to hang, then kill the child.
 *
 * The hang instruction is a file, not an environment variable. Loading
 * @omega/core into this process makes spreading process.env into an object
 * literal unreliable, so the instruction is written to runs/hang-config.json,
 * which the child reads with a plain file read.
 */
async function crashChild() {
  writeFileSync(HANG_CONFIG_PATH, JSON.stringify({ tool: "gate_one", call: 1 }));
  const child = spawn(process.execPath, [OMEGA_NIGHT, "--stub", "--max-items", "4"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));

  // Wait for the hang marker. The child hangs inside the second gate call, so
  // the marker appears and the process never moves on.
  for (const started = Date.now(); Date.now() - started < 60_000; ) {
    const hung = readEffects().some((e) => e.tool === "gate_one:about-to-hang");
    if (hung) break;
    if (child.exitCode !== null) throw new Error(`the child exited (${child.exitCode}) before hanging`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  child.kill("SIGKILL");
  const result = await exited;
  if (result.code === 0) throw new Error("the child exited cleanly instead of being killed");
  // The child is dead, so removing the hang instruction now cannot affect it.
  // The resume starts with no instruction and runs to the end.
  if (existsSync(HANG_CONFIG_PATH)) rmSync(HANG_CONFIG_PATH);
  return result;
}

/** Resume the night in a fresh process, with no hang instruction present. */
async function resumeChild() {
  const child = spawn(process.execPath, [OMEGA_NIGHT, "--stub", "--resume"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (c) => {
    out += c;
  });
  child.stderr.on("data", (c) => {
    err += c;
  });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  return { code, out, err };
}

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
}

cleanState();

console.log("Pull the plug: crash the night mid-gate, resume, and count what ran.\n");

// 1. Crash the child at the second gate.
const crash = await crashChild();
check(
  "the child was killed, not finished",
  crash.signal === "SIGKILL",
  `signal ${crash.signal}, code ${crash.code}`,
);

// 2. Resume from the checkpoint.
const resume = await resumeChild();
check("the resume exited cleanly", resume.code === 0, resume.err.slice(-300));
if (process.env.SESHAT_PTP_VERBOSE) console.log(resume.out, resume.err);

// 3. Read what ran and what the log says. Every assertion is phrased so it
// holds whatever the size of the queue: what matters is that finished work was
// not repeated, not how many items there were.
const effects = readEffects();
const countOf = (tool) => effects.filter((e) => e.tool === tool).length;
const fixItems = effects.filter((e) => e.tool === "fix_one").map((e) => e.item);
const distinctFixItems = new Set(fixItems);
const gateCalls = countOf("gate_one");

check("the scout ran exactly once", countOf("scout_survey") === 1, `ran ${countOf("scout_survey")} times`);
check("at least one item was in the queue", distinctFixItems.size >= 1, `${distinctFixItems.size} distinct items`);
check(
  "each item was fixed exactly once",
  fixItems.length === distinctFixItems.size,
  `${distinctFixItems.size} distinct, ${fixItems.length} calls`,
);
check(
  "the hung gate ran again on the resume",
  effects.some((e) => e.tool === "gate_one:about-to-hang") && gateCalls >= 1,
  `gate calls ${gateCalls}`,
);
check(
  "every fixed item was gated exactly once",
  gateCalls === fixItems.length,
  `${gateCalls} gates for ${fixItems.length} fixes`,
);
check("the scribe ran once", countOf("scribe_write") === 1, `ran ${countOf("scribe_write")} times`);

// 4. The log must still be a valid chain, and the night must have finished.
const log = new NightLog();
const verification = log.verify();
check("the hash chain verifies after the crash and resume", verification.ok, verification.reason ?? "");
const finished = log.entries().some((e) => e.action === "report-written");
check("the night reached the Scribe", finished);

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
