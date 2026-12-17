/**
 * Fixer.
 *
 * The Fixer takes one item from Scout's queue and drives Tirion headlessly
 * against it. Tirion runs in a subprocess whose environment is built from
 * scratch, so it cannot read the operator's keys, and whose working directory
 * is a copy of the repository, so a bad edit cannot damage the real tree
 * before the Gatekeeper has looked at it.
 *
 * The rule that matters: the Fixer's word is not evidence. A change is only
 * applied after the Gatekeeper has run the gate against it.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "./night-log.mjs";

/** The Tirion binary. It lives in the operator's local bin directory. */
export const TIRION = process.env.TIRION_BIN ?? join(process.env.HOME ?? "/root", ".local/bin/tirion");

/**
 * Paths the diff ignores.
 *
 * The scanner writes .scannerwork, the crew writes runs, and Python writes
 * caches. None of those is a fix, so none of them may appear in the diff or
 * be copied back into the repository.
 */
export const NOISE_PATHS = [
  ":(exclude).scannerwork",
  ":(exclude).scanner-work",
  ":(exclude)runs",
  ":(exclude).venv",
  ":(exclude)**/__pycache__/**",
  ":(exclude).pytest_cache",
  ":(exclude).ruff_cache",
  ":(exclude).mypy_cache",
  ":(exclude)coverage.xml",
  ":(exclude).coverage",
  ":(exclude)*.pyc",
];

/**
 * The models the Fixer will try, in order.
 *
 * The first is the one the operator configured. The rest are alternates on the
 * same endpoint, tried only when the provider itself refuses the request: a
 * 429, an overload, a timeout. The Fixer does not fall back when a model
 * answers but produces no change. A model that answered and decided no change
 * was needed has done its job; a second opinion is for a model that could not
 * answer at all.
 *
 * SESSHAT_FIXER_MODELS overrides the whole list, comma separated.
 */
export const FIXER_MODELS = (process.env.SESHAT_FIXER_MODELS ?? [
  "qwen/qwen4-35b-a3b",
  "poolside/laguna-xs-2.1",
  "nvidia/nemotron-3.5-super-vl-120b-a12b",
].join(","))
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

/** Whether a failed run looks like the provider refusing, rather than the model failing at the task. */
export function isProviderFailure(reason) {
  return /429|Too Many Requests|overload|Overloaded|temporarily|timeout|ETIMEDOUT|ECONNRESET|503|502|529/i.test(reason);
}

/**
 * The environment Tirion gets.
 *
 * Only what it needs to run and to reach the model. The operator's other
 * secrets are not passed on.
 */
export function fixerEnvironment(extra = {}) {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    LANG: process.env.LANG ?? "C.UTF-8",
    // The model endpoint and its key. Nothing else from the operator's shell.
    ...(process.env.NVIDIA_API_KEY ? { NVIDIA_API_KEY: process.env.NVIDIA_API_KEY } : {}),
    ...(process.env.TIRION_NIM_KEY ? { TIRION_NIM_KEY: process.env.TIRION_NIM_KEY } : {}),
    ...extra,
  };
}

/**
 * The prompt for Tirion.
 *
 * It names one rule, one file and one line, and it forbids the two shortcuts
 * that would make the night's log a lie: suppressing the rule and weakening
 * the gate.
 */
export function buildPrompt(item) {
  const sonar = item.rule.startsWith("python:") || item.rule.startsWith("text:") || item.rule.startsWith("web:");
  const source = sonar
    ? "SonarQube Cloud reported this issue."
    : item.rule.startsWith("seshat:")
      ? "The Scout's own security scan of the package found this. The quality gate's analyzer did not flag it, so fixing it will not change the gate's verdict, but it is a real finding all the same."
      : "The Scout found this while comparing the documentation to the code.";
  return [
    `You are the Fixer agent for the Seshat project. Work only inside the current directory.`,
    ``,
    `${source} Fix that one issue, by changing the code or the documentation.`,
    ``,
    `Rule key: ${item.rule}`,
    `Severity: ${item.severity}`,
    `File: ${item.file}`,
    `Line: ${item.line ?? "unknown"}`,
    `Message: ${item.message}`,
    ``,
    `Rules for this fix.`,
    `- Change the code so the issue is genuinely gone. Fix the cause, not the symptom.`,
    `- Do not add sonar.issue.ignore properties, do not add noqa or nosec comments, and do not change sonar-project.properties to hide the issue.`,
    `- Do not weaken or change the quality gate.`,
    `- Do not weaken or delete a test to make a check pass.`,
    `- Keep the public behaviour of the package the same unless the issue is about that behaviour.`,
    `- Run the test suite, the linter and the type checker before you finish. All three must pass.`,
    ``,
    `When you are done, report in one line per file what you changed.`,
  ].join("\n");
}

/**
 * Run Tirion once, in the workspace, against one prompt, on one model.
 *
 * Returns { ok, stdout, reason }. A provider refusal lands here as a failure
 * with the provider's own words in the reason, which is what the model loop
 * in applyFix inspects.
 */
function runTirionOnce(workspace, prompt, model, timeoutMs) {
  const args = [
    "--prompt",
    prompt,
    "--prompt-permission-mode",
    "allow-and-record",
    "--allow-tool",
    "*",
    "--access",
    "workspace",
    "--format",
    "result-json",
    "--quiet",
    "--no-memory-auto-save",
  ];
  // Only pass the override when the model is not the one the operator's
  // configuration already selects, so the primary run looks like any other
  // tirion run.
  if (model) args.push("--build-base-model", model);
  try {
    const stdout = execFileSync(TIRION, args, {
      cwd: workspace,
      encoding: "utf8",
      timeout: timeoutMs,
      env: fixerEnvironment(),
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 32 * 1024 * 1024,
    });
    return { ok: true, stdout, reason: null };
  } catch (error) {
    const output = `${error.stderr ?? ""}${error.stdout ?? ""}`;
    return {
      ok: false,
      stdout: "",
      reason: `tirion exited ${error.status ?? "?"}: ${output.trim().split("\n").slice(-6).join(" | ")}`,
    };
  }
}

/**
 * Run Tirion against one item in a throwaway copy of the repository, trying
 * each model in turn until one of them answers.
 *
 * A fresh workspace is used for every model, so a half finished attempt by one
 * model can never mix with the next model's work. A provider refusal (a 429,
 * an overload, a timeout) moves on to the next model. A model that answered
 * and made no change does not get a second opinion: that is a decision, not a
 * failure to answer, and the honest result is that no change was made.
 *
 * Nothing is copied back into the real repository here. That is the
 * Gatekeeper's call, and only after the gate has passed.
 */
export async function applyFix(item, { timeoutMs = 1_500_000, models = FIXER_MODELS } = {}) {
  if (!existsSync(TIRION)) {
    return { ok: false, reason: `tirion not found at ${TIRION}`, changed: [], diff: "" };
  }

  const prompt = buildPrompt(item);
  let lastReason = "no model was tried";

  for (const model of models) {
    const workspace = mkdtempSync(join(tmpdir(), "seshat-fixer-"));
    try {
      // A copy of the tree, so the fix is made in isolation. The .git
      // directory is not copied, so the workspace gets its own repository with
      // a baseline commit. Without that baseline, "what did the fix change"
      // has nothing to compare against and the answer is always no.
      cpSync(REPO_ROOT, workspace, {
        recursive: true,
        filter: (src) =>
          !src.includes("/.git/") &&
          !src.endsWith("/.git") &&
          !src.includes("/.venv/") &&
          !src.includes("/__pycache__/") &&
          !src.includes("/runs/"),
      });
      initWorkspace(workspace);

      const run = runTirionOnce(workspace, prompt, model, timeoutMs);
      if (!run.ok) {
        lastReason = run.reason;
        if (isProviderFailure(run.reason)) {
          // The provider refused this model. Throw the workspace away and let
          // the next model try.
          discardWorkspace(workspace);
          continue;
        }
        // The model answered and something else went wrong. That is not a
        // reason to try another model.
        return { ok: false, reason: run.reason, changed: [], diff: "", workspace, model };
      }

      // What did the fix actually change? The whole tree is in scope, because
      // a doc drift fix changes README.md and a Sonar fix changes src. The
      // noise paths are excluded so the diff never reports the scanner cache
      // or the run log.
      let diff = "";
      let changed = [];
      try {
        execFileSync("git", ["-C", workspace, "add", "-A"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
        diff = execFileSync("git", ["-C", workspace, "diff", "--cached", "--stat", ...NOISE_PATHS], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
        changed = changedFiles(workspace);
      } catch (error) {
        diff = `diff failed: ${String(error?.message ?? error).slice(0, 120)}`;
      }

      if (changed.length === 0) {
        return {
          ok: false,
          reason: "tirion made no change to any tracked file",
          changed: [],
          diff,
          workspace,
          stdout: run.stdout,
          model,
        };
      }

      return { ok: true, reason: null, changed, diff, workspace, stdout: run.stdout, model };
    } catch (error) {
      // A workspace that could not even be prepared is thrown away and the
      // next model gets a turn.
      lastReason = `workspace failed: ${String(error?.message ?? error).slice(0, 160)}`;
      discardWorkspace(workspace);
      continue;
    }
  }

  return { ok: false, reason: `every model failed, last reason: ${lastReason}`, changed: [], diff: "" };
}

/**
 * Give the workspace its own git repository with a baseline commit.
 *
 * The real .git is not copied, so without this the workspace has no repository
 * and every diff call fails. The baseline commit is what "what did the fix
 * change" is measured against.
 */
export function initWorkspace(workspace) {
  const git = (args) =>
    execFileSync("git", ["-C", workspace, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Seshat Fixer",
        GIT_AUTHOR_EMAIL: "fixer@seshat.local",
        GIT_COMMITTER_NAME: "Seshat Fixer",
        GIT_COMMITTER_EMAIL: "fixer@seshat.local",
      },
    });
  git(["init", "-q"]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "baseline before the fix"]);
}

/**
 * The files the fix changed, compared against the baseline commit.
 *
 * The noise paths are excluded so the scanner cache and the run log never
 * appear as a fix.
 */
export function changedFiles(workspace) {
  try {
    return execFileSync("git", ["-C", workspace, "diff", "--cached", "--name-only", ...NOISE_PATHS], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Copy a fixed workspace back into the repository, but only the files that
 * changed. The Gatekeeper calls this, and only after the gate has passed.
 */
export function commitFix(workspace) {
  const files = changedFiles(workspace);
  for (const file of files) {
    cpSync(join(workspace, file), join(REPO_ROOT, file));
  }
  return files;
}

/** Throw a workspace away. */
export function discardWorkspace(workspace) {
  if (workspace && existsSync(workspace)) rmSync(workspace, { recursive: true, force: true });
}

/**
 * Copy the changed files from a fixed workspace into the real tree.
 *
 * Returns the list of files copied, so a later rejection can put exactly those
 * files back. Nothing is copied that the fix did not change.
 */
export function copyIntoTree(workspace) {
  const files = changedFiles(workspace);
  for (const file of files) {
    cpSync(join(workspace, file), join(REPO_ROOT, file));
  }
  return files;
}

/**
 * Put the tree back the way it was after a rejected change.
 *
 * A file that existed before is restored from HEAD. A file the fix created
 * did not exist before, so restoring it means deleting it. Both cases are
 * needed for "rejected leaves no residue" to be true.
 */
export function restoreTree(files) {
  for (const file of files) {
    if (existsInHead(file)) {
      execFileSync("git", ["checkout", "--", file], { cwd: REPO_ROOT, encoding: "utf8" });
    } else {
      rmSync(join(REPO_ROOT, file), { force: true });
    }
  }
}

/** Whether a path exists in HEAD. */
export function existsInHead(file) {
  try {
    execFileSync("git", ["cat-file", "-e", `HEAD:${file}`], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return true;
  } catch {
    return false;
  }
}
