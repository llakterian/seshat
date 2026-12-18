#!/usr/bin/env bash
# Segment 7. The facts a viewer can check themselves.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
sleep 1
echo "github.com/llakterian/seshat"
sleep 3
echo
echo "The repository: public, SonarQube gate green, Sonar way unmodified."
sleep 3
echo "The log:  node crew/verify-log.mjs"
sleep 2
echo "The test: node crew/pull-the-plug.test.mjs"
sleep 2
echo "The run:  node crew/omega-night.mjs"
sleep 3