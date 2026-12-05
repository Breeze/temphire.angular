<#
.SYNOPSIS
    Creates what compose.yaml needs and the repository doesn't hold - passwords and certificates -
    in a folder outside the repository: ~/.temphire/docker by default.

    temphire.angular and temphire.react have the same script and read the same folder, so the
    secrets are created once, by either one, and both compose files use them.

.DESCRIPTION
    - sql.env: the SQL Server sa password, for the sql container.
    - app.env: the app container's secrets - its connection strings (with that password) and the
      certificate passwords - and where to add Quinn's Claude settings.
    - certs/https.pfx: the ASP.NET Core development certificate (CN=localhost), which Windows
      trusts once `dotnet dev-certs https --trust` has run, so the browser accepts
      https://localhost:8443 (Angular) and :8444 (React).  certs/trusted/localhost.crt is its public part, for the container.
    - certs/signing.pfx and encryption.pfx: self-signed keys for OpenIddict's tokens.

    The .env files are kept if they exist; delete them to start over (and `docker compose down -v`:
    SQL Server keeps the sa password it started with).  The Claude API key is not handled here: to
    use Claude in the container, add Agent__Provider=Claude and Agent__Claude__ApiKey=... to app.env.

.PARAMETER Path
    The folder for the secrets.  Defaults to $env:TEMPHIRE_DOCKER_SECRETS, else ~/.temphire/docker;
    compose.yaml looks in the same places.

.PARAMETER Force
    Recreate the certificates even if they exist.  (A new signing key signs out everyone.)
#>
param(
    [string]$Path = $(if ($env:TEMPHIRE_DOCKER_SECRETS) { $env:TEMPHIRE_DOCKER_SECRETS } else { Join-Path $HOME '.temphire/docker' }),
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
# Relative to PowerShell's current location (.NET's GetFullPath would use the process's instead).
$Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path).TrimEnd('\', '/')
if (($Path + '\').StartsWith($repo.TrimEnd('\') + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "$Path is inside the repository; keep the secrets outside it."
}
$certs = Join-Path $Path 'certs'
$sqlEnv = Join-Path $Path 'sql.env'
$appEnv = Join-Path $Path 'app.env'
New-Item -ItemType Directory -Force $certs | Out-Null

function New-Password([int]$length = 24) {
    # Letters and digits, plus one of each kind SQL Server's policy wants; no characters that need
    # quoting in a connection string or an env file.
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
    $bytes = New-Object byte[] $length
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $body = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
    return "Th$body" + '9a'
}

function Read-EnvFile([string]$file) {
    $values = @{}
    foreach ($line in Get-Content $file) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $values[$matches[1]] = $matches[2] }
    }
    return $values
}

# ---- sql.env and app.env --------------------------------------------------------------------------
if ((Test-Path $sqlEnv) -ne (Test-Path $appEnv)) {
    throw "Only one of sql.env and app.env exists in $Path; delete it to start over."
}
if (-not (Test-Path $appEnv)) {
    $sa = New-Password
    $database = "Server=sql;User Id=sa;Password=$sa;TrustServerCertificate=True;MultipleActiveResultSets=True"
    $oauth = New-Password
    @(
        "# TempHire in Docker, the sql container; created by docker/New-TempHireSecrets.ps1."
        "MSSQL_SA_PASSWORD=$sa"
    ) | Set-Content -Encoding ascii $sqlEnv
    @(
        "# TempHire in Docker, the app container; created by docker/New-TempHireSecrets.ps1."
        "ConnectionStrings__TempHire=$database;Database=TempHire"
        "ConnectionStrings__TempHireIdentity=$database;Database=TempHireIdentity"
        "ASPNETCORE_Kestrel__Certificates__Default__Password=$(New-Password)"
        "OAuth__SigningCertificate__Password=$oauth"
        "OAuth__EncryptionCertificate__Password=$oauth"
        "# Quinn uses Ollama on this machine.  For Claude, uncomment these and add your key:"
        "# Agent__Provider=Claude"
        "# Agent__Claude__ApiKey="
    ) | Set-Content -Encoding ascii $appEnv
    Write-Host "Created sql.env and app.env in $Path"
} else {
    Write-Host "sql.env and app.env exist in $Path; keeping them"
}
$values = Read-EnvFile $appEnv
$httpsPassword = $values['ASPNETCORE_Kestrel__Certificates__Default__Password']
$oauthPassword = $values['OAuth__SigningCertificate__Password']

# ---- HTTPS: the development certificate --------------------------------------------------------
$https = Join-Path $certs 'https.pfx'
if ($Force -or -not (Test-Path $https)) {
    dotnet dev-certs https --check --quiet
    if ($LASTEXITCODE -ne 0) {
        Write-Host "No ASP.NET Core development certificate yet; creating and trusting one (Windows asks to confirm)."
        dotnet dev-certs https --trust
    }
    dotnet dev-certs https --export-path $https --password $httpsPassword --format Pfx
    if ($LASTEXITCODE -ne 0) { throw "dotnet dev-certs couldn't export the certificate." }
    Write-Host "Exported the development certificate to certs/https.pfx"
}

# The same certificate's public part, for the container to trust: Quinn calls the server's own
# /mcp at https://localhost:8443 (or 8444) from inside the container, where Windows' trust doesn't reach.
$trusted = Join-Path $certs 'trusted'
New-Item -ItemType Directory -Force $trusted | Out-Null
$publicCert = Join-Path $trusted 'localhost.crt'
if ($Force -or -not (Test-Path $publicCert)) {
    $pfx = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($https, $httpsPassword)
    $pem = "-----BEGIN CERTIFICATE-----`n" +
        [Convert]::ToBase64String($pfx.RawData, [Base64FormattingOptions]::InsertLineBreaks).Replace("`r`n", "`n") +
        "`n-----END CERTIFICATE-----`n"
    [System.IO.File]::WriteAllText($publicCert, $pem)
    Write-Host "Wrote its public part to certs/trusted/localhost.crt"
}

# ---- OpenIddict: signing and encryption keys -----------------------------------------------------
function New-OAuthCertificate([string]$file, [string]$subject, $usage) {
    $rsa = [System.Security.Cryptography.RSA]::Create(2048)
    $request = New-Object System.Security.Cryptography.X509Certificates.CertificateRequest(
        $subject, $rsa,
        [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $request.CertificateExtensions.Add(
        (New-Object System.Security.Cryptography.X509Certificates.X509KeyUsageExtension($usage, $true)))
    $now = [DateTimeOffset]::UtcNow
    $certificate = $request.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(2))
    $bytes = $certificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $oauthPassword)
    [System.IO.File]::WriteAllBytes($file, $bytes)
}

$usage = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]
foreach ($cert in @(
        @{ File = 'signing.pfx'; Subject = 'CN=TempHire OAuth signing'; Usage = $usage::DigitalSignature },
        @{ File = 'encryption.pfx'; Subject = 'CN=TempHire OAuth encryption'; Usage = $usage::KeyEncipherment })) {
    $file = Join-Path $certs $cert.File
    if ($Force -or -not (Test-Path $file)) {
        New-OAuthCertificate $file $cert.Subject $cert.Usage
        Write-Host "Created certs/$($cert.File)"
    }
}

Write-Host "Done.  Next: docker compose up --build -d"
if ($Path -ne [System.IO.Path]::GetFullPath((Join-Path $HOME '.temphire/docker')) -and $Path -ne $env:TEMPHIRE_DOCKER_SECRETS) {
    Write-Host "compose.yaml looks in ~/.temphire/docker: set TEMPHIRE_DOCKER_SECRETS=$Path first."
}
