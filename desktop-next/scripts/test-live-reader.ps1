$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Invoke-Expression (Get-Content "$PSScriptRoot/../src-tauri/src/live-ocr-parser.ps1" -Raw -Encoding UTF8)
function Word($text,$x,$y,$height=16){
 [pscustomobject]@{Text=$text;BoundingRect=[pscustomobject]@{X=$x;Y=$y;Height=$height;Bottom=$y+$height}}
}
function Check($condition,$message){if(!$condition){throw $message}}
$words=@(
 (Word '设置:' 10 10),(Word '按钮' 100 10),
 (Word '甲:' 20 60),(Word '感' 100 61),(Word '谢' 118 61),(Word '点赞' 136 61),
 (Word '直播小助手：' 20 110),(Word '系统通知' 150 110),
 (Word '乙进入直播间' 20 150),
 (Word '丙:' 20 200),(Word '如何送出礼物？' 100 200),
 (Word '第二行' 20 220),
 (Word '丁:' 20 270),(Word 'hello' 100 270),(Word 'world' 20 290),
 (Word '输入框:' 20 350),(Word '草稿' 100 350)
)
$rows=@(Read-ChatWords $words 1 375)
Check ($rows.Count -eq 3) 'Must exclude toolbar, system notices, entry events and input draft'
Check ($rows[0].text -eq '感谢点赞') 'Merge split OCR name/body and normalize CJK spacing'
Check ($rows[1].text -eq '如何送出礼物？第二行') 'Preserve viewer content containing event words and wrapped lines'
Check ($rows[2].text -eq 'hello world') 'Preserve English word separation across wrapped lines'
Check ($rows[0].text -notmatch '甲') 'Do not send sender identity as message text'
$changed=@(Read-ChatWords @((Word '变化的徽章甲:' 20 60),(Word '感谢点赞' 100 60)) 1 375)
Check ($changed[0].id -eq $rows[0].id) 'Badge/name OCR must not change message identity'
$duplicates=@(Read-ChatWords @((Word '甲: 重复' 20 60),(Word '乙: 重复' 20 100)) 1 375)
Check ($duplicates.Count -eq 2 -and $duplicates[0].id -ne $duplicates[1].id) 'Keep repeated messages as distinct visible occurrences'
Check (@(Read-ChatWords @() 1 375).Count -eq 0) 'Empty chat is valid'
Write-Output 'PASS: local OCR parsing (8 assertions)'
