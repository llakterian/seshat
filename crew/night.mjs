#!/usr/bin/env node
/**
 * The night.
 *
 * One run of the crew. Scout finds the work, the Fixer tries to fix one item,
 * the Gatekeeper decides whether the fix may stay, and the Scribe writes the
 * report. The loop repeats until the queue is empty or the budget runs out.
 *
 * The run is restartable. Every decision is written to the hash chained log
 * before the next step starts, so a kill leaves a log that says exactly how
 * far the night got. Restarting reads the log and picks up from there.
 *
 *     node crew/night.mjs                 # one full night
 *     node crew/night.mjs --max-items 2   # two items only
 *     node crew/night.mjs --dry-run       # scout and gate only, no fixes
 */
import { NightLog, WorkQueue } from "./night-log.mjs";
import { acquireCrewLock, releaseCrewLock } from "./lock.mjs";
import { buildWorkQueue } from "./scout.mjs";
import { applyFix, copyIntoTree, discardWorkspace, restoreTree } from "./fixer.mjs";
import { commitAccepted, runGate } from "./gatekeeper.mjs";
import { writeReport, crossCheck } from "./scribe.mjs";

/** Parse the command line. */
function parseArgs(argv) {
  const args = { maxItems: 5, dryRun: false, skipSonar: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--max-items") args.maxItems = Number(argv[++i]);
    else if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--skip-sonar") args.skipSonar = true;
  }
  return args;
}

/**
 * The items already dealt with on a previous run.
 *
 * The log is the record of truth, so this reads the log rather than a
 * separate state file that could drift from it.
 */
function doneItems(log) {
  const done = [];
  for (const entry of log.entries()) {
    if (entry.action === "fix-applied" || entry.action === "fix-rejected" || entry.action === "fix-failed") {
      try {
        done.push(JSON.parse(entry.detail).item);
      } catch {
        // A detail that is not JSON carries no item id, so it cannot be used
        // to skip work. That is deliberate. An unreadable line must never
        // silently cause a repeat.
      }
    }
  }
  return done;
}

/** Run the night. Returns a summary of what happened. */
export async function runNight(options = {}) {
  const { maxItems = 5, dryRun = false, skipSonar = false } = options;
  const log = new NightLog();
  const queue = new WorkQueue();
  const started = new Date().toISOString();

  log.append("scribe", "night-started", `maxItems=${maxItems} dryRun=${dryRun}`);

  // Scout.
  const survey = await buildWorkQueue();
  queue.write(survey.items);
  log.append(
    "scout",
    "surveyed",
    JSON.stringify({
      items: survey.items.length,
      sonarReachable: survey.sonarReachable,
      sonarReason: survey.sonarReason,
      gate: survey.gate?.status ?? null,
      testsOk: survey.testsOk,
    }),
  );

  if (!survey.sonarReachable) {
    log.append("scout", "sonar-unreachable", survey.sonarReason ?? "unknown");
  }
  if (!survey.testsOk) {
    log.append("scout", "tests-failing", survey.testsTail);
  }

  const alreadyDone = doneItems(log);
  const remaining = survey.items.filter((item) => !alreadyDone.some((d) => d.id === item.id));
  let accepted = 0;
  let rejected = 0;
  let failed = 0;

  for (const item of remaining.slice(0, maxItems)) {
    log.append("scout", "item-selected", JSON.stringify({ item }));

    if (dryRun) {
      log.append("fixer", "fix-skipped", JSON.stringify({ item, reason: "dry run" }));
      continue;
    }

    // Fixer.
    const fix = await applyFix(item);
    if (!fix.ok) {
      log.append("fixer", "fix-failed", JSON.stringify({ item, reason: fix.reason }));
      failed += 1;
      if (fix.workspace) discardWorkspace(fix.workspace);
      continue;
    }

    log.append(
      "fixer",
      "fix-applied",
      JSON.stringify({ item, changed: fix.changed, diff: fix.diff.slice(0, 4000) }),
    );

    // Gatekeeper. The fix is copied into the real tree only for the gate to
    // look at. If the gate refuses, exactly the files the fix touched are put
    // back, so a rejected change leaves no residue in the tree.
    const fixFiles = copyIntoTree(fix.workspace);
    const gate = runGate({ skipSonar });
    if (gate.accepted) {
      accepted += 1;
      log.append(
        "gatekeeper",
        "accepted",
        JSON.stringify({
          item,
          files: fixFiles,
          tests: gate.tests.ok,
          static: gate.staticChecks.map((r) => `${r.name}:${r.ok}`),
          gate: gate.gate.verdict,
        }),
      );
      // One accepted fix is one commit, and the hash goes into the log.
      const committed = commitAccepted(fixFiles, item);
      if (typeof committed === "string") {
        log.append("gatekeeper", "committed", JSON.stringify({ item, files: fixFiles, commit: committed }));
      } else if (committed) {
        log.append("gatekeeper", "commit-failed", JSON.stringify({ item, error: committed.error }));
      }
    } else {
      rejected += 1;
      log.append(
        "gatekeeper",
        "rejected",
        JSON.stringify({
          item,
          reason: gate.tests.ok ? (gate.staticChecks.every((r) => r.ok) ? "quality gate" : "static checks") : "tests",
          tests: gate.tests.ok,
          static: gate.staticChecks.map((r) => `${r.name}:${r.ok}`),
          gate: gate.gate.verdict,
          tail: gate.tests.tail,
        }),
      );
      restoreTree(fixFiles);
    }

    discardWorkspace(fix.workspace);
  }

  // Scribe.
  const written = writeReport(log);
  const check = crossCheck(log);
  log.append("scribe", "report-written", JSON.stringify({ path: written.path, agreesWithLog: check.ok }));

  const verification = log.verify();
  const summary = {
    started,
    finished: new Date().toISOString(),
    items: survey.items.length,
    accepted,
    rejected,
    failed,
    report: written.path,
    chainVerified: verification.ok,
    chainProblem: verification.reason,
  };
  log.append("scribe", "night-finished", JSON.stringify(summary));
  return summary;
}

// Only run when this file is the entry point.
if (process.argv[1] && process.argv[1].endsWith("night.mjs")) {
  // One crew per runs directory. A second process would interleave its
  // entries into the hash chained log and break the chain.
  const lockRefused = acquireCrewLock();
  if (lockRefused) {
    console.error(lockRefused);
    process.exit(3);
  }
  process.on("exit", releaseCrewLock);

  const args = parseArgs(process.argv.slice(2));
  runNight(args)
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      process.exit(summary.chainVerified ? 0 : 1);
    })
    .catch((error) => {
      console.error(String(error?.stack ?? error));
      process.exit(2);
    });
}
