#!/usr/bin/env node
/**
 * The night, run by Omega.
 *
 * This is the same four role crew as night.mjs, but orchestrated by Omega
 * instead of by a plain loop. Omega gives the night two things night.mjs does
 * not have on its own:
 *
 *   A durable tool journal. Every tool result is written to a journal file
 *   before the next step starts. A resumed run reads the journal and does not
 *   run a finished tool again. That is what "no finished work repeated after a
 *   restart" means, and it is the thing the pull-the-plug test checks.
 *
 *   A checkpoint after every superstep. A run that is killed between steps can
 *   resume from the last checkpoint instead of starting over.
 *
 * The workflow is a graph, not a straight line. Scout finds the work. Then the
 * crew processes one item per pass: the Fixer fixes it and the Gatekeeper
 * judges it. A loop edge takes the night back to the Fixer while there is work
 * left, and a second edge carries it to the Scribe when the queue is empty.
 *
 *     node crew/omega-night.mjs                 # one full night
 *     node crew/omega-night.mjs --max-items 2   # two items only
 *     node crew/omega-night.mjs --stub          # fast tools, for testing the loop
 *     node crew/omega-night.mjs --resume        # resume a killed run
 *
 * Set SESSHAT_OMEGA_STUB=1 for the fast tools. The stub does not call Tirion or
 * SonarQube; it exists so the loop, the journal and the resume can be tested in
 * seconds rather than in the half hour a real pass takes.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  AgentWorkflowRunner,
  FileOmegaDurableTaskJournalStore,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from "@omega/core";
import { NightLog, WorkQueue, RUNS_DIR } from "./night-log.mjs";
import { acquireCrewLock, releaseCrewLock } from "./lock.mjs";
import { buildWorkQueue } from "./scout.mjs";
import { applyFix, copyIntoTree, discardWorkspace, restoreTree } from "./fixer.mjs";
import { commitAccepted, runGate } from "./gatekeeper.mjs";
import { writeReport } from "./scribe.mjs";

const STUB = process.env.SESHAT_OMEGA_STUB === "1";

/** Where the tool journal lives, one file per night. */
export const JOURNAL_PATH = join(RUNS_DIR, "omega-tool-journal.json");

/** Where the checkpoint of the current night lives. */
export const CHECKPOINT_PATH = join(RUNS_DIR, "omega-checkpoint.json");

/** The run id. It is kept the same across restarts so a resume is the same run. */
export const RUN_ID = process.env.SESHAT_RUN_ID ?? "seshat-night";

/**
 * Where every tool call is recorded, one JSON line per call.
 *
 * This is the instrument the pull-the-plug test reads. A tool that ran again
 * after a restart puts a second line here; a tool the journal reused puts
 * none. Counting the lines is how the test tells finished work from repeated
 * work.
 */
export const EFFECTS_PATH = join(RUNS_DIR, "omega-effects.jsonl");

/** Record one tool call in the effects file. */
function recordEffect(name, detail = {}) {
  mkdirSync(RUNS_DIR, { recursive: true });
  appendFileSync(EFFECTS_PATH, `${JSON.stringify({ tool: name, at: new Date().toISOString(), ...detail })}\n`);
}

/** Read every recorded tool call. */
export function readEffects() {
  if (!existsSync(EFFECTS_PATH)) return [];
  return readFileSync(EFFECTS_PATH, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** Where the pull-the-plug test puts its hang instruction. */
export const HANG_CONFIG_PATH = join(RUNS_DIR, "hang-config.json");

/**
 * Read the hang instruction, if there is one.
 *
 * The instruction can come from SESSHAT_OMEGA_HANG ("gate_one:2") or from a
 * hang-config.json file ({ tool, call }). The file form is what the test uses,
 * because loading @omega/core into a process makes spreading process.env into
 * an object literal unreliable, and a file read does not go down that path.
 */
function hangConfig() {
  const spec = process.env.SESHAT_OMEGA_HANG;
  if (spec !== undefined && spec !== "") {
    const [hangTool, hangN] = spec.split(":");
    return { tool: hangTool, call: hangN === undefined ? undefined : Number(hangN) };
  }
  if (existsSync(HANG_CONFIG_PATH)) {
    try {
      const cfg = JSON.parse(readFileSync(HANG_CONFIG_PATH, "utf8"));
      return { tool: cfg.tool, call: cfg.call };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Hold a tool call open forever, so a test can kill the run at a known point.
 *
 * The hang happens before any work and before the journal record, so the call
 * counts as unfinished and is correctly run again after a resume.
 */
async function maybeHang(name) {
  const cfg = hangConfig();
  if (cfg === null || cfg.tool !== name) return;
  if (cfg.call !== undefined) {
    // Only hang on the Nth call of this tool, so earlier calls complete. The
    // count is of completed calls, because this tool records its own effect
    // only after it returns, and a call that hangs never returns.
    const prior = readEffects().filter((e) => e.tool === name).length;
    if (prior + 1 !== cfg.call) return;
  }
  recordEffect(`${name}:about-to-hang`, { call: cfg.call ?? 1 });
  await new Promise(() => {});
}

// ---------------------------------------------------------------------------
// The tools. Each one wraps a crew role and writes to the hash chained log.
// The log is the shared state between the steps, so the Fixer and the
// Gatekeeper can agree on what happened without passing it through Omega.
// ---------------------------------------------------------------------------

/** Items already dealt with, read from the log so a restart does not repeat them. */
function doneItems(log) {
  const done = [];
  for (const entry of log.entries()) {
    if (["fix-applied", "fix-rejected", "fix-failed", "fix-skipped"].includes(entry.action)) {
      try {
        const parsed = JSON.parse(entry.detail);
        if (parsed.item) done.push(parsed.item);
      } catch {
        // An unreadable line carries no item id and cannot skip work. That is
        // deliberate: a broken line must never silently cause a repeat.
      }
    }
  }
  return done;
}

export function createTools({ log, queue, stub = STUB }) {
  const scoutSurvey = tool({
    name: "scout_survey",
    description: "Survey the repository and build the ranked work queue.",
    annotations: { readOnly: true },
    inputSchema: {},
    execute: async () => {
      await maybeHang("scout_survey");
      recordEffect("scout_survey");
      const survey = await buildWorkQueue();
      queue.write(survey.items);
      log.append(
        "scout",
        "surveyed",
        JSON.stringify({
          items: survey.items.length,
          sonarReachable: survey.sonarReachable,
          gate: survey.gate?.status ?? null,
          testsOk: survey.testsOk,
        }),
      );
      return { items: survey.items.length, gateOk: survey.gateOk, testsOk: survey.testsOk };
    },
  });

  const fixOne = tool({
    name: "fix_one",
    description: "Fix the next unfinished item in the queue.",
    // Deliberately not annotated idempotent. A fix is produced by a model
    // call, and a second call is not guaranteed to produce the same change,
    // so a fix that was interrupted part way is refused rather than repeated.
    // The night stops there and the log says exactly where. A person looks at
    // it before the run continues.
    inputSchema: {},
    execute: async () => {
      await maybeHang("fix_one");
      const done = doneItems(log);
      const item = queue.next(done);
      recordEffect("fix_one", { item: item?.id ?? null });
      if (item === null) {
        log.append("fixer", "no-work", "the queue is empty");
        return { done: true, item: null };
      }
      log.append("scout", "item-selected", JSON.stringify({ item }));
      if (stub) {
        // The stub records the item as fixed without calling Tirion, so the
        // loop and the journal can be tested quickly.
        log.append("fixer", "fix-applied", JSON.stringify({ item, changed: ["(stub)"], diff: "(stub)" }));
        return { done: false, item, files: ["(stub)"] };
      }
      const fix = await applyFix(item);
      if (!fix.ok) {
        log.append("fixer", "fix-failed", JSON.stringify({ item, reason: fix.reason, model: fix.model }));
        if (fix.workspace) discardWorkspace(fix.workspace);
        return { done: false, item, files: [], failed: fix.reason };
      }
      const files = copyIntoTree(fix.workspace);
      log.append("fixer", "fix-applied", JSON.stringify({ item, changed: files, diff: fix.diff.slice(0, 4000), model: fix.model }));
      discardWorkspace(fix.workspace);
      return { done: false, item, files };
    },
  });

  const gateOne = tool({
    name: "gate_one",
    description: "Run the quality gate against the last fix and accept or reject it.",
    // A check. The verdict is stable for a given tree, and the only tree
    // change it makes is reverting a rejected fix, which puts the tree back
    // where it was. A call that was interrupted part way may therefore run
    // again without duplicating an effect.
    annotations: { idempotent: true },
    inputSchema: {},
    execute: async () => {
      await maybeHang("gate_one");
      recordEffect("gate_one");
      const entries = log.entries();
      // Only the most recent Fixer entry is gated. If it is a no-work, a
      // failure, or there is none, there is nothing new to judge, and an older
      // fix must not be counted twice.
      const lastFixer = [...entries].reverse().find((e) => e.role === "fixer");
      const remainingNow = () => {
        const done = doneItems(log);
        return queue.read().filter((i) => !done.some((d) => d.id === i.id)).length;
      };
      if (lastFixer === undefined || lastFixer.action !== "fix-applied") {
        return { moreWork: remainingNow() > 0, outcome: "nothing-to-gate" };
      }
      const parsed = JSON.parse(lastFixer.detail);
      const item = parsed.item;
      const files = parsed.changed ?? [];
      if (stub) {
        log.append("gatekeeper", "accepted", JSON.stringify({ item, files, gate: "STUB" }));
      } else {
        const gate = runGate({});
        if (gate.accepted) {
          log.append(
            "gatekeeper",
            "accepted",
            JSON.stringify({ item, files, tests: gate.tests.ok, gate: gate.gate.verdict }),
          );
          // The Gatekeeper is the role that lets work into the repository, so
          // the commit happens here. One accepted fix is one commit, and the
          // hash goes into the log so a reader can cross-check the two trails.
          const committed = commitAccepted(files, item);
          if (typeof committed === "string") {
            log.append("gatekeeper", "committed", JSON.stringify({ item, files, commit: committed }));
          } else if (committed) {
            log.append("gatekeeper", "commit-failed", JSON.stringify({ item, error: committed.error }));
          }
        } else {
          log.append(
            "gatekeeper",
            "rejected",
            JSON.stringify({ item, files, tests: gate.tests.ok, gate: gate.gate.verdict, tail: gate.tests.tail }),
          );
          if (files.length && files[0] !== "(stub)") restoreTree(files);
        }
      }
      // Is there more work? The item just gated is already done, so this counts
      // only the items still untouched.
      const remaining = remainingNow();
      return { moreWork: remaining > 0, outcome: stub ? "stub" : "real", remaining };
    },
  });

  const scribeWrite = tool({
    name: "scribe_write",
    description: "Write the morning report from the log.",
    // Regenerates the same report from the same log, so repeating it has the
    // same effect.
    annotations: { idempotent: true },
    inputSchema: {},
    execute: async () => {
      await maybeHang("scribe_write");
      recordEffect("scribe_write");
      const written = writeReport(log);
      log.append("scribe", "report-written", JSON.stringify({ path: written.path }));
      return { report: written.path, steps: written.report.steps };
    },
  });

  return [scoutSurvey, fixOne, gateOne, scribeWrite];
}

// ---------------------------------------------------------------------------
// The workflow graph.
//
//   input -> scout -> fix -> gate -+-> fix   (loop, while there is work)
//                                  |
//                                  +-> scribe -> output   (when the queue is empty)
//
// The loop edge leaves the gate and returns to the fix while the gate's output
// says there is more work. The second edge leaves the gate for the scribe once
// the gate's output says there is none.
// ---------------------------------------------------------------------------

export function buildWorkflow(maxPasses = 50) {
  const steps = [
    inputStep(),
    toolStep("scout", "scout_survey"),
    toolStep("fix", "fix_one"),
    toolStep("gate", "gate_one"),
    toolStep("scribe", "scribe_write"),
    outputStep("final", { inputFrom: "nodes.scribe.content" }),
  ];

  const edges = [
    { id: "input-scout", source: "input", target: "scout" },
    { id: "scout-fix", source: "scout", target: "fix" },
    { id: "fix-gate", source: "fix", target: "gate" },
    // The loop edge: back to the fix while the gate says there is more work and
    // passes remain.
    //
    // The path is output.content.moreWork, not output.moreWork. A tool node's
    // output is the whole tool result, id, name, ok and content, and the tool's
    // own return value sits under content. Getting this wrong does not fail
    // loudly: the condition never matches, until never holds, and the loop
    // runs to its pass cap doing no-work passes. That is how tonight's first
    // full run spent 25 empty passes after the queue had emptied.
    {
      id: "gate-fix",
      source: "gate",
      target: "fix",
      loop: { until: { path: "output.content.moreWork", equals: false }, maxPasses },
    },
    // The exit edge is a fallback. It is taken whenever the loop edge is not:
    // either the queue is empty, or the pass budget ran out with work still
    // left. A condition here would dead-end the run when the budget ran out.
    { id: "gate-scribe", source: "gate", target: "scribe", kind: "fallback" },
    { id: "scribe-final", source: "scribe", target: "final" },
  ];

  // defineWorkflow returns { workflow, agents, tools }. The runner wants the
  // workflow itself, and the tools are registered on the runner's registry, so
  // only the workflow is taken here.
  return defineWorkflow({
    id: "seshat-night",
    name: "Seshat night crew",
    description: "The docs drift and quality night crew, orchestrated by Omega.",
    steps,
    edges,
  }).workflow;
}

// ---------------------------------------------------------------------------
// The runner, with a durable tool journal and a checkpoint saver.
// ---------------------------------------------------------------------------

/**
 * Save each checkpoint to disk before the next superstep starts.
 *
 * Only the checkpoints taken after a superstep completes are saved. Those are
 * the only resumable ones. A checkpoint for a superstep that was interrupted
 * part way has a different phase and an empty set of next nodes, and resuming
 * from it would do nothing, so it is ignored rather than allowed to overwrite
 * the last good checkpoint.
 */
export function checkpointSaver() {
  return (event) => {
    if (event.kind !== "workflow.checkpointed") return;
    if (event.checkpoint?.phase !== "after_superstep") return;
    mkdirSync(RUNS_DIR, { recursive: true });
    const tmp = `${CHECKPOINT_PATH}.tmp`;
    writeFileSync(tmp, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
    renameSync(tmp, CHECKPOINT_PATH);
  };
}

export function readCheckpoint() {
  if (!existsSync(CHECKPOINT_PATH)) return null;
  return JSON.parse(readFileSync(CHECKPOINT_PATH, "utf8"));
}

export function createRunner({ stub = STUB } = {}) {
  const log = new NightLog();
  const queue = new WorkQueue();
  const tools = new ToolRegistry();
  for (const definition of createTools({ log, queue, stub })) tools.register(definition);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry() });
  const journal = { store: new FileOmegaDurableTaskJournalStore(JOURNAL_PATH), runId: RUN_ID };
  return new AgentWorkflowRunner({ runtime, journal, onEvent: checkpointSaver() });
}

/** Run the whole night. */
export async function runNight({ maxItems = 50, stub = STUB } = {}) {
  const log = new NightLog();
  log.append("scribe", "night-started", JSON.stringify({ orchestrator: "omega", stub, maxItems }));
  const runner = createRunner({ stub });
  const workflow = buildWorkflow(maxItems);
  const result = await runner.run(workflow, { input: { maxItems } });
  return { result, log };
}

/**
 * Resume a night that was killed, from the last checkpoint.
 *
 * The loop's pass budget is part of the workflow's graph fingerprint, so the
 * graph is rebuilt with the same budget the interrupted run used. Rebuilding
 * it with a different budget would not match the checkpoint and the resume
 * would not continue.
 */
export async function resumeNight({ stub = STUB } = {}) {
  const saved = readCheckpoint();
  if (saved === null) throw new Error("no checkpoint to resume from");
  const maxItems = saved.checkpoint.state?.input?.maxItems ?? 50;
  const runner = createRunner({ stub });
  const workflow = buildWorkflow(maxItems);
  return runner.resume(workflow, { input: saved.checkpoint.state?.input ?? {} }, { checkpoint: saved.checkpoint });
}

// Only run when this file is the entry point.
if (process.argv[1] && process.argv[1].endsWith("omega-night.mjs")) {
  const args = process.argv.slice(2);
  const isResume = args.includes("--resume");
  const stubIdx = args.indexOf("--stub");
  const useStub = stubIdx !== -1 || STUB;
  let maxItems = 50;
  const mi = args.indexOf("--max-items");
  if (mi !== -1) maxItems = Number(args[mi + 1]);

  // One crew per runs directory. A second process would interleave its
  // entries into the hash chained log and break the chain.
  const lockRefused = acquireCrewLock();
  if (lockRefused) {
    console.error(lockRefused);
    process.exit(3);
  }
  process.on("exit", releaseCrewLock);

  mkdirSync(RUNS_DIR, { recursive: true });
  const started = Date.now();
  try {
    if (isResume) {
      const result = await resumeNight({ stub: useStub });
      console.log(
        JSON.stringify(
          {
            resumed: true,
            status: result.status,
            steps: result.steps?.map((s) => s.nodeId),
            stopReason: result.stopReason ?? null,
            errors: (result.steps ?? []).filter((s) => s.error).map((s) => ({ node: s.nodeId, error: s.error?.message ?? s.error })),
          },
          null,
          2,
        ),
      );
    } else {
      const { result } = await runNight({ maxItems, stub: useStub });
      const verification = new NightLog().verify();
      console.log(
        JSON.stringify(
          {
            status: result.status,
            steps: result.steps?.map((s) => s.nodeId) ?? [],
            output: result.output,
            seconds: Math.round((Date.now() - started) / 1000),
            chainVerified: verification.ok,
          },
          null,
          2,
        ),
      );
    }
  } catch (error) {
    console.error(String(error?.stack ?? error));
    process.exit(2);
  }
}
