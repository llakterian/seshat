#!/usr/bin/env bash
# Segment 2b. The findings the gate's analyst never reported, and the fix.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
sleep 1
echo "## SonarQube Cloud, at that moment: zero open issues, zero hotspots"
curl -s -u "$SONAR_TOKEN:" \
  "https://sonarcloud.io/api/hotspots/search?projectKey=llakterian_seshat" \
  | python3 -c "import json,sys; print('open hotspots:', json.load(sys.stdin)['paging']['total'])"
sleep 4
echo
echo "## the store, as the crew found it: a module name formatted into SQL"
git show 117f31d~1:src/docsdrift/storage.py | sed -n '60,70p'
sleep 6
echo
echo "## and after: bound as a parameter"
git show 117f31d:src/docsdrift/storage.py | sed -n '58,70p'
sleep 6