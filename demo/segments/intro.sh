#!/usr/bin/env bash
# Segment 1. The idea, in one screen.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
echo "SESHAT - the docs drift and quality night crew"
echo "WeMakeDevs Night Shift, 17 to 23 December 2026"
sleep 2
echo
sed -n '/| Role | What it owns/,/^$/p' README.md | head -8 | awk -F'|' '{printf "%-11s %s\n", $2, substr($3,1,64)}'
sleep 5
echo
echo "Four agents. Every step lands in a hash chained log that each role signs."
sleep 4
echo "The morning report is a proof of the night, not a claim about it."
sleep 1
