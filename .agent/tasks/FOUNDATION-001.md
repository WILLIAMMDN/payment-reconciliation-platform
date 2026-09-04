# FOUNDATION-001 — Repository, Git/GitHub and workspace foundation

## Owner
Antigravity

## Required reads
- `/AGENTS.md`
- `/docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `/docs/engineering/GIT-WORKFLOW.md`
- `/docs/engineering/CODE-QUALITY.md`
- `/.agent/skills/repository-foundation.md`
- `/docs/roadmap/SPRINT-0.md`

## Objective
Create a professional, recoverable engineering workspace before product code. Automate Git/GitHub setup where credentials permit and establish the canonical monorepo skeleton/toolchain.

## In scope
1. Inspect environment: git, gh, node, pnpm, python, uv, docker.
2. Initialize Git only if needed.
3. Preserve existing documentation and create a baseline commit if repository has no commits.
4. Create canonical root folders and minimal workspace files.
5. Configure `.gitignore`, `.editorconfig`, `.gitattributes`, `.env.example` without secrets.
6. Configure pnpm workspace root without creating Angular app yet unless explicitly required by Sprint 0 task order.
7. Configure root Python/uv workspace metadata only as needed for future apps; do not create business code.
8. If GitHub CLI is authenticated and no remote exists: create a PRIVATE repo, set origin and push main.
9. Add `.github/pull_request_template.md`, CODEOWNERS placeholder if useful, and base CI directory; do not invent production CI jobs not yet implemented.
10. Configure branch/worktree strategy documentation. Do not create parallel worktrees until the baseline is pushed unless safe and requested by the task.

## Canonical paths
Must use `/apps/web`, `/apps/api`, `/apps/worker`, `/packages`, `/infra`, `/docs`, `/.agent`, `/.github`.
Do not use `/frontend` or `/backend`.

## Out of scope
- Angular application generation
- FastAPI code
- DB models/migrations
- Docker services
- authentication
- business features

## Acceptance
- repository has clean baseline commit(s)
- canonical folder skeleton exists
- no secrets tracked
- package manager policy is unambiguous
- GitHub private remote exists if credentials allowed it; otherwise exact blocker reported
- `git status` clean at end
- report all commands and resulting branch/remote/commit hashes

## STOP
Do not continue to frontend/backend bootstrap. Wait for FOUNDATION-001 acceptance.
