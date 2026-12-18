#!/usr/bin/env bash
# Build-time ledger. Exists because "how many hours has this taken" had no answer on two prior
# projects, and the one project that tracked it by hand started the ledger months late — the
# pre-squash history was unrecoverable estimates. Automating it on day one is the whole point.
#
# Writes event,timestamp,session_id rows to .claude/sessions.csv and commits them to a dedicated
# `worklog` branch using git plumbing, so the working tree, index and current branch are never
# touched. Every commit is then pushed to origin in the background, and session start restores
# from origin/worklog, so the ledger survives a cloud container being reclaimed.
#
# Three things the first version got wrong, found in HealthExec:
#  - It read $CLAUDE_SESSION_ID, which Claude Code never sets. The session id arrives as JSON on
#    the hook's stdin, so every row said `unknown` and sessions could not be told apart.
#  - It never pushed `worklog`. In a cloud session the branch lived only in the container, so the
#    whole ledger vanished when the container was reclaimed.
#  - It only counted start→end pairs. Cloud sessions rarely fire SessionEnd, so almost nothing
#    paired up and reported hours were near zero. Now every turn logs `prompt` and `stop`, and the
#    report sums the gaps between consecutive events instead of relying on an `end` row.
#
# A hook must never block work: every failure path exits 0, and the push runs detached.
#
# Usage: session-log.sh start|prompt|stop|end|report

set -uo pipefail

EVENT="${1:-}"
BRANCH="worklog"
REF="refs/heads/$BRANCH"
REMOTE_REF="refs/remotes/origin/$BRANCH"
FILE=".claude/sessions.csv"
HEADER="event,timestamp,session_id"
NULL_SHA="0000000000000000000000000000000000000000"
# A gap longer than this between two events of one session is idle time, not work: the user
# walked away, or the container sat unreclaimed. 30 minutes is longer than any realistic pause
# to read a diff or think between turns, and short enough that an overnight idle counts as zero.
IDLE_CAP_SECONDS=1800
# Network steps run inside a hook; 20s keeps SessionStart under its 30s hook timeout.
NET_TIMEOUT=20
# Each push that loses a race re-merges and retries; 3 covers two sessions pushing at once.
PUSH_ATTEMPTS=3

git rev-parse --git-dir >/dev/null 2>&1 || exit 0
cd "$(git rev-parse --show-toplevel)" || exit 0

# `timeout` is GNU coreutils; on a stock macOS shell run the command without it.
with_timeout() {
  if command -v timeout >/dev/null 2>&1; then timeout "$NET_TIMEOUT" "$@"; else "$@"; fi
}

has_origin() { git remote get-url origin >/dev/null 2>&1; }

# Claude Code passes hook input as JSON on stdin; session_id is in it. jq when present, else a
# regex good enough for the flat object Claude Code sends. Commas and newlines are stripped so the
# id cannot break the CSV.
session_id() {
  local input="" id=""
  if [ ! -t 0 ]; then input=$(cat 2>/dev/null || true); fi
  if [ -n "$input" ]; then
    if command -v jq >/dev/null 2>&1; then
      id=$(printf '%s' "$input" | jq -r '.session_id // empty' 2>/dev/null || true)
    fi
    if [ -z "$id" ]; then
      id=$(printf '%s' "$input" | tr -d '\n' |
        sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
    fi
  fi
  id=$(printf '%s' "$id" | tr -d ',\r\n')
  printf '%s' "${id:-unknown}"
}

# Prints the ledger stored at a commit, or nothing if it has none.
rows_at() { git show "$1:sessions.csv" 2>/dev/null || true; }

# Union of every ledger on stdin: one header, then unique rows in time order. Rows are append-only
# facts, so a merge never has to choose between two versions of a row.
union_rows() {
  echo "$HEADER"
  grep -v -e "^$HEADER\$" -e '^[[:space:]]*$' | sort -u -t, -k2,2 -k1,1 -k3,3
}

# Commits the union of the local branch, origin/worklog and (when $1 is "with-file") the working
# file onto `worklog`, and with "with-file" also writes that union back to the working file.
# origin/worklog becomes a second parent when local does not already contain it, so the next push
# is a fast-forward. update-ref is compare-and-swap against the parent read here; losing that race
# to the background push just rereads and retries.
commit_merged() {
  local mode="$1" tmp parent remote blob tree commit merge_remote _
  tmp=$(mktemp 2>/dev/null) || return 0
  for _ in 1 2 3; do
    parent=$(git rev-parse -q --verify "$REF" 2>/dev/null || true)
    remote=$(git rev-parse -q --verify "$REMOTE_REF" 2>/dev/null || true)
    merge_remote=""
    if [ -n "$remote" ] && [ "$remote" != "$parent" ] &&
      ! { [ -n "$parent" ] && git merge-base --is-ancestor "$remote" "$parent" 2>/dev/null; }; then
      merge_remote="$remote"
    fi
    {
      if [ "$mode" = with-file ] && [ -f "$FILE" ]; then cat "$FILE"; fi
      if [ -n "$parent" ]; then rows_at "$parent"; fi
      if [ -n "$merge_remote" ]; then rows_at "$merge_remote"; fi
    } | union_rows >"$tmp"
    if [ "$mode" = with-file ]; then mkdir -p .claude && cp "$tmp" "$FILE"; fi
    blob=$(git hash-object -w "$tmp" 2>/dev/null) || break
    tree=$(printf '100644 blob %s\tsessions.csv\n' "$blob" | git mktree 2>/dev/null) || break
    # Nothing new to record and nothing to merge: skip the empty commit.
    if [ -n "$parent" ] && [ -z "$merge_remote" ] &&
      [ "$(git rev-parse -q --verify "$parent^{tree}" 2>/dev/null)" = "$tree" ]; then
      break
    fi
    commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} ${merge_remote:+-p "$merge_remote"} \
      -m "worklog: $EVENT" 2>/dev/null) || break
    git update-ref "$REF" "$commit" "${parent:-$NULL_SHA}" 2>/dev/null && break
  done
  rm -f "$tmp"
}

fetch_remote() {
  has_origin || return 1
  with_timeout git fetch -q origin "+$REF:$REMOTE_REF" >/dev/null 2>&1
}

# Pushes `worklog`; on a non-fast-forward, fetches, merges the remote rows in and tries again.
push_worklog() {
  local _
  git rev-parse -q --verify "$REF" >/dev/null 2>&1 || return 0
  for _ in $(seq 1 "$PUSH_ATTEMPTS"); do
    if with_timeout git push -q origin "$REF:$REF" >/dev/null 2>&1; then
      git update-ref "$REMOTE_REF" "$REF" 2>/dev/null || true
      return 0
    fi
    fetch_remote || return 0
    commit_merged branch-only
  done
}

# Runs the push fully detached, so the hook returns at once and Claude Code is not left waiting
# on an inherited stdout. flock, where present, serialises pushes from back-to-back turns.
push_in_background() {
  has_origin || return 0
  local lock
  lock="$(git rev-parse --absolute-git-dir)/worklog-push.lock"
  (
    if command -v flock >/dev/null 2>&1; then
      exec 9>"$lock"
      # 120s: three push attempts at NET_TIMEOUT each, plus a fetch per retry.
      flock -w 120 9 || exit 0
    fi
    push_worklog
  ) </dev/null >/dev/null 2>&1 &
  disown 2>/dev/null || true
}

record() {
  local id
  id=$(session_id)
  mkdir -p .claude
  [ -f "$FILE" ] || echo "$HEADER" >"$FILE"
  echo "$EVENT,$(date -u +%Y-%m-%dT%H:%M:%SZ),$id" >>"$FILE"
  commit_merged with-file
  push_in_background
}

report() {
  if [ ! -f "$FILE" ] && git rev-parse -q --verify "$REF" >/dev/null 2>&1; then
    rows_at "$REF" >"$FILE"
  fi
  if [ ! -f "$FILE" ] || [ "$(wc -l <"$FILE")" -le 1 ]; then
    echo "no sessions logged yet"
    return 0
  fi
  # Active time: per session, the sum of gaps between consecutive events, skipping any gap over
  # IDLE_CAP_SECONDS. Each gap is credited to the UTC day it started on. Epoch seconds are worked
  # out in awk (days-from-civil) so this runs on macOS and mawk without GNU `date -d`.
  tail -n +2 "$FILE" | sort -t, -k3,3 -k2,2 | awk -F, -v cap="$IDLE_CAP_SECONDS" '
    function epoch(ts,   y, m, d, era, yoe, doy, doe) {
      y = substr(ts, 1, 4) + 0; m = substr(ts, 6, 2) + 0; d = substr(ts, 9, 2) + 0
      if (m <= 2) y -= 1
      era = int(y / 400); yoe = y - era * 400
      doy = int((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1
      doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + doy
      return (era * 146097 + doe - 719468) * 86400 \
        + substr(ts, 12, 2) * 3600 + substr(ts, 15, 2) * 60 + substr(ts, 18, 2)
    }
    NF >= 3 {
      t = epoch($2)
      if (NR > 1 && $3 == prev_id) {
        gap = t - prev_t
        if (gap > cap) idle++
        else if (gap > 0) { per[substr(prev_ts, 1, 10)] += gap; total += gap }
      } else sessions++
      prev_id = $3; prev_t = t; prev_ts = $2
    }
    END {
      for (k in per) printf "%s  %6.2f h\n", k, per[k] / 3600 | "sort"
      close("sort")
      printf "total       %6.2f h  (%d sessions, %d idle gaps over %d min ignored)\n",
        total / 3600, sessions, idle, cap / 60
    }'
}

case "$EVENT" in
  start)
    fetch_remote || true
    record
    ;;
  prompt | stop | end)
    record
    ;;
  report)
    report
    ;;
  *)
    echo "usage: session-log.sh start|prompt|stop|end|report" >&2
    ;;
esac

exit 0
