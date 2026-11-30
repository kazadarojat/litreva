$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$url = 'http://127.0.0.1:8765'
try {
    $running = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
    if ($running.app -eq 'Litreva') { Start-Process $url; exit 0 }
} catch { }
$bundled = 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\python\python.exe'
if (Test-Path '.venv\Scripts\python.exe') { $runtime = '.venv\Scripts\python.exe' }
elseif (Test-Path -LiteralPath $bundled) { $runtime = $bundled }
else { $runtime = 'python' }
& $runtime -c "import pypdf, docx, pptx"
if ($LASTEXITCODE -ne 0) {
    & $runtime -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Pasang Python 3.11 atau lebih baru, lalu jalankan kembali.' }
    $runtime = '.venv\Scripts\python.exe'
    & $runtime -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Instalasi pustaka gagal. Periksa koneksi internet.' }
}
Write-Host "Litreva berjalan di $url. Tutup jendela ini untuk menghentikan aplikasi."
& $runtime server.py --open
