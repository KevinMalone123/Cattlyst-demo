Write-Host "Starting ClickHouse via Docker..." -ForegroundColor Cyan
$env:CLICKHOUSE_USER = "app_user"
$env:CLICKHOUSE_PASSWORD = "app_pass"
$env:CLICKHOUSE_DB = "cattlyst"
docker compose up -d
if ($LASTEXITCODE -ne 0) {
  Write-Host "Docker compose failed. Make sure Docker Desktop is running." -ForegroundColor Red
  exit 1
}

Write-Host "Waiting for ClickHouse on port 8123..." -ForegroundColor Cyan
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $pair = "app_user:app_pass"
    $bytes = [System.Text.Encoding]::ASCII.GetBytes($pair)
    $token = [Convert]::ToBase64String($bytes)
    $headers = @{ Authorization = "Basic $token" }
    $result = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8123/?query=SELECT%201" -Headers $headers -TimeoutSec 2
    if ($result.Content.Trim() -eq "1") {
      $ready = $true
      break
    }
  } catch {
    Start-Sleep -Seconds 2
  }
}

if (-not $ready) {
  Write-Host "ClickHouse did not become ready." -ForegroundColor Red
  exit 1
}

Write-Host "Importing demo CSVs..." -ForegroundColor Cyan
python ingest_demo.py --reset
if ($LASTEXITCODE -ne 0) {
  Write-Host "Import failed." -ForegroundColor Red
  exit 1
}

Write-Host "Starting dashboard on http://127.0.0.1:8000" -ForegroundColor Green
python -u app.py
