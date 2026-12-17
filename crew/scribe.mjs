/**
 * Scribe.
 *
 * The Scribe writes one line per step into the run log and assembles the
 * morning report from that same log. It never summarises from memory. If a
 * step is not in the log, it did not happen.
 *
 * The report carries the chain verification result, so a reader can tell
 * whether the log was edited after the fact without trusting the report.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { NightLog, RUNS_DIR } from "./night-log.mjs";

/** The report file for a given run date. */
export function reportPath(date = new Date().toISOString().slice(0, 10)) {
  return join(RUNS_DIR, `morning-report-${date}.md`);
}

/**
 * Write the morning report.
 *
 * The report is generated from the log, so the numbers in it can be
 * recomputed from the log by anyone who reads it.
 */
export function writeReport(log = new NightLog(), date = new Date().toISOString().slice(0, 10)) {
  const report = log.report();
  const lines = [];

  lines.push(`# Seshat morning report, ${date}`);
  lines.push("");
  lines.push("Generated from the night log. Every number below is a count of lines in that log.");
  lines.push("");
  lines.push("## The night");
  lines.push("");
  lines.push(`- Steps recorded: ${report.steps}`);
  lines.push(`- Fixes applied: ${report.fixes_applied}`);
  lines.push(`- Fixes accepted by the Gatekeeper: ${report.fixes_accepted}`);
  lines.push(`- Fixes rejected by the Gatekeeper: ${report.fixes_rejected}`);
  lines.push(`- Chain verified: ${report.chain_verified ? "yes" : `no, ${report.chain_problem}`}`);
  lines.push("");

  lines.push("## By role");
  lines.push("");
  lines.push("| Role | Steps |");
  lines.push("| --- | --- |");
  for (const [role, count] of Object.entries(report.by_role)) {
    lines.push(`| ${role} | ${count} |`);
  }
  lines.push("");

  lines.push("## Every step");
  lines.push("");
  lines.push("| Time | Role | Action | Detail |");
  lines.push("| --- | --- | --- | --- |");
  for (const entry of report.entries) {
    const detail = String(entry.detail).replace(/\|/g, "\\|").replace(/\n/g, " ");
    lines.push(`| ${entry.timestamp} | ${entry.role} | ${entry.action} | ${detail} |`);
  }
  lines.push("");

  lines.push("## How to check this report");
  lines.push("");
  lines.push("```bash");
  lines.push("node crew/verify-log.mjs");
  lines.push("```");
  lines.push("");
  lines.push("That command recomputes the hash chain and reports the first line that does not hold.");
  lines.push("");

  const path = reportPath(date);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.join("\n"));
  return { path, report };
}

/**
 * Read the report back and check that it agrees with the log.
 *
 * A report that disagrees with the log is worse than no report, because it
 * looks like evidence. This catches that.
 */
export function crossCheck(log = new NightLog(), date = new Date().toISOString().slice(0, 10)) {
  const path = reportPath(date);
  if (!existsSync(path)) return { ok: false, reason: "the report does not exist" };
  const report = log.report();
  const text = readFileSync(path, "utf8");
  const claims = [
    [`Steps recorded: ${report.steps}`, `Steps recorded: ${report.steps}`],
    [`Fixes applied: ${report.fixes_applied}`, `Fixes applied: ${report.fixes_applied}`],
    [`Fixes accepted by the Gatekeeper: ${report.fixes_accepted}`, `Fixes accepted by the Gatekeeper: ${report.fixes_accepted}`],
  ];
  for (const [claim] of claims) {
    if (!text.includes(claim)) return { ok: false, reason: `the report does not say ${claim}` };
  }
  return { ok: true, reason: null };
}
