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
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
 * Scan the package for security debt of a kind worth a human's attention.
 *
 * SonarQube is the gate, but a gate is not the whole picture: tonight the
 * analyzer reported nothing for a store that builds SQL by string
 * interpolation, which is an injection waiting for a caller. These checks are
 * deliberately narrow so they do not cry wolf: an f-string handed to execute
 * that also names a statement, and a call to eval or exec.
 */
export function findSecurityDebt() {
  const items = [];
  const srcDir = join(REPO_ROOT, "src", "docsdrift");
  if (!existsSync(srcDir)) return items;
  let files = [];
  try {
    files = readdirSync(srcDir).filter((f) => f.endsWith(".py")).sort();
  } catch {
    return items;
  }
  for (const file of files) {
    const path = join("src", "docsdrift", file);
    let text = "";
    try {
      text = readFileSync(join(srcDir, file), "utf8");
    } catch {
      continue;
    }
    const lines = text.split("\n");
    // One item per rule per file, not one per hit. The Fixer fixes one item
    // and a file's sites of the same mistake get fixed in the same edit, so
    // splitting them would only queue no-op work behind the first fix.
    const hits = { "seshat:sql-fstring": [], "seshat:eval-use": [] };
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      // Two patterns rather than one class of "not any quote", because SQL
      // inside a double quoted f-string contains single quotes all the time:
      // f"VALUES ('{name}', ?)". The body may hold anything except the
      // delimiter that opened it.
      const fDouble = /f"[^"]*\{[^}]*\}[^"]*"/.test(line);
      const fSingle = /f'[^']*\{[^}]*\}[^']*'/.test(line);
      if ((fDouble || fSingle) && /\b(select|insert|update|delete|where|values)\b/i.test(line)) {
        hits["seshat:sql-fstring"].push(i + 1);
      }
      if (/(^|[^.\w])eval\(/.test(line) && !/^\s*#/.test(line)) {
        hits["seshat:eval-use"].push(i + 1);
      }
    }
    if (hits["seshat:sql-fstring"].length > 0) {
      items.push({
        id: `sec-sql-fstring-${file}`,
        rule: "seshat:sql-fstring",
        severity: "CRITICAL",
        file: path,
        line: hits["seshat:sql-fstring"][0],
        message: `SQL is built by string interpolation on ${hits["seshat:sql-fstring"].length === 1 ? "line" : "lines"} ${hits["seshat:sql-fstring"].join(", ")}. A value that reaches the string changes the statement. Use parameterized queries throughout.`,
        why: "The Gatekeeper's analyzer did not flag this, and a store that interpolates into SQL is an injection waiting for a caller.",
      });
    }
    if (hits["seshat:eval-use"].length > 0) {
      items.push({
        id: `sec-eval-${file}`,
        rule: "seshat:eval-use",
        severity: "CRITICAL",
        file: path,
        line: hits["seshat:eval-use"][0],
        message: `eval runs whatever string reaches it as code, on ${hits["seshat:eval-use"].length === 1 ? "line" : "lines"} ${hits["seshat:eval-use"].join(", ")}. Replace it with a parser or a fixed lookup.`,
        why: "The Gatekeeper's analyzer did not flag this. eval is code execution fed by data.",
      });
    }
  }
  return items;
}

/**
 * Check the README's factual claims against the code they describe.
 *
 * The sample is a documentation drift analyzer, so the crew holds it to the
 * standard it enforces. Tonight's case: the README said the package "keeps
 * some real quality debt: an eval call ... a SQL statement built by string
 * formatting", and the crew fixed both. A claim that debt still exists, after
 * the debt is gone, is drift of the plainest kind.
 *
 * One item per claim that no longer holds. The claims live in one sentence of
 * the README, so the Fixer's first fix rewrites that sentence and the rest
 * follow.
 */
export function findStaleClaims() {
  const items = [];
  const readme = join(REPO_ROOT, "README.md");
  if (!existsSync(readme)) return items;
  const text = readFileSync(readme, "utf8");

  const claims = [
    {
      phrase: "an eval call in the report renderer",
      evidence: () => existsSync(join(REPO_ROOT, "src", "docsdrift", "report.py")) &&
        /(^|[^.\w])eval\(/.test(readFileSync(join(REPO_ROOT, "src", "docsdrift", "report.py"), "utf8")),
      stillThere: "eval( still appears in src/docsdrift/report.py",
    },
    {
      phrase: "a SQL statement built by string formatting in the store",
      evidence: () => {
        const p = join(REPO_ROOT, "src", "docsdrift", "storage.py");
        if (!existsSync(p)) return false;
        const lines = readFileSync(p, "utf8").split("\n");
        return lines.some((l) => /f["'][^"]*\{[^}]*\}[^"]*["']/.test(l) && /\b(select|insert|update|delete|where|values)\b/i.test(l));
      },
      stillThere: "an interpolated f-string still builds SQL in src/docsdrift/storage.py",
    },
  ];

  for (const claim of claims) {
    if (!text.includes(claim.phrase)) continue;
    let still = false;
    try {
      still = claim.evidence();
    } catch {
      continue;
    }
    if (still) continue;
    items.push({
      id: `doc-stale-claim-${claims.indexOf(claim)}`,
      rule: "docsdrift:stale-claim",
      severity: "MAJOR",
      file: "README.md",
      line: text.slice(0, text.indexOf(claim.phrase)).split("\n").length,
      message: `The README still says the package keeps this debt, but the code no longer has it. Update the claim to match the code. (Verified: not ${claim.stillThere}.)`,
      why: "A reader who trusts this sentence will go looking for debt that the crew already fixed.",
    });
  }
  // Both debt claims sit in the same sentence of the README, so one rewrite
  // fixes them together. Two items here would only queue a no-op behind the
  // first fix.
  const seen = new Set();
  return items.filter((item) => (seen.has(item.rule + item.file + item.line) ? false : (seen.add(item.rule + item.file + item.line), true)));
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

  items.push(...findSecurityDebt());
  items.push(...findStaleClaims());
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
