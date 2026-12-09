# Security Policy

## Supported Versions

Only the latest release on `main` receives security fixes.

## Reporting a Vulnerability

Please report security vulnerabilities privately via GitHub Security Advisories
(`Security -> Advisories -> New draft advisory`) on this repository, rather than
opening a public issue.

We will acknowledge receipt within 48 hours and provide a remediation timeline once
the issue is reproduced.

## Threat Model

Guildhall runs untrusted or semi-trusted AI-agent Workers against local git
repositories and project toolchains. Its security boundary is the **Box**
(`bwrap` on Linux, `/usr/bin/sandbox-exec` Seatbelt on macOS):

- **Filesystem isolation:** A boxed Worker or Gate step can write only to its
  isolated Ticket copy, throwaway `HOME` / cache directories, and `/tmp`. The
  Master's real home directory, `~/.ssh`, `~/.gnupg`, `~/.aws`, and the main
  Project checkout are not writable (and credentials are not mounted).
- **Environment isolation:** Host credentials and unrelated environment
  variables are stripped via a strict allowlist; only `GUILD_*` session badges
  and explicit Worker-only adapter API keys pass into the Box.
- **Outbound network scope (ADR 0015):** Boxed Workers and Gate steps have
  outbound network access for package registries, LLM APIs, and `git push`
  where configured; local/host-only services and private network ranges are
  out of scope for the default Box.
- **Rails & Gate:** `guild hook` and `guild home-rail` enforce Backlog and
  workspace boundaries for tool calls, and the Gate (run automatically by `guild run`) verifies every Ticket's
  diff in a clean neutral repo before delivery.
