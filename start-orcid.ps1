$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$endpoint = 'https://127.0.0.1:8766'
$runtime = 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\python\python.exe'
if (Test-Path '.venv\Scripts\python.exe') { $runtime = (Resolve-Path '.venv\Scripts\python.exe').Path }
elseif (!(Test-Path -LiteralPath $runtime)) { $runtime = 'python' }

$certDirectory = Join-Path $env:LOCALAPPDATA 'Litreva\orcid-tls'
$certPath = Join-Path $certDirectory 'loopback.pem'
$keyPath = Join-Path $certDirectory 'loopback-key.pem'

if (!(Test-Path -LiteralPath $certPath) -or !(Test-Path -LiteralPath $keyPath)) {
    New-Item -ItemType Directory -Path $certDirectory -Force | Out-Null
    $key = [Security.Cryptography.RSA]::Create(2048)
    try {
        $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
            'CN=Litreva Loopback', $key, [Security.Cryptography.HashAlgorithmName]::SHA256,
            [Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $sans = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
        $sans.AddIpAddress([Net.IPAddress]::Loopback)
        $request.CertificateExtensions.Add($sans.Build())
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
        $usage = [Security.Cryptography.OidCollection]::new()
        [void]$usage.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage,$true))
        $issued = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddMonths(11))
        try {
            [IO.File]::WriteAllText($certPath,$issued.ExportCertificatePem())
            [IO.File]::WriteAllText($keyPath,$key.ExportPkcs8PrivateKeyPem())
        } finally { $issued.Dispose() }
    } finally { $key.Dispose() }
}

$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPemFile($certPath,$keyPath)
try {
    if ($certificate.NotAfter -le [DateTime]::Now) { throw "Sertifikat lokal kedaluwarsa. Perbarui sertifikat di $certDirectory." }
    if (!(Test-Path "Cert:\CurrentUser\Root\$($certificate.Thumbprint)")) {
        Write-Host "Litreva perlu mempercayai sertifikat khusus 127.0.0.1 di akun Windows ini."
        Write-Host "Sidik jari sertifikat: $($certificate.Thumbprint)"
        if ((Read-Host 'Ketik YA untuk memasang sertifikat lokal tersebut') -cne 'YA') { throw 'Pemasangan sertifikat dibatalkan.' }
        $store = [Security.Cryptography.X509Certificates.X509Store]::new('Root','CurrentUser')
        $publicCert = [Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem([IO.File]::ReadAllText($certPath))
        try {
            $store.Open([Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
            $store.Add($publicCert)
        } finally { $store.Dispose(); $publicCert.Dispose() }
    }
} finally { $certificate.Dispose() }

$client = (Read-Host 'ORCID Client ID').Trim()
$secret = Read-Host 'ORCID Client Secret' -AsSecureString
if (!$client -or !$secret.Length) { $secret.Dispose(); throw 'Client ID dan Client Secret diperlukan.' }
try {
    $env:LITREVA_ORCID_CLIENT_ID = $client
    $env:LITREVA_ORCID_CLIENT_SECRET = [Net.NetworkCredential]::new('', $secret).Password
    $env:LITREVA_ORCID_REDIRECT_URI = "$endpoint/api/orcid/callback"
    $env:LITREVA_ORCID_SANDBOX = '0'
    Write-Host "Litreva ORCID berjalan di $endpoint. Biarkan jendela ini terbuka."
    & $runtime server.py --port 8766 --tls-cert $certPath --tls-key $keyPath --open
    if ($LASTEXITCODE) { throw "Server Litreva berakhir dengan kode $LASTEXITCODE." }
} finally {
    $secret.Dispose()
    Remove-Item Env:LITREVA_ORCID_CLIENT_SECRET -ErrorAction SilentlyContinue
}
