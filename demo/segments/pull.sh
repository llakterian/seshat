#!/usr/bin/env bash
# Segment 4. The pull-the-plug moment, live: crash a run mid-gate, resume it,
# and count what ran.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
make pull-the-plug
sleep 3
