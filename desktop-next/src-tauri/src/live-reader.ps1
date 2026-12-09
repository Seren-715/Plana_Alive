Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
function Result($found,$rows,$handle,$title,$source,$errorText){
 @{chatFound=$found;rows=@($rows);handle=$handle;title=$title;source=$source;error=$errorText}|ConvertTo-Json -Depth 5 -Compress
}
# Prefer accessible text. Chromium versions instead need local window OCR.
$root=[System.Windows.Automation.AutomationElement]::RootElement
$windows=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
$selected=$null;$owner=$null
foreach($w in $windows){try{
 $process=Get-Process -Id $w.Current.ProcessId -ErrorAction Stop
 if($process.ProcessName -notmatch '^(?i:livehime|bililive.*)$'){continue}
 if($w.Current.Name -match '弹幕|danmaku'){$selected=$w;$owner=$w;break}
 $nodes=$w.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
 foreach($n in $nodes){if($n.Current.Name -match '^(弹幕列表|弹幕消息|弹幕窗口|弹幕助手|danmaku)$'){$selected=$n;$owner=$w;break}}
 if($selected){break}
}catch{}}
if($selected){
 $rows=[Collections.Generic.List[object]]::new()
 foreach($n in $selected.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)){try{
  if($n.Current.IsOffscreen -or $n.Current.ControlType.ProgrammaticName -notmatch 'Text$|ListItem$|DataItem$'){continue}
  $text=$n.Current.Name.Trim()
  if(!$text -or $text.Length -gt 500 -or $text -match '^(弹幕|发送|设置|清空|屏蔽|礼物|在线人数|弹幕助手)$'){continue}
  $rows.Add(@{id=[string]::Join('.',$n.GetRuntimeId());text=$text})
 }catch{}}
 if(!$rows.Count){try{
  $pattern=$null
  if($selected.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){
   $index=0;foreach($line in ($pattern.DocumentRange.GetText(24000)-split "`r?`n")){if($line.Trim()){$rows.Add(@{id='line-'+$index;text=$line.Trim()})};$index++}
  }
 }catch{}}
 if($rows.Count){Result $true @($rows|Select-Object -Last 100) $owner.Current.NativeWindowHandle $owner.Current.Name 'livehime-accessibility' '';exit}
}
# Capture only a standalone Livehime chat window, never the desktop.
Add-Type -AssemblyName System.Drawing,System.Runtime.WindowsRuntime
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class LivehimeCapture {
 public delegate bool Callback(IntPtr h,IntPtr p);
 [StructLayout(LayoutKind.Sequential)] public struct Rect {public int Left,Top,Right,Bottom;}
 [DllImport("user32.dll")] public static extern bool EnumWindows(Callback cb,IntPtr p);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
}
"@
$candidates=[Collections.Generic.List[object]]::new()
[void][LivehimeCapture]::EnumWindows({param($h,$p)
 if(![LivehimeCapture]::IsWindowVisible($h)-or [LivehimeCapture]::IsIconic($h)){return $true}
 $ownerId=0;[void][LivehimeCapture]::GetWindowThreadProcessId($h,[ref]$ownerId)
 $proc=Get-Process -Id $ownerId -ErrorAction SilentlyContinue
 if(!$proc -or $proc.ProcessName -notmatch '^(?i:livehime|bililive.*)$'){return $true}
 $title=[Text.StringBuilder]::new(512);$class=[Text.StringBuilder]::new(256)
 [void][LivehimeCapture]::GetWindowText($h,$title,512);[void][LivehimeCapture]::GetClassName($h,$class,256)
 if($title.Length -gt 0 -and $title.ToString() -notmatch '弹幕|danmaku'){return $true}
 if($title.Length -eq 0 -and $class.ToString() -notmatch '^Bilibili_Livehime_Chrome_WidgetWin_'){return $true}
 $r=[LivehimeCapture+Rect]::new();[void][LivehimeCapture]::GetWindowRect($h,[ref]$r)
 $width=$r.Right-$r.Left;$height=$r.Bottom-$r.Top
 if($width -ge 160 -and $width -le 1200 -and $height -ge 120 -and $height -le 1600){$candidates.Add(@{handle=$h.ToInt64();title=$title.ToString();width=$width;height=$height})}
 return $true
},[IntPtr]::Zero)
if($candidates.Count -ne 1){
 Result $false @() 0 '' 'livehime-local-ocr' $(if($candidates.Count){'发现多个弹幕候选窗口，请只保留一个独立弹幕窗口。'}else{'未找到可读取的独立弹幕窗口；请打开直播姬独立弹幕窗口并保持未最小化。'});exit
}
$target=$candidates[0];$bitmap=$null;$stream=$null;$software=$null
try{
 $bitmap=[Drawing.Bitmap]::new($target.width,$target.height,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
 $graphics=[Drawing.Graphics]::FromImage($bitmap)
 try{
   $ok=$false
   foreach($flags in @(2,0)){
    $dc=$graphics.GetHdc()
    try{$printed=[LivehimeCapture]::PrintWindow([IntPtr]$target.handle,$dc,$flags)}finally{$graphics.ReleaseHdc($dc)}
    if(!$printed){continue}
    $low=255;$high=0
    for($y=8;$y -lt $bitmap.Height;$y+=12){for($x=8;$x -lt $bitmap.Width;$x+=12){$pixel=$bitmap.GetPixel($x,$y);$v=[Math]::Max($pixel.R,[Math]::Max($pixel.G,$pixel.B));$low=[Math]::Min($low,$v);$high=[Math]::Max($high,$v)}}
    if($high-$low -gt 20){$ok=$true;break}
   }
 }finally{$graphics.Dispose()}
 if(!$ok){throw 'window_capture_failed'}
 [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]|Out-Null
 [Windows.Storage.Streams.DataWriter,Windows.Storage.Streams,ContentType=WindowsRuntime]|Out-Null
 [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]|Out-Null
 [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]|Out-Null
 $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
 if(!$engine){throw 'ocr_unavailable'}
 $scale=[Math]::Min(2,[Windows.Media.Ocr.OcrEngine]::MaxImageDimension/[Math]::Max($target.width,$target.height))
 $scaled=[Drawing.Bitmap]::new([int]($target.width*$scale),[int]($target.height*$scale))
 try{
  $g=[Drawing.Graphics]::FromImage($scaled);try{$g.DrawImage($bitmap,0,0,$scaled.Width,$scaled.Height)}finally{$g.Dispose()}
  $buffer=[IO.MemoryStream]::new()
  try{$scaled.Save($buffer,[Drawing.Imaging.ImageFormat]::Png);$bytes=$buffer.ToArray()}finally{$buffer.Dispose()}
 }finally{$scaled.Dispose()}
 $asTask=[System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|Select-Object -First 1
 function Await($operation,[Type]$type){$task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation));$task.GetAwaiter().GetResult()}
 $stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
 $writer=[Windows.Storage.Streams.DataWriter]::new($stream)
 try{$writer.WriteBytes($bytes);[void](Await ($writer.StoreAsync()) ([uint32]));[void]$writer.DetachStream()}finally{$writer.Dispose()}
 $stream.Seek(0)
 $decoder=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
 $software=Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
 $ocr=Await ($engine.RecognizeAsync($software)) ([Windows.Media.Ocr.OcrResult])
 $rows=@(Read-ChatWords @($ocr.Lines|ForEach-Object {$_.Words}) $scale $target.height)
 Result $true @($rows|Select-Object -Last 100) $target.handle '直播姬独立弹幕窗口' 'livehime-local-ocr' ''
}catch{
 Result $false @() 0 '' 'livehime-local-ocr' $(if($_.Exception.Message -eq 'ocr_unavailable'){'本机未安装可用的 Windows 文字识别语言。'}else{'独立弹幕窗口本机文字识别失败，请保持窗口未最小化后重试。'})
}finally{
 if($software){$software.Dispose()};if($stream){$stream.Dispose()};if($bitmap){$bitmap.Dispose()}
}
