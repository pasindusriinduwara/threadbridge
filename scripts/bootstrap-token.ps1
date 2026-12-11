param(
    [ValidateSet('Status', 'Import', 'Rotate', 'Verify')]
    [string]$Action = 'Status',
    [switch]$ApproveRotation
)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $repository 'apps/backend/.env'

function Invoke-BootstrapWorkflow {
    if ($env:OS -ne 'Windows_NT') { throw 'This workflow requires Windows DPAPI.' }
    $configuration = [IO.File]::ReadAllText($envPath)
    if ($env:NODE_ENV -and $env:NODE_ENV -ne 'development') {
        throw 'This workflow is restricted to local development.'
    }
    $environmentMatch = [regex]::Match($configuration, '(?m)^NODE_ENV\s*=\s*["'']?([^\s"''#]+)')
    if ($environmentMatch.Success -and $environmentMatch.Groups[1].Value -ne 'development') {
        throw 'This workflow is restricted to local development.'
    }
    $hashPattern = '(?m)^AUTH_BOOTSTRAP_TOKEN_HASH\s*=\s*["'']?([a-fA-F0-9]{64})["'']?\s*$'
    $hashMatches = [regex]::Matches($configuration, $hashPattern)
    if ($hashMatches.Count -ne 1) { throw 'Expected exactly one valid bootstrap hash in the development environment file.' }
    $sha = [Security.Cryptography.SHA256]::Create()
    $repositoryKey = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($repository.ToLowerInvariant()))).Replace('-', '').Substring(0, 16)
    $vaultDirectory = Join-Path $env:LOCALAPPDATA 'ThreadBridge'
    $vaultPath = Join-Path $vaultDirectory "bootstrap-$repositoryKey.dpapi"
    $secret = $null
    $token = $null
    $pointer = [IntPtr]::Zero
    try {
        if ($Action -eq 'Status') {
            Write-Output "Encrypted bootstrap token present: $(Test-Path -LiteralPath $vaultPath)"
            return
        }
        if ($Action -eq 'Rotate') {
            if (-not $ApproveRotation) { throw 'Rotation requires explicit approval and -ApproveRotation.' }
            $bytes = New-Object byte[] 32
            $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
            try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
            $token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
            [Array]::Clear($bytes, 0, $bytes.Length)
            $secret = ConvertTo-SecureString -String $token -AsPlainText -Force
        } elseif ($Action -eq 'Import') {
            $secret = Read-Host 'Enter the existing bootstrap token (hidden)' -AsSecureString
        } else {
            if (-not (Test-Path -LiteralPath $vaultPath)) { throw 'No encrypted token is available. Import the existing token or obtain approval for rotation.' }
            $secret = ConvertTo-SecureString -String ([IO.File]::ReadAllText($vaultPath))
        }
        if ($null -eq $token) {
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
            $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        }
        if ($token -cnotmatch '^[A-Za-z0-9_-]{43}$') { throw 'The bootstrap token must contain 43 base64url characters.' }
        $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($token))).Replace('-', '').ToLowerInvariant()
        if ($Action -ne 'Rotate' -and $hash -ne $hashMatches[0].Groups[1].Value.ToLowerInvariant()) {
            throw 'The encrypted or supplied token does not match the configured bootstrap hash.'
        }
        if ($Action -in @('Import', 'Rotate')) {
            [IO.Directory]::CreateDirectory($vaultDirectory) | Out-Null
            # Without a key argument, Windows binds encryption to the current user and computer.
            $encrypted = ConvertFrom-SecureString -SecureString $secret
            [IO.File]::WriteAllText($vaultPath, $encrypted)
            if ($Action -eq 'Rotate') {
                $updated = [regex]::Replace($configuration, $hashPattern, "AUTH_BOOTSTRAP_TOKEN_HASH=$hash")
                [IO.File]::WriteAllText($envPath, $updated, (New-Object Text.UTF8Encoding $false))
                Write-Output 'Development bootstrap token rotated and stored with Windows DPAPI. Restart any running backend to load the new hash.'
            } else {
                Write-Output 'Bootstrap token validated and stored with Windows DPAPI.'
            }
        } else {
            # Pipe the token through stdin; never put it in command arguments or output.
            $token | & node (Join-Path $PSScriptRoot 'verify-device-registration.cjs')
            if ($LASTEXITCODE -ne 0) { throw 'Live device registration verification failed. See the sanitized result above.' }
        }
    } finally {
        if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
        if ($secret) { $secret.Dispose() }
        $token = $null
        $hash = $null
        $configuration = $null
        $sha.Dispose()
    }
}

try { Invoke-BootstrapWorkflow } catch {
    # Do not render exception objects, which can include credential-bearing command data.
    Write-Output 'Bootstrap workflow failed. Check the selected action, development configuration, token availability, and Windows user account.'
    exit 1
}
