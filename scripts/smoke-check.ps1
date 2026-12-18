param(
  [string]$BaseUrl = "http://localhost:3000"
)

$ErrorActionPreference = "Stop"

$runId = [guid]::NewGuid().ToString("N").Substring(0, 8)
$dbPath = Join-Path $env:TEMP "penspinning-smoke-$runId.db"
$prevSqlitePath = $env:SQLITE_PATH
$env:SQLITE_PATH = $dbPath

$serverProc = $null

function Invoke-ApiCheck {
  param(
    [string]$Name,
    [string]$Method,
    [string]$Path,
    [string]$JsonBody = "",
    [int[]]$ExpectedStatuses,
    [string]$BusinessProcessId
  )

  $headersFile = [System.IO.Path]::GetTempFileName()
  $bodyFile = [System.IO.Path]::GetTempFileName()
  $payloadFile = $null

  try {
    $curlArgs = @(
      "-s",
      "-D", $headersFile,
      "-o", $bodyFile,
      "-w", "%{http_code}",
      "-X", $Method,
      "$BaseUrl$Path",
      "-H", "x-business-process-id: $BusinessProcessId"
    )

    if (-not [string]::IsNullOrEmpty($JsonBody)) {
      $payloadFile = [System.IO.Path]::GetTempFileName()
      [System.IO.File]::WriteAllText($payloadFile, $JsonBody, [System.Text.UTF8Encoding]::new($false))
      $curlArgs += @("-H", "Content-Type: application/json", "--data-binary", "@$payloadFile")
    }

    $statusCode = [int](& curl.exe @curlArgs)
    $headersText = Get-Content -Raw -Path $headersFile
    $respBody = Get-Content -Raw -Path $bodyFile

    if ($ExpectedStatuses -notcontains $statusCode) {
      throw "[$Name] Expected $($ExpectedStatuses -join ', '), got $statusCode. Body: $respBody"
    }

    if ($headersText -notmatch "(?im)^x-business-process-id:\s*$([regex]::Escape($BusinessProcessId))\s*$") {
      throw "[$Name] Missing or mismatched x-business-process-id: $BusinessProcessId"
    }

    Write-Host "[OK] $Name -> $statusCode (bpId=$BusinessProcessId)" -ForegroundColor Green
  }
  finally {
    Remove-Item -Force -ErrorAction SilentlyContinue $headersFile, $bodyFile
    if (-not [string]::IsNullOrEmpty($payloadFile)) {
      Remove-Item -Force -ErrorAction SilentlyContinue $payloadFile
    }
  }
}

try {
  Write-Host "Starting server with isolated SQLite DB: $dbPath" -ForegroundColor Cyan
  $serverProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList @("run", "start:prod") `
    -PassThru `
    -NoNewWindow

  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $code = & curl.exe -s -o NUL -w "%{http_code}" "$BaseUrl/version" 2>$null
      if ($code -eq "200") {
        $ready = $true
        break
      }
    } catch {}
    Start-Sleep -Milliseconds 500
  }

  if (-not $ready) {
    throw "Server did not return 200 on $BaseUrl/version in time."
  }

  # 1. Version, tricks, initial user
  Invoke-ApiCheck -Name "GET /version" -Method "GET" -Path "/version" `
    -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-version"

  Invoke-ApiCheck -Name "GET /tricks" -Method "GET" -Path "/tricks" `
    -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-tricks"

  Invoke-ApiCheck -Name "GET /users/user-1" -Method "GET" -Path "/users/user-1" `
    -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-user-get"

  # 2. Users create + duplicate (409)
  $newUserId = "smoke-user-$runId"
  $userPayload = "{`"userId`":`"$newUserId`",`"name`":`"Smoke User $runId`"}"

  Invoke-ApiCheck -Name "POST /users (create)" -Method "POST" -Path "/users" `
    -JsonBody $userPayload -ExpectedStatuses @(200, 201) -BusinessProcessId "smoke-$runId-user-create"

  Invoke-ApiCheck -Name "POST /users (duplicate -> 409)" -Method "POST" -Path "/users" `
    -JsonBody $userPayload -ExpectedStatuses @(409) -BusinessProcessId "smoke-$runId-user-dup"

  # 3. Progress create, duplicate (409), patch, invalid status (400), list
  $progressCreateBody = "{`"userId`":`"$newUserId`",`"status`":`"learning`"}"
  $progressDupBody = "{`"userId`":`"$newUserId`",`"status`":`"landed`"}"
  $progressPatchBody = "{`"userId`":`"$newUserId`",`"trickId`":`"trick-1`",`"status`":`"mastered`"}"
  $progressBadStatusBody = "{`"userId`":`"$newUserId`",`"trickId`":`"trick-1`",`"status`":`"unknown_status`"}"

  Invoke-ApiCheck -Name "POST /tricks/trick-1/progress" -Method "POST" -Path "/tricks/trick-1/progress" `
    -JsonBody $progressCreateBody -ExpectedStatuses @(200, 201) -BusinessProcessId "smoke-$runId-prog-create"

  Invoke-ApiCheck -Name "POST /tricks/trick-1/progress (duplicate -> 409)" -Method "POST" -Path "/tricks/trick-1/progress" `
    -JsonBody $progressDupBody -ExpectedStatuses @(409) -BusinessProcessId "smoke-$runId-prog-dup"

  Invoke-ApiCheck -Name "PATCH /tricks/progress" -Method "PATCH" -Path "/tricks/progress" `
    -JsonBody $progressPatchBody -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-prog-patch"

  Invoke-ApiCheck -Name "PATCH /tricks/progress (invalid status -> 400)" -Method "PATCH" -Path "/tricks/progress" `
    -JsonBody $progressBadStatusBody -ExpectedStatuses @(400) -BusinessProcessId "smoke-$runId-prog-bad"

  Invoke-ApiCheck -Name "GET /tricks/users/$newUserId/progress" -Method "GET" -Path "/tricks/users/$newUserId/progress" `
    -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-prog-list"

  # 4. Combos and generator
  $comboId = "smoke-combo-$runId"
  $comboBody = "{`"comboId`":`"$comboId`",`"name`":`"Smoke Combo $runId`",`"trickIds`":[`"trick-1`",`"trick-2`"]}"

  Invoke-ApiCheck -Name "POST /combos" -Method "POST" -Path "/combos" `
    -JsonBody $comboBody -ExpectedStatuses @(200, 201) -BusinessProcessId "smoke-$runId-combo-create"

  Invoke-ApiCheck -Name "GET /combos/$comboId" -Method "GET" -Path "/combos/$comboId" `
    -ExpectedStatuses @(200) -BusinessProcessId "smoke-$runId-combo-get"

  Invoke-ApiCheck -Name "POST /combo-generator" -Method "POST" -Path "/combo-generator" `
    -JsonBody '{"length":3,"save":false}' -ExpectedStatuses @(200, 201) -BusinessProcessId "smoke-$runId-gen"

  Write-Host "`nAll smoke checks passed!" -ForegroundColor Green
}
finally {
  if ($null -ne $serverProc -and -not $serverProc.HasExited) {
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }

  if ($null -eq $prevSqlitePath) {
    Remove-Item Env:SQLITE_PATH -ErrorAction SilentlyContinue
  } else {
    $env:SQLITE_PATH = $prevSqlitePath
  }

  Remove-Item -Force -ErrorAction SilentlyContinue $dbPath, "$dbPath-wal", "$dbPath-shm"
}