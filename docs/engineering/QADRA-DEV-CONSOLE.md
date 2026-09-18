# Qadra Dev Console

Local-only development supervisor for Qadra. It is intentionally separate from the product runtime.

## Purpose

- keep a stable repository working directory;
- start/stop Angular and FastAPI as tracked local processes;
- persist process identifiers and logs under `.qadra-dev/`;
- expose one repeatable full-quality check command;
- make remote orchestration through Desktop Commander behave closer to an agent-local terminal.

The console does not contain credentials and `.qadra-dev/` must never be committed.

## Usage

From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 status
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-web
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-api
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 logs-web
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 logs-api
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 check
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 smoke-live
```

In Linux / CI / Git Bash environments, the companion smoke script can be run directly:

```bash
./infra/scripts/smoke-deployment.sh
```

## Operational model

Desktop Commander provides the authenticated bridge from ChatGPT to the laptop. The Qadra Dev Console adds project-specific process supervision on top of that bridge.

This is not a replacement MCP registration inside ChatGPT itself. A future dedicated MCP server can wrap the same commands, but host-side connector registration still has to be enabled by the ChatGPT client/account.

## State

Runtime files are stored in `.qadra-dev/`:

- `web.pid` / `api.pid`: tracked local process IDs;
- `web.log` / `api.log`: local process output.

These files are disposable and must remain ignored by Git.
