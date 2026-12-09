use crate::*;
#[derive(Default)]
pub struct Live {pub direct:Option<crate::live_direct::Direct>,pub room:String,pub epoch:u64}
pub fn validate_user_rules(value:&Value)->Result<(),String>{
 let rules=value.as_array().filter(|r|r.len()<=50).ok_or("最多保存 50 条弹幕身份规则")?;
 let mut ids=std::collections::HashSet::new();let mut targets=std::collections::HashSet::new();
 let valid=|v:&Value,max:usize|v.as_str().is_some_and(|s|s.encode_utf16().count()<=max&&!s.chars().any(char::is_control));
 for r in rules{
  if !r.as_object().is_some_and(|o|o.len()==6&&o.keys().all(|k|matches!(k.as_str(),"id"|"enabled"|"matchType"|"target"|"identity"|"address")))||!valid(&r["id"],80)||r["id"].as_str()==Some("")||!r["enabled"].is_boolean()||!valid(&r["target"],80)||!valid(&r["identity"],200)||!valid(&r["address"],40){return Err("弹幕身份规则格式无效".into())}
  let target=r["target"].as_str().unwrap();let kind=r["matchType"].as_str().unwrap_or("");
  if target.is_empty()||target.trim()!=target||r["identity"].as_str().unwrap().trim().is_empty()||!matches!(kind,"uid"|"name")||(kind=="uid"&&(target.len()>20||target.starts_with('0')||!target.bytes().all(|c|c.is_ascii_digit()))){return Err("请检查弹幕身份规则的账号和身份说明".into())}
  if !ids.insert(r["id"].as_str().unwrap())||!targets.insert((kind,target)){return Err("弹幕身份规则不能重复".into())}
 }
 Ok(())
}
pub fn room_id(input:&str)->Result<String,String>{let re=regex::Regex::new(r"^(?:https://live\.bilibili\.com/)?([1-9][0-9]{0,11})(?:/?(?:\?[^#]*)?)?$").unwrap();re.captures(input.trim()).map(|c|c[1].into()).ok_or("请输入哔哩哔哩房间号或直播间网址".into())}
#[tauri::command]
pub async fn live_command(app:tauri::AppHandle,window:WebviewWindow,action:String,room:String,vision:bool)->Result<Value,String>{
 authorize(&window)?;
 match action.as_str(){
 "login"=>crate::live_direct::login(&app),
 "start"=>{
  let id=room_id(&room)?;
  let runtime=app.state::<Runtime>();
  let remembered={let settings=runtime.settings.lock().unwrap();settings["liveEnabled"].as_bool().unwrap_or(false)&&room_id(settings["liveRoom"].as_str().unwrap_or("")).ok().as_ref()==Some(&id)};
  if !remembered {privacy::confirm(&window,&runtime,"直连 B站弹幕并记住开关状态","客户端直接接收指定直播间的新弹幕；如已登录 B站，会使用本机登录状态。弹幕正文、发送者 UID 与昵称，以及匹配的本机身份说明会交给文本回复模型。不读取窗口、不截图、不调用视觉模型。开启后重启会自动恢复此直播间；点击停止会断开连接并取消下次自动恢复。").await?;}
  let direct=crate::live_direct::start(app.clone(),&window,id.clone())?;
  persist_settings_with(&app,&runtime,false,|previous|validate(&json!({"liveEnabled":true,"liveRoom":id}),previous))?;
  let mut live=runtime.live.lock().unwrap();let epoch=live.epoch.wrapping_add(1);
  *live=Live{room:id.clone(),direct:Some(direct),epoch,..Default::default()};
  Ok(json!({"running":true,"room":id,"source":"bilibili-direct"}))
 },
 "stop"=>{let runtime=app.state::<Runtime>();{let mut live=runtime.live.lock().unwrap();let epoch=live.epoch.wrapping_add(1);*live=Live{epoch,..Default::default()};}persist_settings_with(&app,&runtime,false,|previous|validate(&json!({"liveEnabled":false}),previous))?;Ok(json!({"running":false}))},
 "show"=>Ok(json!({"message":"填写房间号并开启直播模式；B站要求认证时再登录。弹幕正文直达文本回复模型。"})),
 "poll"=>{let runtime=app.state::<Runtime>();let live=runtime.live.lock().unwrap();Ok(match &live.direct{Some(d)=>d.poll(&live.room),None=>json!({"running":false})})},
 "frame"=>{let _=vision;Ok(Value::Null)},
 _=>Err("不支持的直播操作".into())
 }
}
#[cfg(test)]mod tests{use super::*;#[test]fn validate_room(){assert_eq!(room_id("https://live.bilibili.com/123?x=1").unwrap(),"123");assert!(room_id("https://evil.example/123").is_err());assert!(room_id("").is_err());}}
