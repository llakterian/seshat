#!/usr/bin/env bash
# Segment 5. The morning report, and the night that survived a reboot.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
sleep 1
REPORT=$(ls -t runs/morning-report-*.md | head -1)
echo "## ${REPORT}"
sleep 1
head -12 "$REPORT"
sleep 5
echo
echo "## the same night, step by step, from the log"
sleep 1
sed -n '/## Every step/,/^$/p' "$REPORT" | tail -n +2 | head -9
sleep 5
echo
echo "## the overnight run: seven cycles, the machine rebooted, the run continued"
sleep 1
grep -E "overnight started|cycle [0-9]+ exited|overnight finished" runs/overnight.log | head -14
sleep 5
echo
node crew/verify-log.mjs
sleep 4