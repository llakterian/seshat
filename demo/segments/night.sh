#!/usr/bin/env bash
# Segment 3. One crew pass, live and unedited: the Scout finds a stale claim,
# the Fixer drives Tirion, the Gatekeeper runs SonarQube and commits, the
# Scribe writes the report. Recorded in real time; the video plays it at 8x.
export PS1='$ '
clear
cd ~/Proj/nightshift/seshat || exit 1
echo "## one crew pass, live: scout, fixer (Tirion), gatekeeper (SonarQube), scribe"
node crew/omega-night.mjs --max-items 1 &
NIGHT_PID=$!
sleep 1
LAST=0
while kill -0 "$NIGHT_PID" 2>/dev/null; do
  COUNT=$(wc -l < runs/night-log.jsonl 2>/dev/null || echo 0)
  if [ "$COUNT" != "$LAST" ]; then
    LAST=$COUNT
    node -e "
import('./crew/night-log.mjs').then(m => {
  const es = new m.NightLog().entries();
  const e = es[es.length - 1];
  let d = '';
  try { const p = JSON.parse(e.detail); if (p.item) d = p.item.id; if (p.model) d += '  [' + p.model + ']'; if (p.commit) d += '  commit ' + p.commit; } catch {}
  console.log(e.timestamp.slice(11, 19) + '  ' + e.role.padEnd(11) + ' ' + e.action.padEnd(15) + ' ' + d);
})" 2>/dev/null
  fi
  sleep 1
done
wait "$NIGHT_PID"
sleep 2
