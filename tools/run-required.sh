#!/bin/bash
# One runner for the verify workflow's prepare and required-script steps and the offline test.
# The tree goes into the container only as a tar stream made by `git archive` (no mount), into a
# tmpfs; the container has no network, a read-only root, no capability and fixed limits.
#   tools/run-required.sh required <checks-rev> <src-rev>
#       checks/required.js and package.json from <checks-rev>, src/ from <src-rev>. The check's own
#       output goes to /dev/null inside the container; this prints only one fixed line,
#       `required-script result: pass` or `required-script result: fail (node exit N)`.
#       Exit 0 pass, 1 fail, 2 usage or an unclear run.
#   tools/run-required.sh test <rev>
#       node --test on test/*.test.js of the whole tree of <rev>; TAP on stdout. Exit as node's.
# Both run inside a git repository holding the revisions.
set -euo pipefail
IMAGE='node@sha256:452a97b71465cc1dfb61eddf8e5f3b6f156bab7de21f37d25d8a61eaccc24844'
DEADLINE=300
REQUIRED_TESTS=5   # the top-level tests of checks/required.js; t_registry_fixtures_expected holds it
uid="$(id -u)"
gid="$(id -g)"
sandbox() {
  # $1: the script run by /bin/sh in the container; the tar stream arrives on stdin.
  /usr/bin/timeout -s KILL $((DEADLINE + 60)) docker run --rm -i --pull missing \
    --user "$uid:$gid" --read-only --network none --cap-drop ALL --security-opt no-new-privileges \
    --memory 2g --memory-swap 2g --cpus 2 --pids-limit 256 --ipc private \
    --tmpfs "/w:rw,noexec,nosuid,nodev,size=128m,mode=0700,uid=$uid,gid=$gid" \
    --env HOME=/w --env TMPDIR=/w --env CI=true --env LC_ALL=C.UTF-8 --env TZ=UTC \
    --entrypoint /usr/bin/timeout "$IMAGE" -s KILL "$DEADLINE" /bin/sh -c "$1"
}
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
case "${1:-}" in
  required)
    [ $# -eq 3 ] && is_sha "$2" && is_sha "$3" || { echo "usage: run-required.sh required <checks-sha> <src-sha>" >&2; exit 2; }
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    git archive --format=tar "$2" -- package.json checks > "$tmp/checks.tar"
    git archive --format=tar "$3" -- src > "$tmp/src.tar"
    set +e
    # Inside the container the TAP stays in a shell variable and is never printed. A run passes only
    # when node exits 0 AND the runner reported exactly REQUIRED_TESTS top-level tests, all passing:
    # a candidate that exits early (or skips tests) is code 97, a failure.
    out="$(cat "$tmp/checks.tar" "$tmp/src.tar" | sandbox 'mkdir /w/t && tar -x --ignore-zeros --no-same-owner --no-same-permissions -C /w/t && cd /w/t || exit 9
tap="$(node --test --test-reporter=tap checks/required.js 2>/dev/null </dev/null)"; rc=$?
if [ "$rc" -eq 0 ]; then
  n="$(printf "%s\n" "$tap" | grep -c "^ok [0-9]* - ")"
  printf "%s\n" "$tap" | grep -qx "# tests '"$REQUIRED_TESTS"'" && printf "%s\n" "$tap" | grep -qx "# pass '"$REQUIRED_TESTS"'" &&
    printf "%s\n" "$tap" | grep -qx "# fail 0" && [ "$n" -eq '"$REQUIRED_TESTS"' ] || rc=97
fi
echo "required-exit $rc"' 2>/dev/null)"
    rc=$?
    set -e
    if [ "$rc" -ne 0 ] || ! [[ "$out" =~ ^required-exit\ ([0-9]+)$ ]]; then
      echo "required-script result: unclear (container exit $rc)"
      exit 2
    fi
    code="${BASH_REMATCH[1]}"
    if [ "$code" = 0 ]; then
      echo "required-script result: pass"
      exit 0
    fi
    echo "required-script result: fail (node exit $code)"
    exit 1
    ;;
  test)
    [ $# -eq 2 ] && is_sha "$2" || { echo "usage: run-required.sh test <sha>" >&2; exit 2; }
    git archive --format=tar "$2" | sandbox 'mkdir /w/t && tar -x --no-same-owner --no-same-permissions -C /w/t && cd /w/t && exec node --test --test-reporter=tap "test/*.test.js"'
    ;;
  *)
    echo "usage: run-required.sh required <checks-sha> <src-sha> | test <sha>" >&2
    exit 2
    ;;
esac
