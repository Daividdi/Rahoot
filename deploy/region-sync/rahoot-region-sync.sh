#!/bin/bash
# Copies each region's quiz files to the other region, read-only, every hour.
#   MY (172.24.66.243) -> BR /opt/rahoot2/config/remote/MY/quizz
#   BR (this host)     -> MY /home/sdts/config/remote/BR/quizz
# Goes through the 172.25.66.12 jump with a dedicated key (/root/.ssh/rahoot_region_sync).
# On .12 that key is pinned to from="172.25.66.23" and a forced command,
# /usr/local/bin/rahoot-region-relay (copy in this folder), which allows only
# "pull-my" and "push-br". Each side is written to a temporary folder and swapped
# in with one rename, so the app never sees half a copy.
# Installed on .23 as /usr/local/bin/rahoot-region-sync.sh, run by rahoot-region-sync.timer.
set -euo pipefail
JUMP="root@172.25.66.12"
BR_CONFIG="/opt/rahoot2/config"
RELAY=(ssh -i /root/.ssh/rahoot_region_sync -o BatchMode=yes -o ConnectTimeout=20 "$JUMP")
log() { echo "$(date -Is) $*"; }
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)

# ---- MY -> BR ----
mkdir -p "$BR_CONFIG/remote"
tmp=$(mktemp -d "$BR_CONFIG/remote/.MY.XXXXXX")
mkdir -p "$tmp/quizz"
if "${RELAY[@]}" pull-my | tar -xzf - -C "$tmp/quizz"; then :; else log "MY->BR: copy failed"; fi
n=$(find "$tmp/quizz" -maxdepth 1 -name "*.json" | wc -l)
if [ "$n" -lt 1 ]; then log "MY->BR: no quiz files received, keeping the previous copy"; rm -rf "$tmp"; else
  echo "$now" > "$tmp/SYNCED_AT"; chmod -R a+rX "$tmp"
  rm -rf "$BR_CONFIG/remote/MY.old"; [ -d "$BR_CONFIG/remote/MY" ] && mv "$BR_CONFIG/remote/MY" "$BR_CONFIG/remote/MY.old"
  mv "$tmp" "$BR_CONFIG/remote/MY"; rm -rf "$BR_CONFIG/remote/MY.old"
  log "MY->BR: $n quizzes"
fi

# ---- BR -> MY ----
n=$(tar -C "$BR_CONFIG/quizz" -czf - --exclude="*.bak*" . | "${RELAY[@]}" push-br)
log "BR->MY: $n quizzes"
