$ErrorActionPreference='Stop'
$repo=Split-Path (Split-Path $PSScriptRoot)
$root=Join-Path $repo ('output\update-alpha30-tests\'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root -Force|Out-Null
. (Join-Path $repo 'desktop-next\src-tauri\src\update-launcher.ps1') -Root $root -LibraryOnly
# Avoid changing the real desktop in isolated installer tests.
function Update-ClientShortcut([string]$Directory) {}
function Assert($Condition,[string]$Message){if(!$Condition){throw $Message}}
function Fixture([string]$Name,[string]$Body){
 $path=Join-Path $root ($Name+'.exe')
 $source=@'
using System;using System.IO;using System.Threading;using System.Diagnostics;
public class FIXTURE_CLASS {public static void Main(){
 string dir=AppDomain.CurrentDomain.BaseDirectory;string area=Path.Combine(dir,"..","updater");Directory.CreateDirectory(area);
 File.AppendAllText(Path.Combine(dir,"launches.log"),"FIXTURE_NAME\n");
 FIXTURE_BODY
}}
'@
 $source=$source.Replace('FIXTURE_CLASS',$Name).Replace('FIXTURE_NAME',$Name).Replace('FIXTURE_BODY',$Body)
 Add-Type -TypeDefinition $source -OutputAssembly $path -OutputType ConsoleApplication
 return $path
}
$good=Fixture 'GoodClient' 'File.WriteAllText(Path.Combine(area,"ready-"+Process.GetCurrentProcess().Id),"ready");Thread.Sleep(2500);'
$bad=Fixture 'BadClient' 'Environment.Exit(7);'
$normal=Fixture 'NormalClient' 'Environment.Exit(0);'
$hung=Fixture 'HungClient' 'Thread.Sleep(30000);'
function New-Case([string]$Name){
 $dir=Join-Path $root $Name;New-Item -ItemType Directory -Path (Join-Path $dir 'client'),(Join-Path $dir 'updater') -Force|Out-Null
 Copy-Item -LiteralPath $good -Destination (Join-Path $dir 'client\PlanaAlive.exe')
 Write-UpdateJson (Join-Path $dir 'updater\state.json') @{version='0.4.0-alpha.29';hash=(Get-ClientHash $good);probation=$false;phase='healthy';failures=0;windowStart=0;pendingPid=0;pendingAt=0;previousVersion='';previousHash=''}
 return $dir
}
function Stage([string]$Dir,[string]$Exe){
 Copy-Item -LiteralPath $Exe -Destination (Join-Path $Dir 'updater\next.exe') -Force
 Write-UpdateJson (Join-Path $Dir 'updater\pending.json') @{version='0.4.0-alpha.30';baseVersion='0.4.0-alpha.29';hash=(Get-ClientHash $Exe)}
}
$results=@()
$dir=New-Case 'transaction';Stage $dir $bad;Apply-ClientUpdate $dir
Assert ((Get-ClientHash (Join-Path $dir 'client\PlanaAlive.exe')) -eq (Get-ClientHash $bad)) 'Target not replaced'
Assert ((Get-ClientHash (Join-Path $dir 'updater\previous.exe')) -eq (Get-ClientHash $good)) 'Backup lost'
Assert (!(Test-Path (Join-Path $dir 'updater\pending.json'))) 'Pending transaction not cleared'
$results+='fixed directory replacement and backup verified'

$dir=New-Case 'tampered';Stage $dir $bad;Add-Content -LiteralPath (Join-Path $dir 'updater\next.exe') -Value 'tampered'
$failed=$false;try{Apply-ClientUpdate $dir}catch{$failed=$true}
Assert $failed 'Tampered update was accepted';Assert ((Get-ClientHash (Join-Path $dir 'client\PlanaAlive.exe')) -eq (Get-ClientHash $good)) 'Tampered update changed client'
$results+='corrupt staged file rejected without modifying client'

$dir=New-Case 'interrupted';Stage $dir $bad;Apply-ClientUpdate $dir
$state=Read-UpdateJson (Join-Path $dir 'updater\state.json');$state.phase='swapping';Write-UpdateJson (Join-Path $dir 'updater\state.json') $state
Stage $dir $bad;Apply-ClientUpdate $dir
Assert ((Get-ClientHash (Join-Path $dir 'updater\previous.exe')) -eq (Get-ClientHash $good)) 'Interrupted transaction replaced backup'
Assert ((Read-UpdateJson (Join-Path $dir 'updater\state.json')).phase -eq 'testing') 'Interrupted transaction not recovered'
$results+='interrupted replacement recovers without losing previous client'

$dir=New-Case 'crash';Write-UpdateJson (Join-Path $dir 'settings.json') @{autoUpdatePatches=$true;liveEnabled=$true};Stage $dir $bad;Start-ManagedClient $dir $false 1
$state=Read-UpdateJson (Join-Path $dir 'updater\state.json');$lines=@(Get-Content (Join-Path $dir 'client\launches.log') | Where-Object {$_ -eq 'BadClient'})
Assert ($lines.Count -eq 3) ('Expected 3 crashes, got '+$lines.Count)
Assert (!$state.probation -and $state.version -eq '0.4.0-alpha.29') 'Failed update was not rolled back'
Assert ((Read-UpdateJson (Join-Path $dir 'updater\blocked.json')).version -eq '0.4.0-alpha.30') 'Failed update was not blocked'
Assert ((Get-ClientHash (Join-Path $dir 'client\PlanaAlive.exe')) -eq (Get-ClientHash $good)) 'Rollback bytes differ'
Assert (!(Read-UpdateJson (Join-Path $dir 'settings.json')).autoUpdatePatches) 'Rollback did not prevent legacy automatic reinstall'
Assert ((Read-UpdateJson (Join-Path $dir 'settings.json')).liveEnabled) 'Rollback changed unrelated settings'
$results+='three real process crashes automatically restore verified backup and block update'

$dir=New-Case 'normal';Stage $dir $normal;Start-ManagedClient $dir $false 1
$state=Read-UpdateJson (Join-Path $dir 'updater\state.json')
Assert ($state.failures -eq 0 -and $state.probation) 'Normal exit incorrectly treated as crash'
$results+='normal early exit does not count as crash'

$dir=New-Case 'healthy';Stage $dir $good
$legacy=Join-Path $dir 'versions\0.4.0-alpha.29';New-Item -ItemType Directory -Path $legacy -Force|Out-Null;Copy-Item $good (Join-Path $legacy 'PlanaAlive.exe')
$unknown=Join-Path $dir 'versions\notes';New-Item -ItemType Directory -Path $unknown -Force|Out-Null;Set-Content (Join-Path $unknown 'keep.txt') 'keep'
Set-Content (Join-Path $dir 'settings.json') '{"liveEnabled":true}';$settingsHash=Get-ClientHash (Join-Path $dir 'settings.json')
Start-ManagedClient $dir $false 1
$state=Read-UpdateJson (Join-Path $dir 'updater\state.json')
Assert (!$state.probation -and $state.phase -eq 'healthy') 'Healthy client not confirmed'
Assert (!(Test-Path $legacy)) 'Old managed version not removed after health confirmation'
Assert (Test-Path (Join-Path $unknown 'keep.txt')) 'Unknown file was deleted'
Assert ((Get-ClientHash (Join-Path $dir 'settings.json')) -eq $settingsHash) 'User settings changed'
$results+='frontend ready plus stable runtime confirms update and cleans only managed old clients'

$dir=New-Case 'no-frontend';Stage $dir $hung;Start-ManagedClient $dir $false 1
Assert ((Read-UpdateJson (Join-Path $dir 'updater\state.json')).version -eq '0.4.0-alpha.29') 'Frontend startup timeout not rolled back'
$results+='three frontend initialization timeouts automatically roll back'

$invalid=Join-Path $root 'InvalidClient.exe';[IO.File]::WriteAllText($invalid,'MZ invalid executable')
$dir=New-Case 'launch-failure';Stage $dir $invalid;Start-ManagedClient $dir $false 1
Assert ((Read-UpdateJson (Join-Path $dir 'updater\state.json')).version -eq '0.4.0-alpha.29') 'Process creation failures did not roll back'
$results+='process creation failures count toward rollback instead of leaving an unusable client'

$state=[pscustomobject]@{windowStart=1;failures=2;pendingPid=0}
Assert (!(Register-ClientFailure $state 700)) 'Expired failures incorrectly caused rollback';Assert ($state.failures -eq 1) 'Failure window not reset'
$results+='failures outside ten minute window do not accumulate'

function Update-ClientShortcut([string]$Directory) {throw 'desktop temporarily unavailable'}
$dir=New-Case 'shortcut-failure';Stage $dir $normal;Start-ManagedClient $dir $false 1
Assert (Test-Path (Join-Path $dir 'client\launches.log')) 'Shortcut failure prevented client startup'
$results+='desktop shortcut failure does not prevent client startup'
@{passed=$results.Count;checks=$results;root=$root}|ConvertTo-Json -Depth 4|Tee-Object -FilePath (Join-Path $root 'report.json')
