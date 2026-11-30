use crate::*;
#[derive(Default)]
pub struct Live {pub room:String,pub vision:bool,pub sample:Value,pub messages:Vec<Value>,pub frame:Option<Value>,pub previous:Vec<String>,pub primed:bool,pub handle:isize,pub epoch:u64}
pub fn room_id(input:&str)->Result<String,String>{let re=regex::Regex::new(r"^(?:https://live\.bilibili\.com/)?([1-9][0-9]{0,11})(?:/?(?:\?[^#]*)?)?$").unwrap();re.captures(input.trim()).map(|c|c[1].into()).ok_or("请输入哔哩哔哩房间号或直播间网址".into())}
fn fresh_rows(previous:&[String],rows:&[String])->usize{(0..=previous.len().min(rows.len())).rev().find(|&n|previous[previous.len()-n..]==rows[..n]).unwrap_or(0)}
#[tauri::command]
pub async fn live_command(app:tauri::AppHandle,window:WebviewWindow,action:String,room:String,vision:bool)->Result<Value,String>{
 authorize(&window)?;
 match action.as_str(){
 "start"=>{let id=if room.trim().is_empty(){"1".into()}else{room_id(&room)?};let runtime=app.state::<Runtime>();let mut live=runtime.live.lock().unwrap();let epoch=live.epoch.wrapping_add(1);*live=Live{room:id.clone(),vision,epoch,..Default::default()};Ok(json!({"running":true,"room":id,"source":"livehime-accessibility"}))},
 "stop"=>{let runtime=app.state::<Runtime>();let mut live=runtime.live.lock().unwrap();let epoch=live.epoch.wrapping_add(1);*live=Live{epoch,..Default::default()};Ok(json!({"running":false}))},
 "show"=>Ok(json!({"message":"请在哔哩哔哩直播姬中打开独立弹幕窗口"})),
 "poll"=>{
  let epoch={let runtime=app.state::<Runtime>();let live=runtime.live.lock().unwrap();if live.room.is_empty(){return Ok(json!({"running":false}))}live.epoch};
  let data=tauri::async_runtime::spawn_blocking(||system::query(include_str!("live-reader.ps1"))).await.map_err(|_|"弹幕读取中断")??;
  let runtime=app.state::<Runtime>();let mut live=runtime.live.lock().unwrap();if live.epoch!=epoch||live.room.is_empty(){return Ok(json!({"running":false}))}
  let rows:Vec<Value>=data["rows"].as_array().cloned().unwrap_or_default();let keys:Vec<String>=rows.iter().map(|r|format!("{}:{}",r["id"].as_str().unwrap_or(""),r["text"].as_str().unwrap_or(""))).collect();
  let start=if live.primed{fresh_rows(&live.previous,&keys)}else{keys.len()};let messages:Vec<Value>=rows.iter().skip(start).filter_map(|r|r["text"].as_str()).map(|t|json!({"text":t.chars().take(240).collect::<String>(),"at":system::now()})).collect();
  if data["chatFound"]==true {live.primed=true;live.previous=keys;live.handle=data["handle"].as_i64().unwrap_or(0) as isize;}
  Ok(json!({"running":true,"room":live.room,"title":data["title"],"chatFound":data["chatFound"],"error":data["error"],"messages":messages,"source":"livehime-accessibility"}))
 },
 "frame"=>{let (enabled,handle)={let runtime=app.state::<Runtime>();let live=runtime.live.lock().unwrap();(live.vision,live.handle)};if !enabled||handle==0{return Ok(Value::Null)}tauri::async_runtime::spawn_blocking(move||vision::capture(handle)).await.map_err(|_|"直播画面读取中断")?},
 _=>Err("不支持的直播操作".into())
 }
}
#[cfg(test)]mod tests{use super::*;#[test]fn validate_room(){assert_eq!(room_id("https://live.bilibili.com/123?x=1").unwrap(),"123");assert!(room_id("https://evil.example/123").is_err())}#[test]fn follows_scroll_without_replaying(){let a=vec!["a".into(),"b".into(),"c".into()];let b=vec!["b".into(),"c".into(),"d".into()];assert_eq!(fresh_rows(&a,&b),2);assert_eq!(fresh_rows(&b,&b),3);assert_eq!(fresh_rows(&a,&vec!["new".into()]),0);}}
