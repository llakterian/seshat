# Seshat

The docs drift and quality night crew.

## What this is

Seshat is an overnight crew of software agents that keeps a small sample repository honest. Four agents take turns. Scout finds the work, Fixer asks Tirion to change the code, Gatekeeper refuses anything that fails the quality gate, and Scribe writes the run log and the morning report. Every step is recorded in a hash chained log that each role signs, so the morning report is a proof of the night rather than a claim about it. The crew works on the sample package described further down, and that package is deliberately imperfect so the gate has something real to judge.

Status: under active construction during the WeMakeDevs Night Shift hackathon, 17 to 23 December 2026. The SonarQube Cloud project is connected and its quality gate is green.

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

The sample package is docsdrift, which lives in src/docsdrift. It is a documentation drift analyzer. It parses a Python module with the ast module, compares the public API against a documentation mapping, and reports three kinds of drift: a symbol in the code that the docs do not mention, a symbol the docs mention that the code does not have, and a documented signature that no longer matches the code.

It ships with a pytest suite of 39 tests at 98 percent coverage. The package deliberately keeps some real quality debt: an eval call in the report renderer, a SQL statement built by string formatting in the store, a swallowed exception in the analyzer, and an analyze method with eight parameters. That debt is the work the night crew is there to find and fix, and the point of the sample is that the gate judges real code rather than an empty repository.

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

Run the crew:

```
make crew
```

## The quality gate

The SonarQube Cloud project is llakterian_seshat in the llakterian organization. The gate is the built in Sonar way gate with its eight conditions on new code, and it is not modified. The gate was red on the first analysis: SonarQube found three genuine security issues in the sample package, and the Fixer fixed them in the code rather than suppressing them, which turned the gate green. The GitHub Actions workflow in .github/workflows/quality-gate.yml runs the tests, the scanner and then waits on the quality gate. The same scan can be run locally with make scan.

## Licence

MIT. See the [LICENSE](LICENSE) file for the full text.
