param(
  [string]$Exe = 'D:\paddock\Paddock-win\Paddock.exe',
  [int]$Runs = 4
)
# Mide el tiempo real desde que se lanza el proceso hasta que la ventana es visible,
# usando la traza interna de Paddock (PADDOCK_TRACE=1) para separar la carga previa
# del motor (sistema operativo / antivirus) del arranque de la propia app.
$traceFile = Join-Path $env:APPDATA 'paddock\startup-trace.log'
$env:PADDOCK_TRACE = '1'
for ($i = 1; $i -le $Runs; $i++) {
  if (Test-Path $traceFile) { Remove-Item $traceFile -Force -ErrorAction SilentlyContinue }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $Exe -PassThru
  $shownAt = $null
  $traceMs = $null
  while ($sw.ElapsedMilliseconds -lt 30000) {
    if (Test-Path $traceFile) {
      $line = Get-Content $traceFile -ErrorAction SilentlyContinue | Select-String -Pattern 'window\.shown' | Select-Object -First 1
      if ($line) {
        $shownAt = $sw.ElapsedMilliseconds
        if ($line.Line -match '\+(\d+)ms') { $traceMs = [int]$Matches[1] }
        break
      }
    }
    Start-Sleep -Milliseconds 20
  }
  $sw.Stop()
  if ($shownAt -ne $null) {
    "Run ${i}: ventana visible a los $shownAt ms del lanzamiento (de ellos, $($shownAt - $traceMs) ms antes de cargar main.js; ventana mostrada a +${traceMs} ms de main.js)"
  } else {
    "Run ${i}: TIMEOUT (no apareció la ventana en 30 s)"
  }
  Start-Sleep -Milliseconds 500
  Get-Process -Name 'Paddock' -ErrorAction SilentlyContinue | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch {} }
  Start-Sleep -Milliseconds 1200
  Get-Process -Name 'Paddock' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 600
}
Remove-Item Env:PADDOCK_TRACE -ErrorAction SilentlyContinue
