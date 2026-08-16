# Export the full vocabulary table from Supabase into vocabulary.json,
# in the same shape generate_tts.py expects: { "vocabulary": [ ... ] }
# Credentials are read from app/index.html so there is only one copy of them.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$html = Get-Content (Join-Path $root 'app\index.html') -Raw -Encoding UTF8

$url = [regex]::Match($html, "SB_URL\s*=\s*'([^']+)'").Groups[1].Value
$key = [regex]::Match($html, "SB_KEY\s*=\s*'([^']+)'").Groups[1].Value
if (-not $url -or -not $key) { throw 'Could not read SB_URL / SB_KEY from app/index.html' }

# Keep the server's raw JSON array and splice it in as text. Round-tripping it
# through ConvertTo-Json mangles the array into a PSObject wrapper under PS 5.1,
# which made generate_tts.py choke on 'str' object has no attribute get.
$resp = Invoke-WebRequest -Method Get `
  -Uri "$url/rest/v1/vocabulary?select=*&order=id" `
  -Headers @{ apikey = $key; Authorization = "Bearer $key" } `
  -UseBasicParsing
$rawArray = $resp.Content

$stamp = Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK'
$json = '{"version":"1.0","exported_at":"' + $stamp + '","vocabulary":' + $rawArray + '}'

$out = Join-Path $root 'vocabulary.json'
[System.IO.File]::WriteAllText($out, $json, (New-Object System.Text.UTF8Encoding($false)))

$rows = $rawArray | ConvertFrom-Json
Write-Output ("rows: " + $rows.Count)
Write-Output ("with example: " + (@($rows | Where-Object { $_.example }).Count))
Write-Output ("with collocation: " + (@($rows | Where-Object { $_.collocation }).Count))
Write-Output ("written: " + $out)
