param(
    [string]$Python = 'python',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\output\Litreva-Desktop'),
    [string]$BuildTools = (Join-Path $PSScriptRoot '.build-tools'),
    [string]$ExistingData
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
$workPath = Join-Path $PSScriptRoot '.windows-build'
New-Item -ItemType Directory -Path $outputPath,$workPath -Force | Out-Null

if ($ExistingData) {
    $dataPath = (Resolve-Path -LiteralPath $ExistingData).Path
    if (!(Test-Path -LiteralPath (Join-Path $dataPath 'workspace.sqlite'))) {
        throw 'Folder data yang dipilih belum berisi workspace.sqlite.'
    }
}
$savedPythonPath = $env:PYTHONPATH
try {
    if (Test-Path -LiteralPath $BuildTools) {
        $env:PYTHONPATH = if ($savedPythonPath) { "$BuildTools;$savedPythonPath" } else { $BuildTools }
    }
    $pythonLicense = & $Python -c "from pathlib import Path; import sys; print(Path(sys.base_prefix) / 'LICENSE.txt')"
    if ($LASTEXITCODE) { throw 'Python untuk build belum bisa dijalankan.' }
    $sslRejectedCAs = & $Python -c "from pathlib import Path; import ssl; print(Path(ssl.__file__).with_name('codex-rejected-cas.pem'))"
    if ($LASTEXITCODE) { throw 'Berkas sertifikat Python tidak dapat diperiksa.' }
    $parts = @(
        '--noconfirm','--onefile','--windowed','--name','Litreva',
        '--distpath',$outputPath,'--workpath',$workPath,'--specpath',$workPath,
        '--add-data',"$((Resolve-Path -LiteralPath 'static').Path):static",
        '--add-data',"$((Resolve-Path -LiteralPath 'plagcheck_worker.py').Path):.",
        '--add-data',"$((Resolve-Path -LiteralPath 'semantic.py').Path):.",
        '--add-data',"$((Resolve-Path -LiteralPath 'intelligence.py').Path):.",
        '--copy-metadata','pypdf','--copy-metadata','python-docx','--copy-metadata','python-pptx',
        '--copy-metadata','lxml','--copy-metadata','Pillow'
    )
    if (Test-Path -LiteralPath $sslRejectedCAs) { $parts += @('--add-data',"${sslRejectedCAs}:.") }
    if (Test-Path -LiteralPath $pythonLicense) { $parts += @('--add-data',"${pythonLicense}:licenses") }
    if (Test-Path -LiteralPath 'windows/Litreva.ico') { $parts += @('--icon',(Resolve-Path -LiteralPath 'windows/Litreva.ico').Path) }
    & $Python -m PyInstaller @parts 'windows_desktop.py'
    if ($LASTEXITCODE) { throw 'Build Litreva.exe gagal.' }
} finally {
    $env:PYTHONPATH = $savedPythonPath
}
if ($ExistingData) {
    [IO.File]::WriteAllText((Join-Path $outputPath 'Litreva.ini'),"[workspace]`r`ndata_directory=$dataPath`r`n")
}
Write-Host "Aplikasi Windows tersedia di $(Join-Path $outputPath 'Litreva.exe')"
