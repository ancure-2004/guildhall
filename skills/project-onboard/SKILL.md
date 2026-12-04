---
name: project-onboard
description: Onboard a new or existing Project into the Home in 5 steps: gather choices, run guild project init, customize stack-specific files, print Next Steps, and prove the Project with guild project check. Use whenever the Master asks to onboard or add a Project.
---

# Project Onboard

Onboard any Project (any language or framework) into `projects/<name>` and `cards/<name>.md`, leaving it ready for `guild project check <name>` and future Tickets.

## 1. Gather onboarding choices

Ask the Master/user for the missing choices before running commands:

- **Project name:** plain folder name (`<name>`, e.g. `my-app`).
- **Repo source:**
  1. Brand-new empty repo (`git init` in `projects/<name>`).
  2. GitHub URL (`--from <url>`).
  3. Existing local repo outside `projects/` (`--from <path>`, cloned without modifying the source).
  4. Existing repo already in `projects/<name>` (no `--from`).
- **CI:** `--ci` (scaffold `.github/workflows/ci.yml`) or `--no-ci`.
- **Verification:** `--verify` (full `./verify`) or `--no-verify` (minimal `exit 0` pass-through).
- **Docs:** `--docs` (starter `GLOSSARY.md` and `AGENTS.md`) or `--no-docs`.
- **Tickets mode:** `--tickets github` or `--tickets local` (defaults to `github` for GitHub origins, `local` otherwise).

## 2. Run `guild project init`

Run the scaffold with `--yes --no-check` so you can customize stack-specific files before boxing:

```bash
npm exec guild -- project init <name> [--from <url-or-path>] [--ci|--no-ci] [--verify|--no-verify] [--docs|--no-docs] [--tickets github|local] --yes --no-check
```

Pass `--force` only if the Master explicitly wants to overwrite existing files.

## 3. Inspect the repo and customize

Inspect `projects/<name>` (package manifests, build files, test runners, linters, dev servers) and tailor:

- `./setup`: install dependencies / prepare the environment idempotently (executable).
- `./verify`: run the Project's real typecheck, lint, and tests (or keep the `exit 0` pass-through if `--no-verify` was chosen).
- `checks/lint.json`: configure the Project's lint command(s) if applicable.
- `checks/servers.json`: list any dev/preview servers needed for visual verification, or keep `{"servers": []}`.
- `GLOSSARY.md` & `AGENTS.md`: fill in the Project's domain terms, setup/verify commands, and repo conventions (if `--docs`).
- `cards/<name>.md`: confirm `tickets: github | local` and any Project-specific notes.

## 4. Print Next Steps

Show the Master a concise checklist of what remains:

- Review the uncommitted scaffolded/customized files in `projects/<name>`.
- Optional: add Verifier journeys or feature maps for UI/E2E checks.
- Commit and push the onboarding changes in `projects/<name>` when ready.

## 5. Prove it in the Box

Run the Project's `./setup` and `./verify` inside the Box:

```bash
npm exec guild -- project check <name>
```

Report the result to the Master. If `project check` fails, fix `./setup` or `./verify` in `projects/<name>` and re-run until it passes.
