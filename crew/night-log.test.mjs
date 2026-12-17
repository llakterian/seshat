/**
 * Tests for the night log and the work queue.
 *
 * The log makes a strong claim: that a reader can tell whether a line was
 * edited after the fact. These tests prove the claim by editing a line and
 * checking that the verifier notices.
 *
 *     node --test crew/night-log.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NightLog, WorkQueue } from "./night-log.mjs";

function tempLog() {
  const dir = mkdtempSync(join(tmpdir(), "seshat-log-"));
  return new NightLog(join(dir, "night-log.jsonl"));
}

test("an empty log verifies", () => {
  const log = tempLog();
  const result = log.verify();
  assert.equal(result.ok, true);
});

test("appending entries keeps the chain valid", () => {
  const log = tempLog();
  log.append("scout", "surveyed", "one issue");
  log.append("fixer", "fix-applied", "changed a file");
  log.append("gatekeeper", "accepted", "gate passed");
  const result = log.verify();
  assert.equal(result.ok, true);
  assert.equal(log.entries().length, 3);
});

test("editing an earlier line breaks the chain", () => {
  const log = tempLog();
  log.append("scout", "surveyed", "one issue");
  log.append("fixer", "fix-applied", "changed a file");
  log.append("gatekeeper", "accepted", "gate passed");

  // Edit the detail of the first line, keeping the line valid JSON.
  const lines = readFileSync(log.path, "utf8").split("\n").filter(Boolean);
  const first = JSON.parse(lines[0]);
  first.detail = "one issue, edited after the fact";
  lines[0] = JSON.stringify(first);
  writeFileSync(log.path, lines.join("\n") + "\n");

  const result = log.verify();
  assert.equal(result.ok, false);
  assert.equal(result.reason, "hash mismatch");
});

test("removing a line breaks the chain", () => {
  const log = tempLog();
  log.append("scout", "surveyed", "one issue");
  log.append("fixer", "fix-applied", "changed a file");
  log.append("gatekeeper", "accepted", "gate passed");

  const lines = readFileSync(log.path, "utf8").split("\n").filter(Boolean);
  lines.splice(1, 1);
  writeFileSync(log.path, lines.join("\n") + "\n");

  const result = log.verify();
  assert.equal(result.ok, false);
});

test("an unknown role is refused", () => {
  const log = tempLog();
  assert.throws(() => log.append("scout2", "surveyed", "x"), /unknown role/);
});

test("the work queue survives being read back", () => {
  const dir = mkdtempSync(join(tmpdir(), "seshat-queue-"));
  const queue = new WorkQueue(join(dir, "work-queue.json"));
  queue.write([{ id: "a" }, { id: "b" }]);
  const read = new WorkQueue(join(dir, "work-queue.json"));
  assert.equal(read.read().length, 2);
  assert.equal(read.next([]).id, "a");
  assert.equal(read.next([{ id: "a" }]).id, "b");
  assert.equal(read.next([{ id: "a" }, { id: "b" }]), null);
});

test("the report agrees with the log", async () => {
  const { writeReport, crossCheck } = await import("./scribe.mjs");
  const log = tempLog();
  log.append("scout", "surveyed", "one issue");
  log.append("fixer", "fix-applied", "changed a file");
  log.append("gatekeeper", "accepted", "gate passed");
  const report = log.report();
  assert.equal(report.steps, 3);
  assert.equal(report.fixes_applied, 1);
  assert.equal(report.fixes_accepted, 1);
  assert.equal(report.chain_verified, true);
});
