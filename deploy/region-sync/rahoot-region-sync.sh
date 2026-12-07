#!/bin/bash
# Copies each region's quiz files to the other region, read-only, every hour.
#   MY (172.24.66.243, via the 172.25.66.12 jump) -> BR /opt/rahoot2/config/remote/MY/quizz
#   BR (this host)                                  -> MY /home/sdts/config/remote/BR/quizz
# Each side is written to a temporary folder and swapped in with one rename, so the
# app never sees half a copy. Remote quizzes only show in the manager's "Other
# regions" tab; nothing is played or counted until a manager copies one.
# Installed on .23 as /usr/local/bin/rahoot-region-sync.sh, run by rahoot-region-sync.timer.
set -euo pipefail
JUMP="root@172.25.66.12"
MYKEY="/root/.ssh/id_mys243"
MY="ubuntu@172.24.66.243"
BR_CONFIG="/opt/rahoot2/config"
MY_CONFIG="/home/sdts/config"
SSH_JUMP=(ssh -i /root/.ssh/shiftsync_deploy -o BatchMode=yes -o ConnectTimeout=20 "$JUMP")
log() { echo "$(date -Is) $*"; }
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)

# ---- MY -> BR ----
tmp=$(mktemp -d "$BR_CONFIG/remote/.MY.XXXXXX" 2>/dev/null || { mkdir -p "$BR_CONFIG/remote"; mktemp -d "$BR_CONFIG/remote/.MY.XXXXXX"; })
mkdir -p "$tmp/quizz"
"${SSH_JUMP[@]}" "ssh -i $MYKEY -o BatchMode=yes -o ConnectTimeout=20 $MY 'tar -C $MY_CONFIG/quizz -czf - --exclude=\"*.bak*\" .'" | tar -xzf - -C "$tmp/quizz"
n=$(find "$tmp/quizz" -maxdepth 1 -name '*.json' | wc -l)
if [ "$n" -lt 1 ]; then log "MY->BR: no quiz files received, keeping the previous copy"; rm -rf "$tmp"; else
  echo "$now" > "$tmp/SYNCED_AT"; chmod -R a+rX "$tmp"
  rm -rf "$BR_CONFIG/remote/MY.old"; [ -d "$BR_CONFIG/remote/MY" ] && mv "$BR_CONFIG/remote/MY" "$BR_CONFIG/remote/MY.old"
  mv "$tmp" "$BR_CONFIG/remote/MY"; rm -rf "$BR_CONFIG/remote/MY.old"
  log "MY->BR: $n quizzes"
fi

# ---- BR -> MY ----
n=$(find "$BR_CONFIG/quizz" -maxdepth 1 -name '*.json' | wc -l)
tar -C "$BR_CONFIG/quizz" -czf - --exclude='*.bak*' . | "${SSH_JUMP[@]}" "ssh -i $MYKEY -o BatchMode=yes -o ConnectTimeout=20 $MY 'set -e; sudo -n mkdir -p $MY_CONFIG/remote; t=\$(sudo -n mktemp -d $MY_CONFIG/remote/.BR.XXXXXX); sudo -n mkdir -p \$t/quizz; sudo -n tar -xzf - -C \$t/quizz; echo $now | sudo -n tee \$t/SYNCED_AT >/dev/null; sudo -n chmod -R a+rX \$t; sudo -n rm -rf $MY_CONFIG/remote/BR.old; [ -d $MY_CONFIG/remote/BR ] && sudo -n mv $MY_CONFIG/remote/BR $MY_CONFIG/remote/BR.old; sudo -n mv \$t $MY_CONFIG/remote/BR; sudo -n rm -rf $MY_CONFIG/remote/BR.old'"
log "BR->MY: $n quizzes"
