# Skill: Repository Foundation

Use for Git/GitHub, monorepo skeleton and tooling tasks.

- Canonical structure comes from `docs/engineering/REPOSITORY-ARCHITECTURE.md`.
- Automate routine Git commands; do not ask user to type them.
- Never create public GitHub repositories.
- Detect tools before installing alternatives.
- Use `pnpm` for JS workspace and `uv` for Python dependency management unless an ADR changes this.
- Preserve a clean baseline commit before application bootstrap when possible.
- Never put app source at repository root.
- Never create `/frontend` or `/backend`; use `/apps/web`, `/apps/api`, `/apps/worker`.
