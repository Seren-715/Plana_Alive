function Read-ChatWords($words,$scale,$height){
 # Merge username/body fragments sharing a baseline; retain only the body.
 $words=@($words|Where-Object {$_.BoundingRect.Y -gt 38*$scale -and $_.BoundingRect.Bottom -lt ($height-18)*$scale -and $_.BoundingRect.Height -ge 12*$scale}|Sort-Object {$_.BoundingRect.Y})
 $groups=[Collections.Generic.List[object]]::new()
 foreach($word in $words){
  $box=$word.BoundingRect;$cy=$box.Y+$box.Height/2
  $group=$groups|Where-Object {[Math]::Abs($_.y-$cy) -lt [Math]::Max(7*$scale,$box.Height*.45)}|Select-Object -Last 1
  if(!$group){$group=@{y=$cy;height=$box.Height;words=[Collections.Generic.List[object]]::new()};$groups.Add($group)}
  $group.words.Add($word)
 }
 $messages=[Collections.Generic.List[object]]::new();$last=$null
 foreach($group in ($groups|Sort-Object {$_.y})){
  $text=([string]::Join(' ',@($group.words|Sort-Object {$_.BoundingRect.X}|ForEach-Object {$_.Text}))).Trim()
  $text=$text -replace '(?<=[\p{IsCJKUnifiedIdeographs}])\s+|\s+(?=[\p{IsCJKUnifiedIdeographs}，。！？：、])',''
  if($text -match '^(直播小助手|系统|系统消息)[：:]'){$last=$null;continue}
  if($text -match '^(.{1,80}?)[：:]\s*(.+)$'){
   $body=$Matches[2].Trim();$last=@{text=$body;y=$group.y;height=$group.height};$messages.Add($last)
  }elseif($text -match '进入直播间|来到直播间|送出|赠送|点赞了|关注了'){$last=$null
  }elseif($last -and $group.y-$last.y -lt $last.height*1.8){
   $space=if($last.text -match '[a-zA-Z0-9]$' -and $text -match '^[a-zA-Z0-9]'){' '}else{''}
   $last.text+=$space+$text;$last.y=$group.y
  }else{$last=$null}
 }
 $rows=[Collections.Generic.List[object]]::new();$counts=@{};$sha=[Security.Cryptography.SHA256]::Create()
 try{foreach($message in $messages){
  if(!$message.text -or $message.text.Length -gt 500){continue}
  # Badge/username OCR changes must not turn an existing message into a new one.
  $key=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($message.text)))).Replace('-','').Substring(0,24)
  $counts[$key]=1+$counts[$key];$rows.Add(@{id=$key+'-'+$counts[$key];text=$message.text})
 }}finally{$sha.Dispose()}
 return @($rows|Select-Object -Last 100)
}
