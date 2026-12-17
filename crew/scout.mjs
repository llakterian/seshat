/**
 * Scout.
 *
 * Scout finds the work. It reads the SonarQube Cloud API for the open issues
 * on the project, runs the test suite, and looks for documentation drift in
 * the sample package. It produces a ranked work queue and writes it to disk.
 *
 * Scout never changes the code. That is the Fixer's job.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./night-log.mjs";

export const SONAR_HOST = process.env.SONAR_HOST_URL ?? "https://sonarcloud.io";
export const PROJECT_KEY = "llakterian_seshat";
export const ORGANIZATION = "llakterian";

/** How much each severity counts for when the queue is ranked. */
const SEVERITY_WEIGHT = {
  BLOCKER: 100,
  CRITICAL: 80,
  MAJOR: 50,
  MINOR: 20,
  INFO: 5,
};

/**
 * Read the open issues for the project from the SonarQube Cloud API.
 *
 * The token comes from the environment, never from a file in the repository.
 * Returns an empty list rather than throwing when the API cannot be reached,
 * because Scout should not take the night down over a network blip.
 */
export async function fetchSonarIssues(token = process.env.SONAR_TOKEN) {
  if (!token) return { ok: false, reason: "no token", issues: [] };
  // resolved=false is essential. Without it the API returns issues that are
  // already closed, and the crew would spend the night fixing things that are
  // already fixed.
  const url = `${SONAR_HOST}/api/issues/search?componentKeys=${PROJECT_KEY}&resolved=false&ps=200`;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return { ok: false, reason: `http ${response.status}`, issues: [] };
    const payload = await response.json();
    return { ok: true, reason: null, issues: payload.issues ?? [], total: payload.total ?? 0 };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error).slice(0, 120), issues: [] };
  }
}

/** Read the current quality gate status from the SonarQube Cloud API. */
export async function fetchGateStatus(token = process.env.SONAR_TOKEN) {
  if (!token) return { ok: false, reason: "no token", status: null };
  const url = `${SONAR_HOST}/api/qualitygates/project_status?projectKey=${PROJECT_KEY}`;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return { ok: false, reason: `http ${response.status}`, status: null };
    const payload = await response.json();
    return { ok: true, reason: null, status: payload.projectStatus ?? null };
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error).slice(0, 120), status: null };
  }
}

/**
 * Run the test suite and report whether it passed.
 *
 * The exit code is the answer. The last lines of the output are the evidence.
 */
export function runTests(python = join(REPO_ROOT, ".venv/bin/python")) {
  try {
    const output = execFileSync(python, ["-m", "pytest", "-q"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 300_000,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, exitCode: 0, tail: output.trim().split("\n").slice(-3).join("\n") };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return {
      ok: false,
      exitCode: error.status ?? 1,
      tail: output.trim().split("\n").slice(-12).join("\n"),
    };
  }
}

/**
 * Look for documentation drift in the sample package.
 *
 * The package compares a module's public API against a documentation
 * mapping. This asks it to do the same thing about itself: every public
 * symbol in the package should be mentioned in the README. A symbol the
 * README never mentions is drift the crew can fix.
 */
export function findDocDrift() {
  const readme = join(REPO_ROOT, "README.md");
  if (!existsSync(readme)) return [];
  const text = readFileSync(readme, "utf8");
  const drift = [];
  const modules = ["models", "parser", "checker", "cache", "storage", "report", "cli"];
  for (const name of modules) {
    if (!text.includes(name)) {
      drift.push({
        id: `doc-missing-module-${name}`,
        rule: "docsdrift:module-not-mentioned",
        severity: "MINOR",
        file: "README.md",
        line: null,
        message: `The README never mentions the ${name} module.`,
        why: "A reader cannot tell from the README what the package contains.",
      });
    }
  }
  return drift;
}

/**
 * Build the ranked work queue.
 *
 * SonarQube issues come first because they are the ones the gate will fail
 * on. Drift comes after because it is real work but does not block a merge.
 */
export async function buildWorkQueue(token = process.env.SONAR_TOKEN) {
  const sonar = await fetchSonarIssues(token);
  const gate = await fetchGateStatus(token);
  const tests = runTests();

  const items = sonar.issues.map((issue) => {
    const file = (issue.component ?? "").split(":").pop();
    return {
      id: `${issue.rule}:${file}:${issue.line ?? 0}`,
      rule: issue.rule,
      severity: issue.severity,
      file,
      line: issue.line ?? null,
      message: issue.message,
      why: `SonarQube rule ${issue.rule} is open on new code and the gate will fail on it.`,
    };
  });

  items.push(...findDocDrift());

  if (!tests.ok) {
    items.unshift({
      id: "pytest:failing",
      rule: "pytest:failure",
      severity: "BLOCKER",
      file: "tests",
      line: null,
      message: "The test suite does not pass.",
      why: "Nothing may merge while the test suite is red.",
    });
  }

  items.sort((a, b) => (SEVERITY_WEIGHT[b.severity] ?? 0) - (SEVERITY_WEIGHT[a.severity] ?? 0));

  return {
    items,
    gate: gate.status,
    gateOk: gate.status?.status === "OK",
    sonarReachable: sonar.ok,
    sonarReason: sonar.reason,
    testsOk: tests.ok,
    testsTail: tests.tail,
  };
}
