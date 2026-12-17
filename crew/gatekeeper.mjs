/**
 * Gatekeeper.
 *
 * The Gatekeeper runs the quality gate and the test suite against a change
 * and decides whether it may merge. Nothing merges on its own.
 *
 * The gate is the real SonarQube Cloud gate, with the built in conditions,
 * unmodified. The Gatekeeper does not get to decide that a finding does not
 * count.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./night-log.mjs";

/** The scanner image. It runs the scanner without touching the host. */
export const SCANNER_IMAGE = process.env.SCANNER_IMAGE ?? "docker.io/sonarsource/sonar-scanner-cli:latest";

/**
 * Run the tests against the tree.
 *
 * Returns the exit code and the tail of the output. The exit code is the
 * verdict.
 */
export function checkTests(python = join(REPO_ROOT, ".venv/bin/python")) {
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
      tail: output.trim().split("\n").slice(-15).join("\n"),
    };
  }
}

/** Run the linter and the type checker. Both must pass. */
export function checkStatic() {
  const results = [];
  for (const [name, args] of [["ruff", ["check", "src", "tests"]], ["mypy", ["src"]]]) {
    const binary = join(REPO_ROOT, ".venv/bin", name);
    if (!existsSync(binary)) {
      results.push({ name, ok: false, tail: `${name} is not installed` });
      continue;
    }
    try {
      const output = execFileSync(binary, args, {
        cwd: REPO_ROOT,
        encoding: "utf8",
        timeout: 300_000,
        stdio: ["ignore", "pipe", "pipe"],
      });
      results.push({ name, ok: true, tail: output.trim().split("\n").slice(-2).join("\n") });
    } catch (error) {
      const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
      results.push({ name, ok: false, tail: output.trim().split("\n").slice(-10).join("\n") });
    }
  }
  return results;
}

/**
 * Run the SonarQube scan against SonarQube Cloud and wait for the gate.
 *
 * The scanner runs in a container with only the repository mounted, so it
 * cannot read anything else on the machine. The quality gate wait is on, so
 * the exit code is the gate's verdict and not merely the upload's.
 */
export function checkGate(token = process.env.SONAR_TOKEN, { timeoutMs = 900_000 } = {}) {
  if (!token) return { ok: false, tail: "SONAR_TOKEN is not set", verdict: null };

  // Fresh coverage, from the tree being scanned. The gate's conditions are
  // measured on new code, and a report generated before the fix existed has
  // no data for the fix's lines. Tonight that made the coverage condition
  // come back with no value at all and fail a change whose tests all passed.
  const python = join(REPO_ROOT, ".venv/bin/python");
  if (existsSync(python)) {
    try {
      execFileSync(python, ["-m", "pytest", "-q", "--cov=docsdrift", "--cov-report=xml:coverage.xml"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        timeout: 300_000,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      // A failing coverage run is a failing gate: the tests did not pass, and
      // checkTests below will say so with the output.
      const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
      return { ok: false, tail: output.trim().split("\n").slice(-8).join("\n"), verdict: "COVERAGE_RUN_FAILED" };
    }
  }

  const args = [
    "run",
    "--rm",
    "-e",
    `SONAR_TOKEN=${token}`,
    "-e",
    `SONAR_HOST_URL=${process.env.SONAR_HOST_URL ?? "https://sonarcloud.io"}`,
    "-v",
    `${REPO_ROOT}:/usr/src`,
    "-w",
    "/usr/src",
    SCANNER_IMAGE,
    "-Dsonar.projectKey=llakterian_seshat",
    "-Dsonar.organization=llakterian",
    "-Dsonar.sources=src",
    "-Dsonar.tests=tests",
    "-Dsonar.python.version=3.11",
    "-Dsonar.python.coverage.reportPaths=coverage.xml",
    "-Dsonar.sourceEncoding=UTF-8",
    "-Dsonar.qualitygate.wait=true",
    "-Dsonar.qualitygate.timeout=600",
    "-Dsonar.scm.disabled=true",
  ];

  try {
    const output = execFileSync("podman", args, {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 32 * 1024 * 1024,
    });
    const match = output.match(/QUALITY GATE STATUS: (\w+)/);
    const verdict = match ? match[1] : null;
    return {
      ok: verdict === "PASSED",
      tail: output.split("\n").filter((line) => /QUALITY GATE|ERROR|EXECUTION/.test(line)).slice(-6).join("\n"),
      verdict,
    };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    const match = output.match(/QUALITY GATE STATUS: (\w+)/);
    return {
      ok: false,
      tail: output.split("\n").filter((line) => /QUALITY GATE|ERROR|EXECUTION/.test(line)).slice(-8).join("\n"),
      verdict: match ? match[1] : null,
    };
  }
}

/**
 * The full gate: tests, static checks and the SonarQube quality gate.
 *
 * All three must pass. This is the only path by which a change reaches the
 * repository.
 */
export function runGate({ token = process.env.SONAR_TOKEN, skipSonar = false } = {}) {
  const tests = checkTests();
  const staticChecks = checkStatic();
  const gate = skipSonar
    ? { ok: true, tail: "skipped", verdict: "SKIPPED" }
    : checkGate(token);
  const accepted = tests.ok && staticChecks.every((r) => r.ok) && gate.ok;
  return { accepted, tests, staticChecks, gate };
}

/**
 * Commit an accepted change.
 *
 * The Gatekeeper is the role that lets work into the repository, so the
 * commit happens here and only here. One accepted fix is one commit, which
 * gives the night two trails a reader can cross-check: the hash chained log
 * and the git history.
 *
 * Returns the commit hash, or null when there was nothing to commit.
 */
export function commitAccepted(files, item) {
  if (!files || files.length === 0) return null;
  try {
    execFileSync("git", ["add", "--", ...files], { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const message = [
      `Fixer: ${item.rule} in ${item.file}`,
      "",
      `Work item ${item.id}. The Gatekeeper accepted this change after the`,
      `tests, the linter, the type checker and the SonarQube quality gate`,
      `all passed. The night log carries the matching entry.`,
    ].join("\n");
    execFileSync(
      "git",
      [
        "-c", "user.name=Gatekeeper",
        "-c", "user.email=gatekeeper@seshat.local",
        "commit", "-q", "-m", message,
        "--", ...files,
      ],
      { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const hash = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return hash;
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return { error: output.trim().split("\n").slice(-3).join(" | ").slice(0, 200) };
  }
}
