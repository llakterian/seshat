# Seshat

The docs drift and quality night crew.

## What this is

Seshat is an overnight crew of software agents that keeps a small sample repository honest. Four agents take turns. Scout finds the work, Fixer asks Tirion to change the code, Gatekeeper refuses anything that fails the quality gate, and Scribe writes the run log and the morning report. Every step is recorded in a hash chained log that each role signs, so the morning report is a proof of the night rather than a claim about it.

Status: under active construction during the WeMakeDevs Night Shift hackathon, 17 to 23 December 2026.

## The crew

| Role | What it owns | What it hands on |
| --- | --- | --- |
| Scout | Surveying the sample repository for doc drift, stale claims and quality debt | A prioritized work queue for the Fixer |
| Fixer | Making the changes; drives Tirion headlessly to edit the code | The resulting diff to the Gatekeeper |
| Gatekeeper | Running the checks; nothing merges until the SonarQube quality gate and the test suite both pass | A verdict: merge, or bounce the work back to Scout |
| Scribe | The run log and the morning report, signing every entry into the hash chained log | The morning report, which is proof of the night |

## Why the name

Seshat is the ancient Egyptian goddess of writing, books, records, accounts and measurement. Herodotus records her in Book II of his Histories. She was the one who wrote down what happened and who counted what was owed. The user's Kalenjin heritage calls the scribe and reckoner of what is hidden Djehuty, the same figure the Egyptians called Thoth. This project takes the Egyptian name because the project's whole purpose is to keep an honest written record of an overnight agent crew's work.

## The night log

Every action taken by the crew is appended to a log where each entry carries the hash of the entry before it, and each role signs its entries. Because the chain is hash linked, altering or dropping any earlier entry breaks every link after it. The morning report is generated from that chain, so it is a proof of the night rather than a claim about it.

## Running it

Install the project and its development tools:

```
pip install -e ".[dev]"
```

Run the test suite:

```
pytest
```

Run the SonarQube scanner (the token is read from the environment):

```
SONAR_TOKEN=<your token> sonar-scanner
```

## Licence

MIT. See the [LICENSE](LICENSE) file for the full text.
