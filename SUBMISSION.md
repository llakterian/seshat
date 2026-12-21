# Night Shift submission, filed

**Submitted 21 December 2026, 10:11 PM IST** through
https://www.wemakedevs.org/hackathons/nightshift/submit. The confirmation
page showed FILED BY Lakterian Sambu @llakterian, with Edit project and
Withdraw project available until the deadline of 23 December, 11:59 PM IST.

The submission included all ten answers: the project details, the Best tier
for how the two tools work together, the morning report link, and both
feedback answers. The social post links were left empty because no posts were
made. Nothing is left to paste.

## What was sent

## The submission

**Project name:** Seshat, the docs drift and quality night crew.

**What the agents do:** an overnight crew of four agents keeps a small
sample repository honest. Scout reads SonarQube Cloud and the test suite and
builds a ranked work queue; Fixer drives Tirion headlessly to make one
change at a time; Gatekeeper runs the real quality gate with fresh coverage
and commits only what passes; Scribe writes a hash chained log where every
entry is signed by its role, and generates the morning report from that log
rather than from memory.

**GitHub repository (public):**
https://github.com/llakterian/seshat

**SonarQube Cloud project (gate passing on main):**
https://sonarcloud.io/dashboard?id=llakterian_seshat

**Six hour run log:**
`runs/night-log.jsonl`, the hash chained log: 51 entries by role across
08:45, and `runs/overnight.log`, the wrapper's own record of eleven cycles
from 21:02 to 07:25 EAT. The chain recomputes with `node crew/verify-log.mjs`.
The run crossed a machine reboot at 05:14 and the log records exactly where
it stopped and where it picked up.

**Morning report:** `runs/morning-report-2026-12-18.md`, generated from that
log. Every number in it is a count of lines in the log.

**Demo video (98 seconds):** `demo/seshat-demo.mp4`, in the repository, with
its scripts and raw terminal recordings under `demo/`. It shows Tirion
building the fixes, the crew at work, the two security findings the
analyzer reported nothing on, the pull-the-plug test live, and the morning
report.

**Pull-the-plug test:** `make pull-the-plug`. A child runs the night with
the first gate hanging, is killed with SIGKILL while stuck, and the parent
resumes from the last checkpoint with the same run id and journal. Ten
checks: the scout once, each item fixed exactly once, the hung gate run
again because it never finished, the chain verified. All ten pass.

**How the two tools work together:** the Omega workflow is the orchestration
and the progress is saved in Omega's durable tool journal; Tirion is the
engine the Fixer drives headlessly for every change; SonarQube is the gate
the Gatekeeper runs, and nothing merges until it passes. The crew found two
real findings, an f-string building a WHERE clause and an eval, that Sonar's
own analyzer reported nothing on, and fixed both with the gate green.

## Social media, drafted

Tag: X @SonarSource, @FutureAGI_, @WeMakeDevs. LinkedIn: Sonar, Future AGI,
WeMakeDevs. Post before the deadline and add both links to the form.

**X (single post):**

> Spent the night building Seshat, a four-agent crew that keeps a repo honest
> while you sleep. Tirion writes the fixes, Omega runs the crew and resumes
> after a crash, Sonar is the gate. The crew found an SQL injection our own
> analyzer said nothing about. @SonarSource @FutureAGI_ @WeMakeDevs

**LinkedIn:**

> Night Shift, 48 hours in. Our crew runs on Omega, drives Tirion for every
> code change, and nothing merges until the SonarQube gate passes.
>
> Two things I did not expect. The gate rejected our first security fix on a
> stale coverage report, and the crew now generates fresh coverage before it
> scans. And the Scout found an SQL injection and an eval call that Sonar's
> analyzer reported nothing on, and fixed both with the gate green.
>
> The log is hash chained and role signed, so the morning report is a proof of
> the night rather than a claim about it. Eleven cycles overnight, one machine
> reboot at 05:14, and the chain still verifies.
>
> @SonarSource @FutureAGI @WeMakeDevs

## Before submitting, check

- [ ] The repository is public and the README explains the agents and how to run them.
- [ ] `make scan` is green on main, and the README's evidence table is current.
- [ ] `node crew/verify-log.mjs` reports the chain verified.
- [ ] `make pull-the-plug` reports ten of ten.
- [ ] The video link works.
- [ ] Both social posts are up, and their links are in the form.