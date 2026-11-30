Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$windows=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
$selected=$null;$owner=$null
foreach($w in $windows){
 try{
  $process=Get-Process -Id $w.Current.ProcessId -ErrorAction Stop
  if($process.ProcessName -notmatch '(?i)livehime|bililive'){continue}
  if($w.Current.Name -match '弹幕|danmaku'){$selected=$w;$owner=$w;break}
  $nodes=$w.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($n in $nodes){if($n.Current.Name -match '^(弹幕列表|弹幕消息|弹幕窗口|弹幕助手|danmaku)$'){$selected=$n;$owner=$w;break}}
  if($selected){break}
 }catch{}
}
if(!$selected){@{chatFound=$false;error='请启动哔哩哔哩直播姬并打开弹幕窗口；窗口需提供可访问文本。';rows=@()}|ConvertTo-Json -Compress;exit}
$rows=[System.Collections.Generic.List[object]]::new()
$nodes=$selected.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
foreach($n in $nodes){
 try{
  if($n.Current.IsOffscreen){continue}
  $type=$n.Current.ControlType.ProgrammaticName
  if($type -notmatch 'Text$|ListItem$|DataItem$'){continue}
  $text=$n.Current.Name.Trim()
  if(!$text -or $text -match '^(弹幕|发送|设置|清空|屏蔽|礼物|在线人数|弹幕助手)$'){continue}
  if($text.Length -gt 500){continue}
  $rows.Add(@{id=([string]::Join('.', $n.GetRuntimeId()));text=$text})
 }catch{}
}
if(!$rows.Count){
 try{$pattern=$null;if($selected.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){
  $lines=$pattern.DocumentRange.GetText(24000)-split "`r?`n";$index=0
  foreach($line in $lines){if($line.Trim()){$rows.Add(@{id='line-'+$index;text=$line.Trim()})};$index++}
 }}catch{}
}
@{chatFound=($rows.Count -gt 0);title=$owner.Current.Name;handle=$owner.Current.NativeWindowHandle;rows=@($rows|Select-Object -Last 100);error=$(if(!$rows.Count){'直播姬当前未提供弹幕文本；请打开独立弹幕窗口，收到新弹幕后重试。'}else{''})}|ConvertTo-Json -Depth 5 -Compress
