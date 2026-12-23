# Abre la central de Servicios Ghost con los pedidos reales de la tienda (copia de solo lectura).
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Set-Location $raiz

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Host 'Falta Node.js. Instálalo desde https://nodejs.org y vuelve a abrir este archivo.'; Read-Host 'Enter para salir'; exit 1 }
$mayor = [int]((node -v).TrimStart('v').Split('.')[0])
if ($mayor -lt 22) { Write-Host "Node $((node -v)) es muy viejo. Se necesita la versión 22 o más nueva."; Read-Host 'Enter para salir'; exit 1 }

$env:GHOST_LAB_ORIGINAL_MAP = Join-Path $env:USERPROFILE 'Downloads\Mapa-Cartagena-del-Chaira.html'
if (-not (Test-Path $env:GHOST_LAB_ORIGINAL_MAP)) { Write-Host "No encontré el mapa en $($env:GHOST_LAB_ORIGINAL_MAP)"; Read-Host 'Enter para salir'; exit 1 }
$env:GHOST_REAL_URL = 'https://pljbshoffskusdvjmidv.supabase.co'

# La clave se guarda cifrada con tu usuario de Windows: solo esta cuenta de este computador puede leerla.
$carpeta = Join-Path $raiz 'lab\.local'
New-Item -ItemType Directory -Force $carpeta | Out-Null
$archivo = Join-Path $carpeta 'clave-supabase.txt'
if ($args -contains '-nuevaclave' -and (Test-Path $archivo)) { Remove-Item $archivo }
if (-not (Test-Path $archivo)) {
  Write-Host ''
  Write-Host 'Pega la clave secreta de Supabase (Project Settings > API Keys > Secret keys).'
  Write-Host 'No se ve mientras la pegas. Se guarda cifrada solo en este computador.'
  $segura = Read-Host 'Clave' -AsSecureString
  $segura | ConvertFrom-SecureString | Set-Content $archivo
}
$segura = Get-Content $archivo | ConvertTo-SecureString
$env:GHOST_REAL_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura))

Start-Process cmd -ArgumentList '/c timeout /t 3 >nul & start "" http://127.0.0.1:4327/' -WindowStyle Hidden
Write-Host ''
Write-Host 'Central abierta en http://127.0.0.1:4327 . Deja esta ventana abierta; ciérrala para apagar la central.'
node lab/server.js --port=4327
Read-Host 'La central se detuvo. Enter para cerrar'
