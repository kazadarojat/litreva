param([int]$Port = 8765)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$url = "http://127.0.0.1:$Port"
try {
    $running = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
    if ($running.app -eq 'Litreva') { Start-Process $url; exit 0 }
} catch { }

# Cari Python 3.11+. Alias "python" dari Microsoft Store gagal pada uji versi ini.
function Test-Python($path) {
    if (!$path) { return $false }
    try {
        & $path -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" 2>$null
        return $LASTEXITCODE -eq 0
    } catch { return $false }
}

$venv = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (!(Test-Python $venv)) {
    $candidates = @((Get-Command python, python3 -ErrorAction SilentlyContinue).Source)
    $candidates += 'Python314', 'Python313', 'Python312', 'Python311' |
        ForEach-Object { Join-Path $env:LOCALAPPDATA "Programs\Python\$_\python.exe" }
    $base = $candidates | Where-Object { Test-Python $_ } | Select-Object -First 1
    if (!$base) { throw 'Pasang Python 3.11 atau lebih baru dari python.org, lalu jalankan kembali.' }
    & $base -m venv --clear .venv
    if ($LASTEXITCODE -ne 0) { throw 'Lingkungan Python .venv gagal dibuat.' }
}

$ErrorActionPreference = 'Continue'
& $venv -c "import pypdf, docx, pptx, PIL, reportlab" 2>$null
$missing = $LASTEXITCODE -ne 0
$ErrorActionPreference = 'Stop'
if ($missing) {
    & $venv -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Instalasi pustaka gagal. Periksa koneksi internet.' }
}
Write-Host "Litreva berjalan di $url. Tutup jendela ini untuk menghentikan aplikasi."
& $venv server.py --open --port $Port
