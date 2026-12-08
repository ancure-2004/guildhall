# Strict `boxEnv` allowlist and `redOnBase` exit-code contract

Guildhall's Box currently strips credentials using a regex denylist (`*_TOKEN`, `*_KEY`, `*_SECRET`, `*_PASSWORD`) and its Red-on-Base Gate treats any non-zero exit code (including `127` command not found or `null` timeout) as a passing red-on-base proof. We decided to replace `boxEnv`'s denylist with a strict allowlist of safe baseline variables (plus explicit `opts.allowEnv` for Worker API keys), define an explicit `redOnBase` exit-code contract (`0` = failed, `1` = passed, any other exit code `!== 1` = blocked), and keep Box outbound networking enabled (with the threat model documented in `SECURITY.md`) rather than adding `--unshare-net` to `./verify`.

## Considered Options

- **Keep expanding the `boxEnv` regex denylist**: Rejected because denylists inevitably miss real-world credentials (`DATABASE_URL`, `REDIS_URL`, `SENTRY_DSN`, `STRIPE_LIVE`, `TWILIO_SID`); an allowlist is shorter, simpler, and fails closed.
- **Add `--unshare-net` / drop `(allow network*)` on `./verify` and Seam tests**: Rejected for v0.1 because Linux `--unshare-net` brings `lo` (`127.0.0.1`) down inside the namespace, breaking local web-app Verifier checks (app health and Playwright journeys), while Workers already require outbound network for LLM inference.
- **Treat any non-zero exit code as passing `redOnBase`**: Rejected because missing binaries (`127`), permission errors (`126`), CLI syntax/usage errors (`2`), empty test collection (`5`), and timeouts (`null`) can falsely certify a broken test command as "proven red on base."

## Consequences

- `boxEnv` passes only safe baseline OS/locale/toolchain variables (`PATH`, `HOME`, `TMPDIR`, `LANG`, `LC_*`, `TERM`, `NO_COLOR`, `FORCE_COLOR`, `CI`, `TZ`, `USER`, `LOGNAME`, `SHELL`, and standard non-secret cache vars) plus explicit `opts.allowEnv` keys.
- `redOnBase` runs with the same `installStoreBinds` and `store?.env` as `seamsOnBranch`, and classifies exit codes strictly: `0` fails (test passed on base), `1` passes (genuine assertion failure), and any other exit code (`!== 1`, including `null | 2 | 5 | >= 126`) blocks (infrastructure/CLI/timeout error).
- `SECURITY.md` explicitly documents what the Box protects against (host filesystem, secrets, git config tampering) and what remains in scope (outbound network for LLM inference and local loopback servers).
