#!/usr/bin/env node
/**
 * The overnight run.
 *
 * One crew cycle every half hour, from now until the stop hour, all writing
 * into the same hash chained log. This is the run the morning report talks
 * about: hours of unattended operation, one log, nothing repeated.
 *
 * Each cycle gets its own Omega run id. The durable tool journal is keyed by
 * that id, so a fresh cycle executes fresh tools instead of replaying the
 * previous cycle's results, while a resume inside one cycle still replays that
 * cycle's finished work. The distinction matters: replaying is right within a
 * run and wrong across runs.
 *
 * If a cycle dies, the wrapper resumes it once from the last checkpoint before
 * starting the next cycle. That is the "progress saved with nothing repeated"
 * property holding over a whole night rather than inside one process.
 *
 *     node crew/overnight.mjs                 # run until 07:00 local time
 *     node crew/overnight.mjs --until 6       # run until 06:00
 *     node crew/overnight.mjs --cycles 4      # four cycles, whatever the clock says
 */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { RUNS_DIR } from "./night-log.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OMEGA_NIGHT = join(HERE, "omega-night.mjs");

const CYCLE_GAP_MS = 30 * 60 * 1000;

function parseArgs(argv) {
  const args = { untilHour: 7, cycles: Infinity };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--until") args.untilHour = Number(argv[++i]);
    else if (argv[i] === "--cycles") args.cycles = Number(argv[++i]);
  }
  return args;
}

/** Run one crew cycle as a child process, streaming its output into the night file. */
function runCycle(args, label) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [OMEGA_NIGHT, ...args], {
      env: { ...process.env, SESHAT_RUN_ID: label },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c) => {
      out += c;
    });
    child.stderr.on("data", (c) => {
      out += c;
    });
    child.once("exit", (code, signal) => resolve({ code, signal, out, seconds: Math.round((Date.now() - started) / 1000) }));
  });
}

function note(text) {
  mkdirSync(RUNS_DIR, { recursive: true });
  appendFileSync(join(RUNS_DIR, "overnight.log"), `${new Date().toISOString()} ${text}\n`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  note(`overnight started, until hour ${args.untilHour}, cycles ${args.cycles}`);
  let cycle = 0;

  while (cycle < args.cycles) {
    const hour = new Date().getHours();
    if (args.cycles === Infinity && hour >= args.untilHour && hour < 12) {
      note(`overnight finished at hour ${hour}`);
      break;
    }

    cycle += 1;
    const label = `seshat-night-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
    note(`cycle ${cycle} starting, run id ${label}`);

    let result = await runCycle([], label);
    note(`cycle ${cycle} exited code=${result.code} signal=${result.signal} in ${result.seconds}s`);

    // A cycle that died gets one resume from its own checkpoint before the
    // wrapper moves on. The same run id is what makes the resume the same run.
    if (result.code !== 0) {
      note(`cycle ${cycle} died, resuming once from its checkpoint`);
      const resumed = await runCycle(["--resume"], label);
      note(`cycle ${cycle} resume exited code=${resumed.code} signal=${resumed.signal} in ${resumed.seconds}s`);
      result = resumed;
    }

    if (result.out.trim()) {
      appendFileSync(join(RUNS_DIR, "overnight.log"), `${result.out.trim()}\n`);
    }

    if (cycle >= args.cycles) break;
    const hourNow = new Date().getHours();
    if (args.cycles === Infinity && hourNow >= args.untilHour && hourNow < 12) {
      note(`overnight finished at hour ${hourNow}`);
      break;
    }
    note(`sleeping ${CYCLE_GAP_MS / 60000} minutes before cycle ${cycle + 1}`);
    await new Promise((resolve) => setTimeout(resolve, CYCLE_GAP_MS));
  }

  note(`overnight wrapper done after ${cycle} cycle(s)`);
}

main().catch((error) => {
  note(`overnight wrapper failed: ${String(error?.stack ?? error).slice(0, 400)}`);
  process.exit(2);
});
