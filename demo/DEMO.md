# The demo video, three minutes

Recorded after the overnight run. Every claim in it must be shown on
screen, not asserted. Nothing is scripted ahead of the recording except
this outline.

## Shot list

### 0:00 to 0:30. The idea

The repository on screen: `github.com/llakterian/seshat`. One sentence: an
overnight crew keeps a small sample repository honest, and the morning
report is a proof of the night rather than a claim about it, because every
step is in a hash chained log. Show the crew table from the README.

### 0:30 to 1:30. The crew at work

Terminal one: a live tail of `runs/night-log.jsonl`. Point at one line per
role as it appears: the Scout's survey, the Fixer's fix-applied, the
Gatekeeper's accepted, the Scribe's report-written.

Terminal two, when the Fixer's line appears: the Tirion headless call in
the Fixer's workspace, and then `git log` showing the commit the
Gatekeeper made for that fix. Two trails, the log and the git history,
naming the same item.

Terminal three: the SonarQube Cloud dashboard showing the quality gate
green, and the three findings the Fixer closed on Day 1.

### 1:30 to 2:30. The pull-the-plug moment

Run `make pull-the-plug` live. It takes under a minute. The output says
what happened: the child was killed with SIGKILL while the second gate was
stuck, the resume picked up from the last checkpoint, and the counts prove
what ran.

The line to say over it: the scout ran once, each item was fixed exactly
once, the hung gate ran again because it never finished, and the hash
chain still verifies. Nine checks, all nine pass.

Then `node crew/verify-log.mjs` on its own, to show the chain check is a
thing a reader runs, not a claim in the report.

### 2:30 to 3:00. The morning report

Open `runs/morning-report-<date>.md`. Show that every number in it is a
count of lines in the log, and that the report says how to check it. Close
on the overnight run's log: the hours, the restart, the work.

## The one story that carries the video

On the night of 17 to 18 December the Scout's own scan found an f-string
building a WHERE clause in the sample's store, and a call to eval in its
renderer. The analyzer had reported zero open issues and zero hotspots for
that repository. Both findings were real, the Fixer fixed them, the
Gatekeeper kept the gate green through the fixes, and each fix is one
commit with a matching line in the hash chained log.

That is the whole thesis in one minute of screen time: a crew whose work
does not depend on one tool's opinion, and whose record you can check.

## What must be true before recording

- The overnight run has finished, so there is a real morning report with
  real numbers.
- The log from the overnight run verifies.
- `make pull-the-plug` passes, on camera, in under a minute.
- The SonarQube gate is green at recording time.

## Tools shown

- Tirion: the Fixer's headless runs, and the Day 1 session where it closed
  the three Sonar findings.
- Omega: the workflow graph, the durable tool journal, and the resumed run
  after the kill.
- SonarQube: the gate, the findings, the green status.
