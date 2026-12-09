$ErrorActionPreference='Stop'
$repo=Split-Path (Split-Path $PSScriptRoot)
$root=Join-Path $repo ('output\shortcut-patch-tests\'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root -Force|Out-Null
. (Join-Path $repo 'desktop-next\src-tauri\src\update-launcher.ps1') -Root $root -LibraryOnly
$shell=New-Object -ComObject WScript.Shell
$name=([string][char]0x666e)+[char]0x62c9+[char]0x5a1c+'.lnk'
function Assert($Condition,[string]$Message){if(!$Condition){throw $Message}}
function New-Case([string]$Name){
 $dir=Join-Path $root $Name
 New-Item -ItemType Directory -Path (Join-Path $dir 'client'),(Join-Path $dir 'updater'),(Join-Path $dir 'desktop') -Force|Out-Null
 return $dir
}
function Link([string]$Path,[string]$Target,[string]$Arguments=''){
 $link=$shell.CreateShortcut($Path);$link.TargetPath=$Target;$link.Arguments=$Arguments;$link.Save()
}
$checks=@()
$dir=New-Case 'fresh';$desktop=Join-Path $dir 'desktop';$link=Join-Path $desktop $name
Update-ClientShortcut $dir $true $desktop
Assert (Test-Path -LiteralPath $link) 'Fresh installation did not create its shortcut'
Assert ($shell.CreateShortcut($link).TargetPath -eq (Join-Path $dir 'client\PlanaAlive.exe')) 'Fresh shortcut target is incorrect'
$checks+='first installation creates one fixed-path shortcut'
$hash=Get-ClientHash $link
Update-ClientShortcut $dir $false $desktop
Assert ((Get-ClientHash $link) -eq $hash) 'Normal launch unnecessarily rewrote existing shortcut'
$checks+='normal launch leaves an existing fixed-path shortcut untouched'
Remove-Item -LiteralPath $link
Update-ClientShortcut $dir $false $desktop
Update-ClientShortcut $dir $true $desktop
Assert (!(Test-Path -LiteralPath $link)) 'Deleted shortcut was recreated'
$checks+='deleted shortcut stays deleted even if first-install detection is repeated'

$dir=New-Case 'upgrade-without-marker';$desktop=Join-Path $dir 'desktop'
Update-ClientShortcut $dir $false $desktop
Assert (@(Get-ChildItem -LiteralPath $desktop -Filter '*.lnk').Count -eq 0) 'Upgrade restored a deleted shortcut'
Assert (Test-Path -LiteralPath (Join-Path $dir 'updater\desktop-shortcut.json')) 'Upgrade did not initialize its one-time marker'
$checks+='upgrade without a marker records the decision without recreating a shortcut'

$dir=New-Case 'legacy-custom-name';$desktop=Join-Path $dir 'desktop';$link=Join-Path $desktop 'My Plana.lnk'
Link $link (Join-Path $dir 'versions\0.4.0-alpha.29\PlanaAlive.exe') '--background'
Update-ClientShortcut $dir $false $desktop
$updated=$shell.CreateShortcut($link)
Assert ($updated.TargetPath -eq (Join-Path $dir 'client\PlanaAlive.exe')) 'Legacy shortcut was not migrated'
Assert ($updated.Arguments -eq '--background') 'Migration removed custom arguments'
Assert (@(Get-ChildItem -LiteralPath $desktop -Filter '*.lnk').Count -eq 1) 'Migration created a duplicate shortcut'
$checks+='renamed legacy shortcut migrates in place and preserves arguments'

$dir=New-Case 'unrelated-name';$desktop=Join-Path $dir 'desktop';$link=Join-Path $desktop $name
Link $link (Join-Path $env:WINDIR 'notepad.exe');$hash=Get-ClientHash $link
Update-ClientShortcut $dir $true $desktop
Assert ((Get-ClientHash $link) -eq $hash) 'Unrelated shortcut with the same name was overwritten'
$checks+='same-name unrelated shortcut is preserved'

$dir=New-Case 'already-renamed';$desktop=Join-Path $dir 'desktop';$link=Join-Path $desktop 'Teacher.lnk'
Link $link (Join-Path $dir 'client\PlanaAlive.exe')
Update-ClientShortcut $dir $true $desktop
Assert (@(Get-ChildItem -LiteralPath $desktop -Filter '*.lnk').Count -eq 1) 'First launch duplicated an existing renamed shortcut'
$checks+='existing renamed fixed-path shortcut prevents a duplicate'
@{passed=$checks.Count;checks=$checks;root=$root}|ConvertTo-Json -Depth 4|Tee-Object -FilePath (Join-Path $root 'report.json')
