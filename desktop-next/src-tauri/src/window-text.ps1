$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public class PlanaTextSafety {
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h,int index);
}
'@
$root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]__WINDOW_HANDLE__)
if(!$root -or $root.Current.ProcessId -ne __PROCESS_ID__){throw 'Window changed'}
if($root.Current.Name -match 'password|1password|keepass|bitwarden|credential|incognito|inprivate|private browsing|隐私|无痕|隐身|密码|验证码|支付|网银|银行|口令|登录|sign.?in|log.?in'){throw 'Private window'}
$walker=[Windows.Automation.TreeWalker]::ControlViewWalker
$queue=New-Object 'Collections.Generic.Queue[Windows.Automation.AutomationElement]'
$queue.Enqueue($root)
$parts=New-Object 'Collections.Generic.List[string]'
$seen=New-Object 'Collections.Generic.HashSet[string]'
$watch=[Diagnostics.Stopwatch]::StartNew()
$bounds=$root.Current.BoundingRectangle
$count=0
$length=0
while($queue.Count -gt 0 -and $count -lt 600 -and $length -lt 6000 -and $watch.ElapsedMilliseconds -lt 1800){
 $element=$queue.Dequeue();$count++
 try{
  $current=$element.Current
  if($current.IsOffscreen -or $current.IsPassword){continue}
  if($current.ClassName -match 'edit|textbox|password' -and $current.NativeWindowHandle -ne 0 -and (([PlanaTextSafety]::GetWindowLong([IntPtr]$current.NativeWindowHandle,-16) -band 32) -ne 0)){continue}
  $rect=$current.BoundingRectangle
  if($rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0 -or !$rect.IntersectsWith($bounds)){continue}
  $text=''
  $pattern=$null
  if($current.ControlType -eq [Windows.Automation.ControlType]::Edit -and $element.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){
   $text=(@($pattern.GetVisibleRanges() | ForEach-Object {$_.GetText(1500)}) -join " ")
  }elseif($current.ControlType -ne [Windows.Automation.ControlType]::Document -and $current.ControlType -ne [Windows.Automation.ControlType]::Window){$text=$current.Name}
  if($text -and $seen.Add($text)){$parts.Add($text);$length+=$text.Length}
  $child=$walker.GetFirstChild($element)
  $siblings=0
  while($null -ne $child -and $siblings -lt 200 -and $queue.Count -lt 600 -and $watch.ElapsedMilliseconds -lt 1800){
   $queue.Enqueue($child);$child=$walker.GetNextSibling($child);$siblings++
  }
 }catch{}
}
@{text=($parts -join [Environment]::NewLine);truncated=($queue.Count -gt 0 -or $length -gt 6000)} | ConvertTo-Json -Compress
