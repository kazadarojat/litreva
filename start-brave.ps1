# Nyalakan Litreva lalu buka di Brave. Dipakai oleh shortcut Desktop.
try {
    $ErrorActionPreference = 'Stop'
    $brave = $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA |
        ForEach-Object { Join-Path $_ 'BraveSoftware\Brave-Browser\Application\brave.exe' } |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if (!$brave) { throw 'Brave tidak ditemukan.' }

    # Bila Litreva sudah berjalan, cukup buka tabnya.
    $used = @((Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue).LocalPort)
    foreach ($port in 8765..8775) {
        if ($used -notcontains $port) { continue }
        try {
            if ((Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2).app -eq 'Litreva') {
                Start-Process $brave "http://localhost:$port"
                exit 0
            }
        } catch { }
    }
    # Alamat yang tetap membuat Brave mengingat login dan pengaturan (tersimpan per alamat dan port).
    $free = @(8767) + (8765..8775) | Where-Object { $used -notcontains $_ } | Select-Object -First 1
    if (!$free) { throw 'Port 8765-8775 sedang dipakai semua.' }

    # server.py --open memakai variabel BROWSER milik Python.
    $env:BROWSER = '"' + $brave.Replace('\', '/') + '" %s'
    & (Join-Path $PSScriptRoot 'start.ps1') -Port $free
    if ($LASTEXITCODE) { throw "Litreva berhenti dengan kode $LASTEXITCODE." }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show("$_", 'Litreva gagal dijalankan') | Out-Null
    exit 1
}
