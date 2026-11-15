# setup-tunnel.ps1
# Ensures the "shiplet" Cloudflare tunnel and its DNS routes exist,
# then saves TUNNEL_CRED_FILE as a Windows user env var.

$TunnelName = "shiplet"
$Hostnames  = @("shiplet.mdpahlovi.com", "shiplet-api.mdpahlovi.com")
$CfDir      = Join-Path $env:USERPROFILE ".cloudflared"

function Assert-Ok($message) {
    if ($LASTEXITCODE -ne 0) { throw $message }
}

function Get-Tunnel {
    $json = cloudflared tunnel list --name $TunnelName --output json
    Assert-Ok "Failed to list tunnels"
    if (-not $json) { return $null }
    return ($json | ConvertFrom-Json) | Where-Object { $_.name -eq $TunnelName } | Select-Object -First 1
}

# 0. Login if cert.pem is missing
if (-not (Test-Path (Join-Path $CfDir "cert.pem"))) {
    Write-Host "No cert.pem found. Logging in..."
    cloudflared tunnel login
    Assert-Ok "cloudflared login failed"
}

# 1. Check if the tunnel exists, create it if not
$tunnel = Get-Tunnel
if ($tunnel) {
    Write-Host "Tunnel '$TunnelName' already exists ($($tunnel.id))"
} else {
    Write-Host "Creating tunnel '$TunnelName'..."
    cloudflared tunnel create $TunnelName
    Assert-Ok "Failed to create tunnel"
    $tunnel = Get-Tunnel
    if (-not $tunnel) { throw "Tunnel was created but could not be found" }
}

$TunnelId  = $tunnel.id
$CredsPath = Join-Path $CfDir "$TunnelId.json"

# The credentials file is only written when the tunnel is created
if (-not (Test-Path $CredsPath)) {
    throw "Tunnel exists but credentials file is missing: $CredsPath`nCopy it from the machine that created the tunnel, or delete and recreate the tunnel."
}

# 2. Make sure each DNS record points at the tunnel
# --overwrite-dns creates the record, or updates it if it already exists
foreach ($hostname in $Hostnames) {
    Write-Host "Routing $hostname -> $TunnelName"
    cloudflared tunnel route dns --overwrite-dns $TunnelName $hostname
    Assert-Ok "Failed to route DNS for $hostname"
}

# 3. Save TUNNEL_CRED_FILE so that cloudflared reads it automatically
[Environment]::SetEnvironmentVariable("TUNNEL_CRED_FILE", $CredsPath, "User")
$env:TUNNEL_CRED_FILE = $CredsPath

Write-Host ""
Write-Host "Done."
Write-Host "  TUNNEL_CRED_FILE = $CredsPath"
Write-Host ""
Write-Host "Open a new terminal for the env vars to take effect, then run:"
Write-Host "  cloudflared tunnel --config ./cloudflared.yml run $TunnelName"