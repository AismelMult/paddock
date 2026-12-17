param(
  # Carpeta D:\paddock (por defecto, la que contiene windows\scripts).
  [string]$Root = (Join-Path $PSScriptRoot '..\..')
)
# Añade exclusiones de Windows Defender para la carpeta de Paddock y sus datos.
#
# ¿Para qué? Al abrir Paddock.exe después de un reinicio del PC, Windows Defender
# analiza el ejecutable de Electron (~239 MB y sin firma de código) antes de que
# arranque la app: pueden ser varios segundos que NO dependen del código de
# Paddock. Con esta exclusión la apertura vuelve a ser casi instantánea.
#
# Es opcional: ejecútalo en una PowerShell abierta como administrador.
# Para quitarlas:  Remove-MpPreference -ExclusionPath "<ruta>"   (una por ruta)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($Root)
$targets = @(
  $root,
  (Join-Path $root 'Paddock-win'),
  (Join-Path $env:APPDATA 'paddock')
)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host 'Este script necesita una ventana de PowerShell como administrador.' -ForegroundColor Yellow
  exit 1
}
$hasDefender = [bool](Get-Command Add-MpPreference -ErrorAction SilentlyContinue)
if (-not $hasDefender) {
  Write-Host 'No se encontró Windows Defender (Add-MpPreference) en este equipo.' -ForegroundColor Yellow
  exit 1
}
foreach ($path in $targets) {
  if (Test-Path $path) {
    Add-MpPreference -ExclusionPath $path
    Write-Host "Excluido de Defender: $path" -ForegroundColor Green
  } else {
    Write-Host "No existe todavía (se omite): $path" -ForegroundColor DarkGray
  }
}
Write-Host 'Listo. La carpeta de Paddock ya no se analiza en cada apertura.'
