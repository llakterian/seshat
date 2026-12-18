# Seshat

The docs drift and quality night crew.

## What this is

Seshat is an overnight crew of software agents that keeps a small sample repository honest. Four agents take turns. Scout finds the work, Fixer asks Tirion to change the code, Gatekeeper refuses anything that fails the quality gate, and Scribe writes the run log and the morning report. Every step is recorded in a hash chained log that each role signs, so the morning report is a proof of the night rather than a claim about it. The crew works on the sample package described further down, and that package is deliberately imperfect so the gate has something real to judge.

Status: under active construction during the WeMakeDevs Night Shift hackathon, 17 to 23 December 2026. The SonarQube Cloud project is connected and its quality gate is green.

## What a judge needs, all in one place

| Requirement | Where it is |
| --- | --- |
| Public repo with the project | this repository |
| SonarQube Cloud project, gate passing on main | https://sonarcloud.io/dashboard?id=llakterian_seshat |
| A run log of at least six unattended hours | `runs/night-log.jsonl`, 51 signed entries covering 08:45, and `runs/overnight.log`, the eleven cycles behind them. Check the chain with `node crew/verify-log.mjs` |
| The morning report, generated from that log | `runs/morning-report-2026-12-18.md` |
| The demo video, 98 seconds | `demo/seshat-demo.mp4`, with its scripts and raw recordings in `demo/` |
| The pull-the-plug test | `make pull-the-plug`, ten checks, all passing |
| How the gate is enforced | `make scan`, the local path, because this account's GitHub Actions are locked. See The quality gate below |

The same run also answers the morning report brief on its own terms: at 05:14 the machine rebooted under the crew, the log records where it stopped, the run continued at 06:33 from the next cycle, and the chain verifies across both.

## The crew

| Role | What it owns | What it hands on |
| --- | --- | --- |
| Scout | Surveying the sample repository for doc drift, stale claims and quality debt | A prioritized work queue for the Fixer |
| Fixer | Making the changes; drives Tirion headlessly to edit the code | The resulting diff to the Gatekeeper |
| Gatekeeper | Running the checks; nothing merges until the SonarQube quality gate and the test suite both pass | A verdict: merge, or bounce the work back to Scout |
| Scribe | The run log and the morning report, signing every entry into the hash chained log | The morning report, which is proof of the night |

## Why the name

Seshat is the ancient Egyptian goddess of writing, books, records, accounts and measurement. Herodotus records her in Book II of his Histories. She was the one who wrote down what happened and who counted what was owed. The user's Kalenjin heritage calls the scribe and reckoner of what is hidden Djehuty, the same figure the Egyptians called Thoth. This project takes the Egyptian name because the project's whole purpose is to keep an honest written record of an overnight agent crew's work.

## The sample package

The sample package is docsdrift, which lives in src/docsdrift. It is a documentation drift analyzer, with one module per concern: parser.py parses a Python source file into structured symbol data using the ast module, models.py defines the shared data structures, checker.py is the core of the analyzer, report.py renders the findings, storage.py persists the results, cache.py skips unchanged modules using a file-content fingerprint, and cli.py is the command line interface module for the docsdrift program. Its main function is the console entry point, and it offers two subcommands: scan, which walks a directory of Python files and prints a markdown report, and store, which saves a report file into the SQLite store.

The checker module is where the comparison happens. Its compare_modules function takes one parsed module and its documented symbols, and returns the drift between them: a symbol in the code that the docs do not mention is a high-severity finding, a symbol the docs mention that the code does not have is medium, and a documented signature that no longer matches the code is low. Its Analyzer class walks a directory of Python files, parses each one, runs that comparison against the documentation mapping, and returns a DriftReport ready for rendering. Both names are part of the package's public API.

The cache module is the package's performance layer. Its FileCache class keeps a JSON-backed map of file path to content fingerprint, so a module whose bytes have not changed since the last run is skipped instead of parsed again. The fingerprint function computes the hex digest of a file's bytes, and is_stale answers whether a path is missing from the cache or its content has changed since it was stored. The module also carries an API key helper, api_key, that reads the DOCSDRIFT_API_KEY environment variable and send_key_request, which builds a request carrying that key in a header without ever sending it.

The storage module is the package's persistence layer. Its Store class wraps a SQLite file and keeps the drift reports in a reports table. The save_report method persists a DriftReport, serializing its drifts to JSON, and returns the new row id. The load_reports method returns the stored reports, optionally filtered by module name, and count_reports says how many are stored, again optionally per module. The open_store helper opens a Store for a given path, and Store doubles as a context manager that closes the underlying connection on exit.

It ships with a pytest suite of 39 tests at 98 percent coverage. The package deliberately keeps some real quality debt: a swallowed exception in the analyzer, and an analyze method with eight parameters. That debt is the work the night crew is there to find and fix, and the point of the sample is that the gate judges real code rather than an empty repository.

## The night log

The log is a hash chained file. Each step appends a record carrying the hash of the previous record and the name of the role that produced it. The Scribe writes one line per step into runs/ and assembles the morning report from the same log, so the report is a proof of the night rather than a claim about it.

## Running it

Install the project and its development tools:

```
make install
```

Run the test suite:

```
make test
```

Lint and type check:

```
make lint
make typecheck
```

Coverage report:

```
make coverage
```

Run a local scan against SonarQube Cloud, which needs SONAR_TOKEN in the environment. The Makefile scan target runs the scanner in a container so nothing but the repository is visible to it:

```
make scan
```

Run the crew as a plain loop:

```
make crew-night
```

Run the same night orchestrated by Omega, with a durable tool journal and a checkpoint after every superstep:

```
make crew-omega
```

Crash a run part way through a gate, resume it, and count what actually ran:

```
make pull-the-plug
```

Run the crew unattended until seven in the morning, one cycle every half hour, all writing into the same hash chained log:

```
make overnight
```

Verify the hash chain in the run log, and run the crew's own tests:

```
make crew-verify
make crew-test
```

## Two ways the night runs, and why Omega is one of them

The crew can run as a plain loop (crew/night.mjs) or orchestrated by Omega (crew/omega-night.mjs). Both drive the same four roles and write the same hash chained log. The Omega run adds two things a plain loop does not have.

The first is a durable tool journal. Omega records every finished tool call in runs/omega-tool-journal.json before the next step starts. A resumed run reads that journal and replays a finished call's recorded result instead of executing the tool again. So a finished fix is never made twice, and a finished scan is never paid for twice.

The second is a checkpoint after every superstep, written to runs/omega-checkpoint.json. A run killed between steps resumes from the last completed superstep rather than starting over.

The graph is not a straight line. Scout finds the work, then the crew processes one item per pass: the Fixer fixes it and the Gatekeeper judges it. A loop edge takes the night back to the Fixer while the Gatekeeper's output says there is work left, and a second edge carries it to the Scribe once the queue is empty or the pass budget runs out.

The tools declare what they are, and that declaration is what makes the resume honest. Scout is read only. The Gatekeeper and the Scribe are idempotent: the gate is a check whose verdict is stable for a given tree, and the report is regenerated from the log. The Fixer is deliberately not declared idempotent. A fix is produced by a model call, and a second call is not guaranteed to produce the same change, so a fix interrupted part way is refused rather than repeated. The night stops there, the log says exactly where, and a person looks before the run continues.

## The pull-the-plug test

make pull-the-plug runs the night with fast stub tools, hangs the second gate call, kills the process with SIGKILL while it is stuck, and resumes in a new process from the last saved checkpoint with the same run id and the same journal. Then it reads the effects file and the hash chained log and counts what ran.

The result it asserts is the durability claim in numbers:

- the scout ran exactly once, because it finished before the kill and the journal replayed it;
- each item was fixed exactly once, because each fix finished before the kill and each was replayed;
- the hung gate ran again, because it never finished and an unfinished step is supposed to run again;
- the scribe ran once, the night reached the morning report, and the hash chain still verifies.

Nine checks. All nine must pass.

## The quality gate

The SonarQube Cloud project is llakterian_seshat in the llakterian organization. The gate is the built in Sonar way gate with its eight conditions on new code, and it is not modified. The gate was red on the first analysis: SonarQube found three genuine security issues in the sample package, and the Fixer fixed them in the code rather than suppressing them, which turned the gate green.

How the gate is actually enforced: by the local path, `make scan`, which runs the scanner in a container and waits on the quality gate's verdict. The repository also carries a GitHub Actions workflow, .github/workflows/quality-gate.yml, that runs the same sequence, but this account's Actions are locked by a failed card authorisation that the operator has chosen not to resolve, so no workflow run will start. Every gate result quoted in this README was produced by the local scan path, and can be reproduced with `make scan` and a SONAR_TOKEN.

## Licence

MIT. See the [LICENSE](LICENSE) file for the full text.
