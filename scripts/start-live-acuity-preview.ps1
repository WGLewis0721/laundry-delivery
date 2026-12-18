# Requires PowerShell 7. The API key and coupon are passed only to the local Node child process.
$ErrorActionPreference = 'Stop'
$previewPort = 8793
$projectPath = Split-Path -Parent $PSScriptRoot
$nodePath = (Get-Command node -CommandType Application).Source
$localState = Join-Path $env:LOCALAPPDATA 'SoapboxCaddie\LiveBookingPreview'
$couponFile = Join-Path $localState 'prepared-small-coupon.txt'

if (Get-NetTCPConnection -LocalPort $previewPort -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 8793 is already in use. Close the existing live booking preview before starting another.'
}

function Read-PreviewSecret([string] $Label) {
    $secureValue = Read-Host $Label -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

Write-Host 'Soapbox Caddie live-site test. Only the Small Bag coupon and a single appointment can be used.'
Write-Host 'In Acuity, find your user ID and API key under Integrations and View Credentials.'
$acuityUser = (Read-Host 'Acuity numeric user ID').Trim()
if ($acuityUser -notmatch '^\d+$') { throw 'Enter the numeric Acuity user ID.' }
$acuityKey = Read-PreviewSecret 'Acuity API key'
if ([string]::IsNullOrWhiteSpace($acuityKey)) { throw 'An Acuity API key is required.' }
$testEmail = (Read-Host 'Email for this one test appointment').Trim()
if ($testEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw 'Enter a valid email address.' }

if (Test-Path -LiteralPath $couponFile) {
    $testCoupon = (Get-Content -Raw -LiteralPath $couponFile).Trim()
    Write-Host 'A prepared Small Bag coupon is available for this test.'
} else {
    $testCoupon = Read-PreviewSecret 'Single-use 100% Acuity coupon for Small Bag Pickup'
}
if ([string]::IsNullOrWhiteSpace($testCoupon)) { throw 'A full-discount test coupon is required.' }

$linkKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)).ToLowerInvariant()
$childSettings = [Diagnostics.ProcessStartInfo]::new()
$childSettings.FileName = $nodePath
$childSettings.WorkingDirectory = $projectPath
$childSettings.UseShellExecute = $false
$childSettings.ArgumentList.Add((Join-Path $projectPath 'server\index.mjs'))
$childSettings.Environment['PORT'] = [string] $previewPort
$childSettings.Environment['BOOKING_HOST'] = '127.0.0.1'
$childSettings.Environment['BOOKING_MODE'] = 'coupon-test'
$childSettings.Environment['BOOKING_TEST_PLAN'] = 'small'
[void] $childSettings.Environment.Remove('BOOKING_TEST_DATETIME')
$childSettings.Environment['BOOKING_TEST_EMAIL'] = $testEmail
$childSettings.Environment['BOOKING_STATE_DIR'] = Join-Path $localState 'attempts'
$childSettings.Environment['BOOKING_PREVIEW_KEY'] = $linkKey
$childSettings.Environment['ACUITY_USER_ID'] = $acuityUser
$childSettings.Environment['ACUITY_API_KEY'] = $acuityKey
$childSettings.Environment['ACUITY_TEST_CERTIFICATE'] = $testCoupon

$bookingProcess = [Diagnostics.Process]::Start($childSettings)
try {
    $previewOrigin = 'https://wglewis0721.github.io'
    $healthUrl = 'http://127.0.0.1:8793/laundry-delivery/api/booking/status'
    $headers = @{ Origin = $previewOrigin; 'X-Soapbox-Preview-Key' = $linkKey }
    $startupLimit = (Get-Date).AddSeconds(8)
    $ready = $false
    do {
        if ($bookingProcess.HasExited) { throw 'The local Node server failed to start.' }
        try {
            $response = Invoke-RestMethod -Uri $healthUrl -Method Post -Headers $headers -ContentType 'application/json' `
                -Body '{"key":"00000000-0000-4000-8000-000000000000"}' -TimeoutSec 2
            $ready = $response.status -eq 'missing'
        } catch { Start-Sleep -Milliseconds 200 }
    } until ($ready -or (Get-Date) -gt $startupLimit)
    if (!$ready) { throw 'The local preview did not respond.' }

    $datesUrl = 'http://127.0.0.1:8793/laundry-delivery/api/booking/dates'
    $month = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::UtcNow, 'Central Standard Time').ToString('yyyy-MM')
    $availability = @{ plan = 'small'; zip = '36106'; month = $month } | ConvertTo-Json -Compress
    try {
        Invoke-RestMethod -Uri $datesUrl -Method Post -Headers $headers -ContentType 'application/json' `
            -Body $availability -TimeoutSec 12 | Out-Null
    } catch {
        throw 'Acuity did not return live availability. Check the API credentials and integration access.'
    }

    Write-Host 'When Chrome asks, allow this site to connect to the local preview. Keep this window open during the test.'
    $previewLink = $previewOrigin + '/laundry-delivery/schedule.html?zip=36106#local-booking=' + $linkKey
    Start-Process $previewLink
    $bookingProcess.WaitForExit()
} finally {
    if (!$bookingProcess.HasExited) { $bookingProcess.Kill($true) }
    $bookingProcess.Dispose()
}
