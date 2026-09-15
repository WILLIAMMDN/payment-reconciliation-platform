param(
  [ValidateSet('status','start-web','start-api','stop-web','stop-api','logs-web','logs-api','check')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$State = Join-Path $Root '.qadra-dev'
New-Item -ItemType Directory -Force -Path $State | Out-Null

function Get-PidFile([string]$name) { Join-Path $State "$name.pid" }
function Get-LogFile([string]$name) { Join-Path $State "$name.log" }
function Get-TrackedPid([string]$name) {
  $file = Get-PidFile $name
  if (!(Test-Path $file)) { return $null }
  $raw = (Get-Content $file -Raw).Trim()
  if (!$raw) { return $null }
  $pidValue = 0
  if (![int]::TryParse($raw, [ref]$pidValue)) { return $null }
  return $pidValue
}
function Test-TrackedProcess([string]$name) {
  $tracked = Get-TrackedPid $name
  if ($null -eq $tracked) { return $false }
  return $null -ne (Get-Process -Id $tracked -ErrorAction SilentlyContinue)
}

function Start-TrackedProcess([string]$name, [string]$workingDir, [string]$command) {
  if (Test-TrackedProcess $name) {
    Write-Host "$name already running (PID $(Get-TrackedPid $name))"
    return
  }
  $log = Get-LogFile $name
  Remove-Item $log -Force -ErrorAction SilentlyContinue
  $quotedLog = $log.Replace("'", "''")
  $wrapped = "& { $command } *>> '$quotedLog'"
  $proc = Start-Process -FilePath 'powershell.exe' -WorkingDirectory $workingDir `
    -ArgumentList @('-NoProfile','-Command', $wrapped) -PassThru
  Set-Content -Path (Get-PidFile $name) -Value $proc.Id
  Write-Host "$name started (PID $($proc.Id))"
}

function Stop-TrackedProcess([string]$name) {
  $tracked = Get-TrackedPid $name
  if ($null -eq $tracked) { Write-Host "$name not tracked"; return }
  Stop-Process -Id $tracked -Force -ErrorAction SilentlyContinue
  Remove-Item (Get-PidFile $name) -Force -ErrorAction SilentlyContinue
  Write-Host "$name stopped"
}
function Show-Status {
  foreach ($name in @('web','api')) {
    if (Test-TrackedProcess $name) {
      Write-Host ("{0,-4} RUNNING pid={1} log={2}" -f $name,(Get-TrackedPid $name),(Get-LogFile $name))
    } else {
      Write-Host ("{0,-4} STOPPED" -f $name)
    }
  }
  Write-Host "repo $Root"
  git -C $Root status --short
}

$uv = 'C:\Users\MEDINA\AppData\Local\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe\uv.exe'
switch ($Action) {
  'status' { Show-Status }
  'start-web' {
    Start-TrackedProcess 'web' (Join-Path $Root 'apps\web') 'pnpm start'
  }
  'start-api' {
    $cmd = "& '$uv' run uvicorn recon_api.main:app --reload --host 127.0.0.1 --port 8000"
    Start-TrackedProcess 'api' (Join-Path $Root 'apps\api') $cmd
  }
  'stop-web' { Stop-TrackedProcess 'web' }
  'stop-api' { Stop-TrackedProcess 'api' }
  'logs-web' {
    $log = Get-LogFile 'web'
    if (Test-Path $log) { Get-Content $log -Tail 120 } else { Write-Host 'No web log yet.' }
  }
  'logs-api' {
    $log = Get-LogFile 'api'
    if (Test-Path $log) { Get-Content $log -Tail 120 } else { Write-Host 'No api log yet.' }
  }
  'check' {
    Push-Location $Root
    try {
      pnpm run check
      Push-Location (Join-Path $Root 'apps\api')
      try {
        & $uv run ruff check .
        & $uv run mypy
        & $uv run pytest -m 'not integration' -q
        & $uv run alembic heads
      } finally { Pop-Location }
    } finally { Pop-Location }
  }
}

