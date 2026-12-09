param([Parameter(Mandatory=$true)][string]$Root,[int]$ParentProcessId=0,[switch]$Background,[switch]$Login,[switch]$LibraryOnly)
$ErrorActionPreference='Stop'

function Read-UpdateJson([string]$Path) {
 if(!(Test-Path -LiteralPath $Path)){return $null}
 return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
}
function Write-UpdateJson([string]$Path,$Value) {
 $temp=$Path+'.tmp'
 [IO.File]::WriteAllText($temp,($Value|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
 if(Test-Path -LiteralPath $Path){[IO.File]::Replace($temp,$Path,[NullString]::Value)}else{[IO.File]::Move($temp,$Path)}
}
function Get-ClientHash([string]$Path) { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Assert-UpdatePaths([string]$Directory) {
 $absolute=[IO.Path]::GetFullPath($Directory)
 if(![IO.Path]::IsPathRooted($Directory) -or $absolute.TrimEnd('\') -ne $Directory.TrimEnd('\')){throw 'Invalid update root'}
 foreach($path in @($absolute,(Join-Path $absolute 'client'),(Join-Path $absolute 'updater'))){
  if((Test-Path -LiteralPath $path) -and ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Update directories must not be links'}
 }
}
function Restore-Client([string]$Directory,$State) {
 $client=Join-Path $Directory 'client\PlanaAlive.exe';$backup=Join-Path $Directory 'updater\previous.exe'
 if(!$State.previousHash -or !(Test-Path -LiteralPath $backup) -or (Get-ClientHash $backup) -ne $State.previousHash){throw 'Rollback backup verification failed'}
 $restore=Join-Path $Directory 'client\restore.part';Copy-Item -LiteralPath $backup -Destination $restore -Force
 if(Test-Path -LiteralPath $client){[IO.File]::Replace($restore,$client,[NullString]::Value)}else{[IO.File]::Move($restore,$client)}
 Write-UpdateJson (Join-Path $Directory 'updater\blocked.json') @{version=$State.version;hash=$State.hash;at=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()}
 # Legacy backup clients do not understand blocked.json. Pause automatic installs
 # after rollback so they cannot immediately reinstall the crashing release.
 $settingsPath=Join-Path $Directory 'settings.json';$settings=Read-UpdateJson $settingsPath
 if($settings -and $settings.autoUpdatePatches){$settings.autoUpdatePatches=$false;Write-UpdateJson $settingsPath $settings}
 $State.version=$State.previousVersion;$State.hash=$State.previousHash;$State.probation=$false;$State.failures=0;$State.pendingPid=0;$State.phase='rolled-back'
 Write-UpdateJson (Join-Path $Directory 'updater\state.json') $State
}
function Apply-ClientUpdate([string]$Directory) {
 $area=Join-Path $Directory 'updater';$pendingPath=Join-Path $area 'pending.json';$pending=Read-UpdateJson $pendingPath
 if(!$pending){return}
 $next=Join-Path $area 'next.exe';$client=Join-Path $Directory 'client\PlanaAlive.exe';$backup=Join-Path $area 'previous.exe'
 $statePath=Join-Path $area 'state.json';$old=Read-UpdateJson $statePath
 # A completed replacement may have been interrupted before the journal was removed.
 if($old -and $old.phase -eq 'swapping' -and (Test-Path -LiteralPath $client) -and (Get-ClientHash $client) -eq $old.hash){
  $old.phase='testing';Write-UpdateJson $statePath $old;Remove-Item -LiteralPath $pendingPath
  if(Test-Path -LiteralPath $next){Remove-Item -LiteralPath $next};return
 }
 if(!(Test-Path -LiteralPath $next) -or (Get-ClientHash $next) -ne $pending.hash){throw 'Staged client verification failed'}
 if($old -and $old.phase -eq 'swapping'){
  # Keep the pre-update backup across retries of the same transaction.
  $state=$old
 }else{
  $previousVersion=if($old){$old.version}else{$pending.baseVersion}
  $previousHash=''
  if(Test-Path -LiteralPath $client){
   $previousHash=Get-ClientHash $client
   Copy-Item -LiteralPath $client -Destination ($backup+'.part') -Force
   if(Test-Path -LiteralPath $backup){[IO.File]::Replace(($backup+'.part'),$backup,[NullString]::Value)}else{[IO.File]::Move(($backup+'.part'),$backup)}
  }elseif(Test-Path -LiteralPath $backup){$previousHash=Get-ClientHash $backup}
  $state=[pscustomobject]@{version=$pending.version;hash=$pending.hash;previousVersion=$previousVersion;previousHash=$previousHash;probation=$true;phase='swapping';failures=0;windowStart=0;pendingPid=0;pendingAt=0}
  Write-UpdateJson $statePath $state
 }
 $replacement=Join-Path $Directory 'client\replacement.part';Copy-Item -LiteralPath $next -Destination $replacement -Force
 if(Test-Path -LiteralPath $client){[IO.File]::Replace($replacement,$client,[NullString]::Value)}else{[IO.File]::Move($replacement,$client)}
 $state.phase='testing';Write-UpdateJson $statePath $state
 Remove-Item -LiteralPath $pendingPath;Remove-Item -LiteralPath $next
}
function Register-ClientFailure($State,[long]$Now) {
 if($State.windowStart -eq 0 -or $Now - $State.windowStart -gt 600){$State.windowStart=$Now;$State.failures=0}
 $State.failures++;$State.pendingPid=0
 return $State.failures -ge 3
}
function Update-ClientShortcut([string]$Directory,[bool]$FirstInstall=$false,[string]$DesktopPath='') {
 $client=Join-Path $Directory 'client\PlanaAlive.exe'
 $shell=New-Object -ComObject WScript.Shell
 $desktop=if($DesktopPath){$DesktopPath}else{$shell.SpecialFolders.Item('Desktop')}
 $shortcutName=([string][char]0x666e)+[char]0x62c9+[char]0x5a1c+'.lnk'
 $shortcutPath=Join-Path $desktop $shortcutName
 $marker=Join-Path $Directory 'updater\desktop-shortcut.json'
 $create=$FirstInstall -and !(Test-Path -LiteralPath $marker)
 # Record the one-time decision, including upgrades where the user already removed the link.
 if(!(Test-Path -LiteralPath $marker)){Write-UpdateJson $marker @{initialized=$true}}
 $hasClientLink=$false
 foreach($link in Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -File){
  try{
   $existing=$shell.CreateShortcut($link.FullName)
   $legacy=$existing.TargetPath.StartsWith((Join-Path $Directory 'versions')+'\',[StringComparison]::OrdinalIgnoreCase) -and [IO.Path]::GetFileName($existing.TargetPath) -eq 'PlanaAlive.exe'
   if($existing.TargetPath -eq $client){$hasClientLink=$true}
   if($legacy){
    $hasClientLink=$true
    $existing.TargetPath=$client;$existing.WorkingDirectory=Split-Path $client;$existing.IconLocation=$client+',0';$existing.Save()
   }
  }catch{}
 }
 if($create -and !$hasClientLink -and !(Test-Path -LiteralPath $shortcutPath)){
  $shortcut=$shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath=$client;$shortcut.WorkingDirectory=Split-Path $client;$shortcut.Arguments='';$shortcut.IconLocation=$client+',0';$shortcut.Description='Plana Alive';$shortcut.Save()
 }
 $settings=Read-UpdateJson (Join-Path $Directory 'settings.json')
 if($settings -and $settings.autoStart){Set-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'PlanaAliveNext' -Value ('"'+$client+'" --background')}
}
function Remove-LegacyClients([string]$Directory) {
 $versions=Join-Path $Directory 'versions'
 if(!(Test-Path -LiteralPath $versions)){return}
 if((Get-Item -LiteralPath $versions).Attributes -band [IO.FileAttributes]::ReparsePoint){return}
 foreach($entry in Get-ChildItem -LiteralPath $versions -Directory){
  if($entry.Name -notmatch '^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$' -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){continue}
  # Only managed executable names are removed. Unknown files and folders are preserved.
  foreach($name in @('PlanaAlive.exe','PlanaAlive.exe.part')){
   $file=Join-Path $entry.FullName $name
   if(Test-Path -LiteralPath $file -PathType Leaf){try{Remove-Item -LiteralPath $file -ErrorAction Stop}catch{}}
  }
  if(!(Get-ChildItem -LiteralPath $entry.FullName -Force)){Remove-Item -LiteralPath $entry.FullName}
 }
}
function Start-ManagedClient([string]$Directory,[bool]$Hidden,[int]$HealthSeconds=120) {
 Assert-UpdatePaths $Directory
 $area=Join-Path $Directory 'updater';$client=Join-Path $Directory 'client\PlanaAlive.exe';$statePath=Join-Path $area 'state.json'
 $firstInstall=!(Test-Path -LiteralPath (Join-Path $Directory 'settings.json')) -and !(Test-Path -LiteralPath $statePath) -and !(Test-Path -LiteralPath (Join-Path $area 'desktop-shortcut.json'))
 Apply-ClientUpdate $Directory
 try{Update-ClientShortcut $Directory $firstInstall}catch{Add-Content -LiteralPath (Join-Path $area 'shortcut-error.log') -Value $_.Exception.Message -ErrorAction SilentlyContinue}
 $state=Read-UpdateJson $statePath
 # If a previous supervisor was killed, count only an unclean probation launch.
 if($state -and $state.probation -and $state.pendingPid){
  $alive=Get-Process -Id $state.pendingPid -ErrorAction SilentlyContinue
  if($alive){return}
  if(Register-ClientFailure $state ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())){Restore-Client $Directory $state}
  else{Write-UpdateJson $statePath $state}
 }
 while($true){
  $state=Read-UpdateJson $statePath
  $arguments=@('--managed-client');if($Hidden){$arguments+='--background'}
  if($Login){$arguments+='--bilibili-login'}
  try{$process=Start-Process -FilePath $client -ArgumentList $arguments -WorkingDirectory (Split-Path $client) -WindowStyle Hidden -PassThru}
  catch{
   if(!$state -or !$state.probation){throw}
   if(Register-ClientFailure $state ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())){Restore-Client $Directory $state}
   else{Write-UpdateJson $statePath $state;Start-Sleep -Milliseconds 750}
   continue
  }
  $null=$process.Handle
  if(!$state -or !$state.probation){return}
  $state.pendingPid=$process.Id;$state.pendingAt=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds();Write-UpdateJson $statePath $state
  $ready=Join-Path $area ('ready-'+$process.Id)
  $timer=[Diagnostics.Stopwatch]::StartNew()
  while(!$process.WaitForExit(500)){
   if($timer.Elapsed.TotalSeconds -ge $HealthSeconds -and (Test-Path -LiteralPath $ready)){
    $state.probation=$false;$state.failures=0;$state.pendingPid=0;$state.phase='healthy';Write-UpdateJson $statePath $state
    Remove-Item -LiteralPath $ready -ErrorAction SilentlyContinue
    Remove-LegacyClients $Directory
    return
   }
   # No frontend initialization in two minutes is also a failed startup.
   if($timer.Elapsed.TotalSeconds -ge $HealthSeconds -and !(Test-Path -LiteralPath $ready)){Stop-Process -Id $process.Id -ErrorAction SilentlyContinue;$process.WaitForExit();break}
  }
  Remove-Item -LiteralPath $ready -ErrorAction SilentlyContinue
  $process.Refresh();$exitCode=$process.ExitCode;$state.pendingPid=0
  if($exitCode -eq 0){Write-UpdateJson $statePath $state;return}
  if(Register-ClientFailure $state ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())){
   Restore-Client $Directory $state
  }else{Write-UpdateJson $statePath $state;Start-Sleep -Milliseconds 750}
 }
}

if($LibraryOnly){return}
try{
 Assert-UpdatePaths $Root
 if($ParentProcessId){$parent=Get-Process -Id $ParentProcessId -ErrorAction SilentlyContinue;if($parent -and !$parent.WaitForExit(20000)){throw 'Previous client is still running'}}
 $sha=[Security.Cryptography.SHA256]::Create();$key=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Root.ToLowerInvariant())))).Replace('-','');$sha.Dispose()
 $mutex=New-Object Threading.Mutex($false,('Local\PlanaUpdate-'+$key));$locked=$false
 try{
  try{$locked=$mutex.WaitOne(25000)}catch [Threading.AbandonedMutexException]{$locked=$true}
  if(!$locked){exit 0}
  $client=Join-Path $Root 'client\PlanaAlive.exe'
  if(Test-Path -LiteralPath $client){try{Update-ClientShortcut $Root}catch{}}
  $running=Get-Process -Name PlanaAlive -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $client}
  if($running){exit 0}
  Start-ManagedClient $Root ([bool]$Background)
 }finally{if($locked){$mutex.ReleaseMutex()};$mutex.Dispose()}
}catch{
 $errorPath=Join-Path $Root 'updater\launcher-error.log'
 Add-Content -LiteralPath $errorPath -Value ((Get-Date -Format o)+' '+$_.Exception.Message)
 exit 1
}
