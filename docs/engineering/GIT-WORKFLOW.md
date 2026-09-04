# Git & GitHub Workflow

## Principle
Agents are expected to operate Git/GitHub themselves when terminal credentials permit. The user should not be asked to perform routine Git commands manually.

## Bootstrap behavior
The foundation agent must:
1. Detect whether the folder is already a Git repository.
2. Detect `git`, `gh`, Node, pnpm, Python, uv and Docker availability.
3. Initialize Git only if not initialized.
4. Create the baseline commit before generated application code.
5. If `gh auth status` succeeds, create/push a PRIVATE GitHub repository automatically if no remote exists.
6. If GitHub authentication is missing, stop only the remote-creation substep and report the single required authentication action. Continue non-destructive local setup where safe.
7. Never create a public repository.

## Branch strategy
Trunk-based with short-lived branches.

Naming:
- `feat/ag-###-slug`
- `feat/cx-###-slug`
- `fix/...`
- `docs/...`
- `chore/...`
- `refactor/...`
- `test/...`

`main` must remain releasable. No direct feature work on `main` once GitHub is active.

## Agent isolation
If both agents work simultaneously on the same machine, use Git worktrees or separate clones. Never let two agents edit the same working tree concurrently.

Recommended layout:
```text
project-main/
project-antigravity/
project-codex/
```

### Worktree operational procedure
When a task branch starts:
```bash
# Create Antigravity worktree with dedicated branch:
git worktree add ../project-antigravity -b feat/ag-<task-id>-<slug> main

# Create Codex worktree with dedicated branch:
git worktree add ../project-codex -b feat/cx-<task-id>-<slug> main

# List active worktrees:
git worktree list

# Remove worktree once task branch is merged:
git worktree remove ../project-antigravity
```


## Commits
Use Conventional Commits. Each commit should represent one coherent change. Agents may make multiple commits within one task if each is independently coherent.

## Pull requests
Every implementation task ends in a PR when GitHub is available. PR description must contain:
- Task ID
- scope
- files/modules changed
- tests run
- migrations/dependency changes
- risks
- screenshots for UI tasks
- explicit out-of-scope statement

## Merge policy
Prefer squash merge for small implementation PRs unless preserving multiple meaningful commits is useful. Delete feature branch after merge.

## Protected main (target state)
- PR required
- status checks required
- force push disabled
- branch deletion disabled
- conversations resolved
- CI required before merge

## Never
- commit secrets or `.env`
- force-push `main`
- bypass failing CI
- combine unrelated features in one PR
- let an agent auto-merge a financially sensitive change without the task's merge authority
