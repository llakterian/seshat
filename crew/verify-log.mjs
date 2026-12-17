#!/usr/bin/env node
/**
 * Verify the night log.
 *
 * Recomputes the hash chain and reports the first line that does not hold.
 * This is the command a reader runs to decide whether the morning report is
 * worth believing.
 *
 *     node crew/verify-log.mjs
 */
import { NightLog } from "./night-log.mjs";

const log = new NightLog();
const entries = log.entries();
const result = log.verify();

console.log(`Entries: ${entries.length}`);
console.log(`Chain verified: ${result.ok ? "yes" : "no"}`);

if (!result.ok) {
  console.log(`First problem at line ${result.index + 1}: ${result.reason}`);
  process.exit(1);
}

if (entries.length > 0) {
  console.log(`First entry: ${entries[0].timestamp} ${entries[0].role} ${entries[0].action}`);
  const last = entries[entries.length - 1];
  console.log(`Last entry:  ${last.timestamp} ${last.role} ${last.action}`);
  console.log(`Last hash:   ${last.hash}`);
}

process.exit(0);
