param([switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$address = 'http://127.0.0.1:8765'
$program = Join-Path $PSScriptRoot 'LitrevaBrowser.exe'

function Test-Litreva {
    try {
        return (Invoke-RestMethod "$address/api/health" -TimeoutSec 2).app -eq 'Litreva'
    } catch {
        return $false
    }
}

try {
    if (!(Test-Litreva)) {
        Start-Process -FilePath $program -ArgumentList '--serve-only','--port','8765' -WindowStyle Hidden
        $ready = $false
        foreach ($attempt in 1..25) {
            Start-Sleep -Milliseconds 500
            if (Test-Litreva) { $ready = $true; break }
        }
        if (!$ready) { throw 'Litreva belum bisa berjalan di port 8765.' }
    }
    if (!$NoOpen) { Start-Process $address }
} catch {
    if ($NoOpen) { throw }
    $shell = New-Object -ComObject WScript.Shell
    [void]$shell.Popup($_.Exception.Message, 0, 'Litreva', 16)
    exit 1
}
