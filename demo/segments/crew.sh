#!/usr/bin/env bash
# Segment 2. The crew's evidence: the chain, the commits, a live Tirion call,
# and the gate straight from SonarQube Cloud.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
echo "## the hash chain, recomputed right now"
node crew/verify-log.mjs
sleep 3
echo
echo "## what the crew committed: one accepted fix, one commit"
git log --author=Gatekeeper --oneline
sleep 3
echo
echo "## the two security findings it found and fixed while the analyzer slept"
git log --oneline | grep -E "seshat:(eval|sql)"
sleep 3
echo
echo "## a live call to Tirion, the engine the Fixer drives"
~/.local/bin/tirion --prompt "Reply with exactly: TIRION_OK" --quiet 2>/dev/null | tail -1
sleep 3
echo
echo "## the quality gate, straight from SonarQube Cloud"
curl -s -u "$SONAR_TOKEN:" \
  "https://sonarcloud.io/api/qualitygates/project_status?projectKey=llakterian_seshat" \
  | python3 -c "import json,sys; print('quality gate:', json.load(sys.stdin)['projectStatus']['status'])"
sleep 4
