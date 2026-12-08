#!/bin/sh
# Run the test files given as arguments in TEST_SHARDS node processes side by side (default 4), and fail when any shard fails
# (ADR 0009). The tests mostly wait (real guild processes, git, clocks), so several shards share the cores well. The heavy files
# (runner*, rail-*: throwaway git repos and real guild processes) are dealt round the shards first, then the rest, so each
# shard carries about the same time. Each shard's output is printed whole after all end, in order.
set -u
shards="${TEST_SHARDS:-4}"
case "$shards" in
  ''|*[!0-9]*)
    echo "TEST_SHARDS must be an integer >= 1 (got: $shards)" >&2
    exit 1
    ;;
esac
if [ "$shards" -lt 1 ]; then
  echo "TEST_SHARDS must be >= 1 (got: $shards)" >&2
  exit 1
fi

out=$(mktemp -d)
pids=""
cleanup() {
  for entry in $pids; do
    kill "${entry#*:}" 2>/dev/null || true
  done
  rm -rf "$out"
}
trap cleanup INT TERM EXIT

: > "$out/heavy"
: > "$out/light"
for f in "$@"; do
  case "$(basename "$f")" in
    runner*|rail-*) printf '%s\n' "$f" >> "$out/heavy" ;;
    *) printf '%s\n' "$f" >> "$out/light" ;;
  esac
done

n=0
for list in "$out/heavy" "$out/light"; do
  while IFS= read -r f; do
    printf '%s\n' "$f" >> "$out/list$((n % shards))"
    n=$((n + 1))
  done < "$list"
done

i=0
while [ "$i" -lt "$shards" ]; do
  if [ -s "$out/list$i" ]; then
    (
      set --
      while IFS= read -r f; do
        set -- "$@" "$f"
      done < "$out/list$i"
      exec node --test "$@"
    ) > "$out/out$i" 2>&1 &
    pids="$pids $i:$!"
  fi
  i=$((i + 1))
done

failed=0
for entry in $pids; do
  shard_idx="${entry%%:*}"
  pid="${entry#*:}"
  if wait "$pid"; then
    echo "shard $((shard_idx + 1))/$shards: ok"
  else
    echo "shard $((shard_idx + 1))/$shards: FAILED"
    failed=1
  fi
done

i=0
while [ "$i" -lt "$shards" ]; do
  [ -f "$out/out$i" ] && { echo "== shard $((i + 1)) of $shards =="; cat "$out/out$i"; }
  i=$((i + 1))
done
[ "$failed" -eq 0 ]
