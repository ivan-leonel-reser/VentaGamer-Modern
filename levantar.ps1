#Requires -Version 5.1
<#
  Levanta VentaGamer completo en Docker en Windows (BD SQL Server + API + frontend + Ollama).
  Uso (PowerShell, desde esta carpeta):   .\levantar.ps1            (con el asistente IA)
                                          .\levantar.ps1 -SinIA     (sin bajar el modelo de IA, ~2 GB)
  O doble click en levantar.cmd.
  Requisitos: Docker Desktop corriendo (con WSL 2), 8 GB de RAM libres, puertos 8080/5050/1434/11434 libres.
#>
param([switch]$SinIA)

$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

function Info([string]$m) { Write-Host "==> $m" -ForegroundColor Green }
function Warn([string]$m) { Write-Host "==> $m" -ForegroundColor Yellow }

# 1. Docker
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker no responde. Abri Docker Desktop, espera a que diga 'Engine running' y volve a correr este script." -ForegroundColor Red
    exit 1
}

# 2. .env con secretos aleatorios (solo se generan los que falten; nunca se pisan)
function New-Secret([int]$Length) {
    $bytes = New-Object byte[] 64
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[/+=]', '').Substring(0, $Length)
}
if (-not (Test-Path .env)) { New-Item -Path .env -ItemType File | Out-Null }
function Set-EnvVar([string]$Name, [string]$Value) {
    if (-not (Select-String -Path .env -Pattern "^$Name=." -Quiet)) {
        $raw = Get-Content -Path .env -Raw
        if ($raw -and -not $raw.EndsWith("`n")) { Add-Content -Path .env -Value '' -Encoding ascii }
        Add-Content -Path .env -Value "$Name=$Value" -Encoding ascii
        Info "Generado $Name en .env"
    }
}
# La password del sa exige mayuscula, minuscula, numero y simbolo.
Set-EnvVar 'MSSQL_SA_PASSWORD' ("Vg" + (New-Secret 24) + "!9a")
Set-EnvVar 'JWT_SIGNING_KEY' (New-Secret 64)
Set-EnvVar 'MAINTENANCE_HMAC_KEY' (New-Secret 64)
Set-EnvVar 'RABBITMQ_PASSWORD' (New-Secret 24)
# Demo local (entrega academica): usuarios con passwords conocidas (ver LEEME-PROFESOR.md).
Set-EnvVar 'SEED_ADMIN_PASSWORD' 'Admin123!'
Set-EnvVar 'SEED_DEMO_USERS' 'true'
Set-EnvVar 'OLLAMA_MODEL' 'qwen2.5:3b'

# 3. Contenedores
Info "Construyendo e iniciando contenedores (la primera vez tarda varios minutos: baja imagenes y compila)..."
docker compose up -d --build --wait
if ($LASTEXITCODE -ne 0) {
    Write-Host "Fallo docker compose. Mira los logs con: docker compose logs backend" -ForegroundColor Red
    exit 1
}

# 4. Modelo de IA (opcional)
if (-not $SinIA) {
    $model = ((Select-String -Path .env -Pattern '^OLLAMA_MODEL=(.+)$').Matches[0].Groups[1].Value).Trim()
    docker exec ventagamer-ollama ollama show $model *> $null
    if ($LASTEXITCODE -ne 0) {
        Info "Descargando el modelo de IA $model (unos 2 GB, una sola vez)..."
        docker exec ventagamer-ollama ollama pull $model
    }
} else {
    Warn "Sin modelo de IA: el chat 'GG' va a figurar offline; el resto funciona igual."
}

Write-Host ""
Info "VentaGamer esta online:"
Write-Host "  Sitio:       http://localhost:8080"
Write-Host "  API health:  http://localhost:5050/api/health"
Write-Host ""
Write-Host "  Usuarios:    admin/Admin123!  cliente/Cliente123!  juan/Juan123!  webmaster/WebMaster123!  tester/Tester123!"
Write-Host ""
Write-Host "  Detener:     docker compose down        Borrar todo (incluida la BD): docker compose down -v"
Start-Process "http://localhost:8080"
