# Mesure l'effet d'un changement sur la mémoire, sans recompiler ni installer.
#   powershell -ExecutionPolicy Bypass -File bench\ab.ps1 [-Reference origin/main] [-Runs 3] [-Wait 90] [-Only avant,apres] [-Local] [-Visible]
# Même moteur compilé pour les trois variantes, avec les 20 pages de bench\sites.txt :
#   gecko : sans l'extension (proche de Firefox) ;
#   avant : extension et réglages de la référence git ;
#   apres : extension et réglages du dossier de travail.
# Essais entrelacés, et l'ordre tourne à chaque série, pour n'avantager personne si la machine
# change d'état. Sans fenêtre par défaut. Tout se passe dans des copies, effacées à la fin.
# -Local : douze pages servies par bench\pages.py, toujours identiques. À préférer pour le processeur :
# sur de vrais sites, les publicités changent d'une visite à l'autre et faussent tout.
# Une différence n'est sûre que si les plages min - max ne se touchent pas ; sinon, -Runs 5.
# Compter environ deux minutes par essai. Laisse la machine au repos pendant la série.
param([string]$Reference = 'origin/main', [int]$Runs = 3, [int]$Wait = 90, [string[]]$Only = @('gecko', 'avant', 'apres'), [switch]$Local, [switch]$Visible)
$ErrorActionPreference = 'Stop'
$Only = @($Only -split ',') # « -File » passe la liste en un seul texte
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$lock = Get-Content (Join-Path $repo 'engine\source.lock.json') -Raw | ConvertFrom-Json
$work = if ($env:POULEY_WORK) { $env:POULEY_WORK } else { $lock.work }
$bin = Join-Path $work ('src\firefox-' + $lock.firefox + '\obj-pouleypwolu\dist\bin')
if (-not (Test-Path (Join-Path $bin 'pouleypwolu.exe'))) { throw "Moteur compilé introuvable : $bin" }
$sites = Get-Content (Join-Path $PSScriptRoot 'sites.txt') | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') }
$tmp = Join-Path $env:TEMP ('pouley-ab-' + [guid]::NewGuid().ToString('N'))
$results = Join-Path $PSScriptRoot 'results'
New-Item -ItemType Directory -Force $tmp, $results | Out-Null
$server = $null
$csv = Join-Path $results ('ab-' + (Get-Date -Format 'yyyy-MM-dd-HHmm') + '.csv')

function Copy-Tree($from, $to) {
  robocopy $from $to /MIR /MT:8 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copie impossible : $from" }
}

# Pages d'accueil et questions coupées, son coupé : comme bench\ram.ps1.
$base = @('"browser.aboutwelcome.enabled", false', '"browser.preonboarding.enabled", false', '"termsofuse.bypassNotification", true',
  '"browser.shell.checkDefaultBrowser", false', '"identity.fxaccounts.enabled", false', '"app.update.auto", false', '"media.volume_scale", "0.0"') | ForEach-Object { "user_pref($_);" }

if ($Local) {
  $out = Join-Path $tmp 'port.txt'
  $server = Start-Process python -ArgumentList '-B', "`"$(Join-Path $PSScriptRoot 'pages.py')`"" -RedirectStandardOutput $out -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 50 -and -not (Get-Content $out -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 200 }
  $port = [int](Get-Content $out -TotalCount 1)
  $sites = 1..12 | ForEach-Object { "http://127.0.0.1:$port/page$_" }
  # Tous les noms mènent à ce PC : aucun traqueur réel n'est contacté.
  $base += 'user_pref("network.dns.forceResolve", "127.0.0.1");'
}

# Un dossier « engine » devient une variante : moteur copié, extension et réglages remplacés.
function New-Variant($name, $engine) {
  $dir = Join-Path $tmp $name
  Copy-Tree $bin $dir
  $addon = Join-Path $dir 'browser\chrome\browser\builtin-addons\pouleypwolu'
  $prefs = $base
  if ($engine) {
    Copy-Tree (Join-Path $engine 'extension') $addon
    # Profil neuf : la scène animée du premier lancement fausserait toute la mesure.
    $state = Join-Path $addon 'core\state.js'
    [IO.File]::WriteAllText($state, [IO.File]::ReadAllText($state).Replace('onboarded: false', 'onboarded: true'))
    Copy-Item (Join-Path $engine 'chrome\pouleypwolu.css') (Join-Path $dir 'browser\chrome\browser\content\browser\pouleypwolu.css') -Force
    $prefs += Get-Content (Join-Path $engine 'prefs\pouleypwolu.js') -Encoding UTF8 | Where-Object { $_ -like 'pref(*' } | ForEach-Object { 'user_' + $_ }
  } else { Remove-Item $addon -Recurse -Force }
  @{ exe = Join-Path $dir 'pouleypwolu.exe'; prefs = $prefs }
}

# Processus lancés avec le profil de l'essai, et leurs descendants.
function Get-Tree([int]$root, [string]$profileDir) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine
  $ids = New-Object System.Collections.Generic.HashSet[int]
  [void]$ids.Add($root)
  foreach ($p in $all) { if ($p.CommandLine -and $p.CommandLine.Contains($profileDir)) { [void]$ids.Add([int]$p.ProcessId) } }
  do {
    $before = $ids.Count
    foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId)) { [void]$ids.Add([int]$p.ProcessId) } }
  } while ($ids.Count -ne $before)
  return ,$ids
}

function Measure-Once($variant) {
  $profileDir = Join-Path $tmp ('profil-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory $profileDir | Out-Null
  [IO.File]::WriteAllLines((Join-Path $profileDir 'user.js'), [string[]]$variant.prefs)
  $flags = @('-profile', "`"$profileDir`"", '-no-remote', '-new-instance')
  if (-not $Visible) { $flags += '-headless' }
  $main = Start-Process $variant.exe -ArgumentList ($flags + $sites) -PassThru
  try {
    Start-Sleep -Seconds $Wait
    $ids = Get-Tree $main.Id $profileDir
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids.Contains([int]$_.IDProcess) }
    $cpu = (Get-Process -Id @($ids) -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum
    # Le premier processus lance le vrai navigateur : les deux n'ont pas -contentproc.
    $own = Get-CimInstance Win32_Process | Where-Object { $ids.Contains([int]$_.ProcessId) -and $_.CommandLine -notlike '*-contentproc*' } | ForEach-Object { $_.ProcessId }
    $browserCpu = (Get-Process -Id @($own) -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum
    [pscustomobject]@{ mo = [math]::Round(($perf | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB); cpu = [math]::Round($cpu, 1); principal = [math]::Round($browserCpu, 1); processus = $ids.Count }
  } finally {
    foreach ($id in (Get-Tree $main.Id $profileDir)) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 3
    Remove-Item $profileDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

try {
  $before = Join-Path $tmp 'reference'
  New-Item -ItemType Directory $before | Out-Null
  git -C $repo archive --format=zip -o "$before.zip" $Reference engine
  if ($LASTEXITCODE -ne 0) { throw "Référence git inconnue : $Reference" }
  Expand-Archive "$before.zip" $before
  $engines = @{ gecko = $null; avant = Join-Path $before 'engine'; apres = Join-Path $repo 'engine' }
  $variants = [ordered]@{}
  foreach ($name in $Only) { $variants[$name] = New-Variant $name $engines[$name] }
  'essai,variante,mo,cpu,principal,processus' | Set-Content $csv
  for ($i = 1; $i -le $Runs; $i++) {
    for ($j = 0; $j -lt $Only.Count; $j++) {
      $name = $Only[($i - 1 + $j) % $Only.Count]
      $r = Measure-Once $variants[$name]
      "$i,$name,$($r.mo),$($r.cpu),$($r.principal),$($r.processus)" | Add-Content $csv
      Write-Output "essai $i/$Runs, $name : $($r.mo) Mo, $($r.cpu) s de processeur dont $($r.principal) pour le processus principal, $($r.processus) processus"
    }
  }
} finally {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue; Start-Sleep 1 }
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

function Get-Middle($values) { $s = @($values | Sort-Object); $s[[math]::Floor(($s.Count - 1) / 2)] }
Import-Csv $csv | Group-Object variante | ForEach-Object {
  $mo = $_.Group | ForEach-Object { [int]$_.mo }
  $m = $mo | Measure-Object -Minimum -Maximum
  [pscustomobject]@{ variante = $_.Name; 'médiane (Mo)' = Get-Middle $mo; min = $m.Minimum; max = $m.Maximum; 'processeur (s)' = Get-Middle ($_.Group | ForEach-Object { [double]$_.cpu }); 'dont principal' = Get-Middle ($_.Group | ForEach-Object { [double]$_.principal }) }
} | Format-Table -AutoSize | Out-String -Width 120
Write-Output "Détail : $csv"
