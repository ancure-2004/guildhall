#!/bin/sh
# Run the test files given as arguments in TEST_SHARDS node processes side by side (default 4), and fail when any shard fails
# (ADR 0009). The tests mostly wait (real guild processes, git, clocks), so several shards share the cores well. The heavy files
# (runner*, rail-*: throwaway git repos and real guild processes) are dealt round the shards first, then the rest, so each
# shard carries about the same time. Each shard's output is printed whole after all end, in order.
set -u
shards=${TEST_SHARDS:-4}
heavy=""; light=""
for f in "$@"; do
  case "$(basename "$f")" in runner*|rail-*) heavy="$heavy $f" ;; *) light="$light $f" ;; esac
done
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
n=0
for f in $heavy $light; do
  echo "$f" >> "$out/list$((n % shards))"
  n=$((n + 1))
done
pids=""
i=0
while [ "$i" -lt "$shards" ]; do
  if [ -s "$out/list$i" ]; then
    node --test --test-isolation=none $(cat "$out/list$i") > "$out/out$i" 2>&1 &
    pids="$pids $i:$!"
  fi
  i=$((i + 1))
done
failed=0
for entry in $pids; do
  wait "${entry#*:}" || failed=1
done
i=0
while [ "$i" -lt "$shards" ]; do
  [ -f "$out/out$i" ] && { echo "== shard $((i + 1)) of $shards =="; cat "$out/out$i"; }
  i=$((i + 1))
done
[ "$failed" -eq 0 ]
