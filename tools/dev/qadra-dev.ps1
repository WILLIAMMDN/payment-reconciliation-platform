param(
  [ValidateSet('status','start-web','start-api','stop-web','stop-api','logs-web','logs-api','check','smoke-live')]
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
  $proc = Start-Process -FilePath 'powershell.exe' -WorkingDirectory $workingDir -WindowStyle Hidden `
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

function Assert-NativeSuccess([string]$label) {
  if ($LASTEXITCODE -ne 0) {
    throw "$label failed with exit code $LASTEXITCODE"
  }
}

function Invoke-SmokeLive {
  $apiBase = if ($env:API_BASE_URL) { $env:API_BASE_URL } else { 'https://payment-reconciliation-beta-api.onrender.com' }
  $webBase = if ($env:WEB_BASE_URL) { $env:WEB_BASE_URL } else { 'https://qadra.web.app' }
  $supabaseUrl = if ($env:SUPABASE_URL) { $env:SUPABASE_URL } else { 'https://okkbcwlxpqlkbqrzzeak.supabase.co' }

  Write-Host "==============================================================================" -ForegroundColor Cyan
  Write-Host "Qadra Beta Release Candidate: Live Smoke Verification (PowerShell)" -ForegroundColor Cyan
  Write-Host "Target API:      $apiBase"
  Write-Host "Target Web:      $webBase"
  Write-Host "Target Supabase: $supabaseUrl"
  Write-Host "==============================================================================" -ForegroundColor Cyan

  $script:smokePassed = 0
  $script:smokeFailed = 0

  function Record-Check([string]$name, [bool]$ok, [string]$detail) {
    if ($ok) {
      $script:smokePassed++
      Write-Host "  [PASS] $name ($detail)" -ForegroundColor Green
    } else {
      $script:smokeFailed++
      Write-Host "  [FAIL] $name -> $detail" -ForegroundColor Red
    }
  }

  # 1. API Liveness
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$apiBase/health"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$apiBase/health"
    $ok = ($code -eq '200') -and ($body -match '"status"\s*:\s*"alive"')
    Record-Check "API Liveness (/health)" $ok "HTTP $code, body: $body"
  } catch {
    Record-Check "API Liveness (/health)" $false $_.Exception.Message
  }

  # 2. API Readiness
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$apiBase/ready"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$apiBase/ready"
    $ok = ($code -eq '200') -and ($body -match '"ready"') -and ($body -match '"database"\s*:\s*"available"')
    Record-Check "API Readiness (/ready)" $ok "HTTP $code, database: available"
  } catch {
    Record-Check "API Readiness (/ready)" $false $_.Exception.Message
  }

  # 3. API Route Protection (Unauthenticated challenge)
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$apiBase/api/v1/shifts/current"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$apiBase/api/v1/shifts/current"
    $ok = ($code -eq '401') -and ($body -match 'authentication_required')
    Record-Check "API Route Protection (/api/v1/shifts/current)" $ok "HTTP 401 Unauthorized (JWT challenge active)"
  } catch {
    Record-Check "API Route Protection (/api/v1/shifts/current)" $false $_.Exception.Message
  }

  # 4. New anomaly-resolution route is mounted and protected
  try {
    $resolveUrl = "$apiBase/api/v1/shifts/00000000-0000-4000-8000-000000000001/anomalies/00000000-0000-4000-8000-000000000002/resolve"
    $resolveHeaders = @{ 'Idempotency-Key' = 'rc-smoke-unauthenticated' }
    $resolvePayload = '{"reason":"RC smoke authentication boundary"}'
    $code = $null
    $body = ''
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $resolveUrl -TimeoutSec 30 `
        -Headers $resolveHeaders -ContentType 'application/json' -Body $resolvePayload -ErrorAction Stop
      $code = [int]$response.StatusCode
      $body = $response.Content
    } catch {
      if ($null -eq $_.Exception.Response) { throw }
      $code = [int]$_.Exception.Response.StatusCode
      $stream = $_.Exception.Response.GetResponseStream()
      if ($null -ne $stream) {
        $reader = New-Object System.IO.StreamReader($stream)
        try { $body = $reader.ReadToEnd() } finally { $reader.Dispose() }
      }
    }
    $ok = ($code -eq 401)
    Record-Check "Anomaly Resolve Route Protection" $ok "HTTP $code (mounted and auth-protected)"
  } catch {
    Record-Check "Anomaly Resolve Route Protection" $false $_.Exception.Message
  }

  # 5. Web App Shell Root
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$webBase/"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$webBase/"
    $ok = ($code -eq '200') -and ($body -match '<app-root>')
    Record-Check "Web App Shell Root (/)" $ok "HTTP 200, contains <app-root>"
  } catch {
    Record-Check "Web App Shell Root (/)" $false $_.Exception.Message
  }

  # 6. Web App Shell Cache Header
  try {
    $headers = (& curl.exe --connect-timeout 10 --max-time 30 -s -I "$webBase/") -join "`n"
    $ok = ($headers -match '(?i)cache-control:.*(no-cache|no-store)')
    $cacheLine = ($headers -split "`r?`n" | Where-Object { $_ -match '(?i)^cache-control:' }) -join '; '
    Record-Check "Web App Shell Cache Header" $ok $cacheLine
  } catch {
    Record-Check "Web App Shell Cache Header" $false $_.Exception.Message
  }

  # 7. Web SPA Deep Route Rewrite
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$webBase/auth/login"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$webBase/auth/login"
    $ok = ($code -eq '200') -and ($body -match '<app-root>')
    Record-Check "Web SPA Deep Route (/auth/login)" $ok "HTTP 200, rewrites to app shell"
  } catch {
    Record-Check "Web SPA Deep Route (/auth/login)" $false $_.Exception.Message
  }

  # 8. Web Manifest
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$webBase/manifest.webmanifest"
    $headers = (& curl.exe --connect-timeout 10 --max-time 30 -s -I "$webBase/manifest.webmanifest") -join "`n"
    $cacheLine = ($headers -split "`r?`n" | Where-Object { $_ -match '(?i)^cache-control:' }) -join '; '
    $ok = ($code -eq '200') -and ($cacheLine -match '(?i)(public|max-age=3600)')
    Record-Check "PWA Manifest (/manifest.webmanifest)" $ok "HTTP $code, $cacheLine"
  } catch {
    Record-Check "PWA Manifest (/manifest.webmanifest)" $false $_.Exception.Message
  }

  # 9. Web Immutable Asset Cache
  try {
    $shell = & curl.exe --connect-timeout 10 --max-time 30 -s "$webBase/"
    $match = [regex]::Match($shell, 'src="([^"]*main-[^"]*\.js)"')
    if ($match.Success) {
      $assetRel = $match.Groups[1].Value.TrimStart('/')
      $assetUrl = "$webBase/$assetRel"
      $headers = (& curl.exe --connect-timeout 10 --max-time 30 -s -I $assetUrl) -join "`n"
      $cacheLine = ($headers -split "`r?`n" | Where-Object { $_ -match '(?i)^cache-control:' }) -join '; '
      $ok = ($headers -match '(?i)(immutable|31536000)')
      Record-Check "Static Asset Immutable Cache ($assetRel)" $ok $cacheLine
    } else {
      Record-Check "Static Asset Immutable Cache" $false "Could not extract main-*.js from shell"
    }
  } catch {
    Record-Check "Static Asset Immutable Cache" $false $_.Exception.Message
  }

  # 10. Supabase Edge Gateway
  try {
    $code = & curl.exe --connect-timeout 10 --max-time 30 -s -o NUL -w "%{http_code}" "$supabaseUrl/rest/v1/"
    $body = & curl.exe --connect-timeout 10 --max-time 30 -s "$supabaseUrl/rest/v1/"
    $ok = ($code -eq '401') -and (($body -match 'UNAUTHORIZED_MISSING_API_KEY') -or ($body -match 'No API key'))
    Record-Check "Supabase Edge Gateway (/rest/v1/)" $ok "HTTP 401 Unauthorized (Edge API key enforcement active)"
  } catch {
    Record-Check "Supabase Edge Gateway (/rest/v1/)" $false $_.Exception.Message
  }

  Write-Host "==============================================================================" -ForegroundColor Cyan
  Write-Host "Smoke Verification: $script:smokePassed passed, $script:smokeFailed failed"
  Write-Host "==============================================================================" -ForegroundColor Cyan

  if ($script:smokeFailed -gt 0) {
    exit 1
  }
}

$uvCmd = Get-Command uv -ErrorAction SilentlyContinue
$uv = if ($null -ne $uvCmd) { $uvCmd.Source } else { 'C:\Users\MEDINA\AppData\Local\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe\uv.exe' }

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
      Assert-NativeSuccess 'pnpm run check'
      Push-Location (Join-Path $Root 'apps\api')
      try {
        & $uv run ruff check .
        Assert-NativeSuccess 'ruff check'
        & $uv run mypy
        Assert-NativeSuccess 'mypy'
        & $uv run pytest -m 'not integration' -q
        Assert-NativeSuccess 'pytest (non-integration)'
        & $uv run alembic heads
        Assert-NativeSuccess 'alembic heads'
      } finally { Pop-Location }
    } finally { Pop-Location }
  }
  'smoke-live' {
    Invoke-SmokeLive
  }
}
