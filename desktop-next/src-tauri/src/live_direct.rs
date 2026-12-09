//! Direct Bilibili text transport. No screenshots, OCR, relay or provider calls.
use crate::*;
use futures_util::{SinkExt, StreamExt};
use md5::{Digest, Md5};
use std::{collections::VecDeque, io::Read, sync::Arc};
use tokio_tungstenite::{connect_async, tungstenite::{client::IntoClientRequest, Message}};

const MAX_PACKET: usize = 2 * 1024 * 1024;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
#[derive(Default)]
struct Inbox { connected: bool, error: String, messages: VecDeque<Value>, received: u64 }
pub struct Direct { inbox: Arc<Mutex<Inbox>>, cancel: tokio_util::sync::CancellationToken }
impl Drop for Direct { fn drop(&mut self) { self.cancel.cancel(); } }
impl Direct {
    pub fn poll(&self, room: &str) -> Value {
        let mut s = self.inbox.lock().unwrap();
        let messages: Vec<_> = s.messages.drain(..).collect();
        json!({"running":true,"room":room,"source":"bilibili-direct","chatFound":s.connected,
            "error":s.error,"messages":messages,"received":s.received,"title":"哔哩哔哩直播"})
    }
}
pub fn login(app: &tauri::AppHandle) -> Result<Value, String> {
    if let Some(w) = app.get_webview_window("bilibili-login") { let _ = w.show(); let _ = w.set_focus(); }
    else {
        WebviewWindowBuilder::new(app,"bilibili-login",WebviewUrl::External("https://passport.bilibili.com/login".parse().unwrap()))
            .title("登录 B站 · 登录后返回普拉娜开启直播模式").inner_size(980.,720.)
            .on_navigation(|url| url.scheme()=="https" && url.host_str().is_some_and(|h|h=="bilibili.com"||h.ends_with(".bilibili.com")))
            .on_new_window(|_,_|tauri::webview::NewWindowResponse::Deny)
            .build().map_err(|_|"无法打开 B站登录窗口")?;
    }
    Ok(json!({"opened":true}))
}
pub fn start(app: tauri::AppHandle, window: &WebviewWindow, room: String) -> Result<Direct,String> {
    // WebView2's cookie store stays local. Never log or send credentials to the model/server.
    let cookies = window.cookies_for_url("https://api.live.bilibili.com/".parse().unwrap()).map_err(|_|"无法读取 B站登录状态")?;
    let cookie = cookies.iter().filter(|c|matches!(c.name(),"SESSDATA"|"DedeUserID"|"bili_jct"|"buvid3"|"buvid4"|"b_nut"))
        .map(|c|format!("{}={}",c.name(),c.value())).collect::<Vec<_>>().join("; ");
    let buvid = cookies.iter().find(|c|c.name()=="buvid3").map(|c|c.value().to_owned()).unwrap_or_default();
    let direct=Direct{inbox:Arc::new(Mutex::new(Inbox::default())),cancel:tokio_util::sync::CancellationToken::new()};
    let inbox=direct.inbox.clone();let cancel=direct.cancel.clone();
    tauri::async_runtime::spawn(async move {
        let client=match reqwest::Client::builder().user_agent(UA).timeout(Duration::from_secs(12)).build(){Ok(c)=>c,Err(_)=>return};
        let mut retry=0u32;
        loop {
            let result=tokio::select! { _=cancel.cancelled()=>break, r=connect(&app,&client,&cookie,&buvid,&room,&inbox)=>r };
            if cancel.is_cancelled(){break}
            {let mut s=inbox.lock().unwrap();s.connected=false;s.error=result.err().unwrap_or_else(||"弹幕连接已断开，正在重连".into());}
            diagnostics::live_event(&app.state::<Runtime>().directory,"live_disconnected",0);
            let _=app.emit("live-messages",());
            retry=retry.saturating_add(1);let delay=(2u64.pow(retry.min(5))).min(30);
            tokio::select! { _=cancel.cancelled()=>break, _=tokio::time::sleep(Duration::from_secs(delay))=>{} }
        }
    });
    Ok(direct)
}
fn signed_query(room: &str, time: u64, image: &str, sub: &str) -> Result<String,String> {
    let key=format!("{image}{sub}");let key=key.as_bytes();
    let order=[46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13];
    if key.len()!=64||!key.iter().all(u8::is_ascii_hexdigit){return Err("B站登录签名数据无效".into())}
    let salt:String=order.iter().map(|&i|key[i] as char).collect();
    let query=format!("id={room}&type=0&wts={time}");let hash=Md5::digest(format!("{query}{salt}"));
    Ok(format!("{query}&w_rid={hash:x}"))
}
async fn get(client:&reqwest::Client,cookie:&str,url:&str)->Result<Value,String>{
    let r=client.get(url).header("Cookie",cookie).header("Referer","https://live.bilibili.com/").send().await.map_err(|_|"B站接口连接失败".to_owned())?;
    let status=r.status();if !status.is_success(){return Err(format!("B站接口 HTTP {}，稍后自动重试",status.as_u16()))}
    let bytes=r.bytes().await.map_err(|_|"B站接口读取失败")?;
    if bytes.len()>MAX_PACKET{return Err("B站接口响应过大".into())}
    serde_json::from_slice(&bytes).map_err(|_|"B站接口响应格式无效".into())
}
fn key(value:&Value)->&str{value.as_str().unwrap_or("").rsplit('/').next().unwrap_or("").split('.').next().unwrap_or("")}
async fn connect(app:&tauri::AppHandle,client:&reqwest::Client,cookie:&str,buvid:&str,room:&str,inbox:&Arc<Mutex<Inbox>>)->Result<(),String>{
    let nav=get(client,cookie,"https://api.bilibili.com/x/web-interface/nav").await?;
    let uid=if nav["data"]["isLogin"]==true{nav["data"]["mid"].as_u64().ok_or("B站账户状态无效，请重新登录")?}else{0};
    let device=if buvid.is_empty(){get(client,cookie,"https://api.bilibili.com/x/frontend/finger/spi").await?["data"]["b_3"].as_str().unwrap_or("").to_owned()}else{buvid.to_owned()};
    if device.is_empty(){return Err("B站设备凭据尚未就绪，请在登录窗口打开 B站首页后重试".into())}
    let room_data=get(client,cookie,&format!("https://api.live.bilibili.com/room/v1/Room/room_init?id={room}")).await?;
    let room_id=room_data["data"]["room_id"].as_u64().ok_or("直播间不存在或暂不可用")?;
    let query=signed_query(&room_id.to_string(),system::now()/1000,key(&nav["data"]["wbi_img"]["img_url"]),key(&nav["data"]["wbi_img"]["sub_url"]))?;
    let config=get(client,cookie,&format!("https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo?{query}")).await?;
    if config["code"]!=0{return Err(format!("B站弹幕接口拒绝连接（{}）；请重新登录或稍后重试",config["code"].as_i64().unwrap_or(-1)))}
    let host=config["data"]["host_list"][0]["host"].as_str().filter(|h|h.ends_with(".chat.bilibili.com")&&h.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'.'||c==b'-')).ok_or("B站弹幕地址无效")?;
    let token=config["data"]["token"].as_str().filter(|t|!t.is_empty()).ok_or("B站弹幕凭据无效")?;
    let mut request=format!("wss://{host}/sub").into_client_request().map_err(|_|"弹幕连接地址无效")?;
    request.headers_mut().insert("User-Agent",UA.parse().unwrap());request.headers_mut().insert("Origin","https://live.bilibili.com".parse().unwrap());
    let (mut ws,_)=tokio::time::timeout(Duration::from_secs(12),connect_async(request)).await.map_err(|_|"弹幕连接超时")?.map_err(|_|"无法连接 B站弹幕服务")?;
    let auth=json!({"uid":uid,"roomid":room_id,"protover":3,"platform":"web","type":2,"buvid":device,"key":token});
    ws.send(Message::Binary(packet(7,auth.to_string().as_bytes()).into())).await.map_err(|_|"发送弹幕认证失败")?;
    let auth_deadline=tokio::time::sleep(Duration::from_secs(12));tokio::pin!(auth_deadline);
    let mut heartbeat=tokio::time::interval(Duration::from_secs(30));let mut authenticated=false;
    let mut received_at=std::time::Instant::now();
    loop {
        tokio::select! {
            _=&mut auth_deadline, if !authenticated => return Err("弹幕认证超时".into()),
            _=heartbeat.tick()=>{if received_at.elapsed()>Duration::from_secs(70){return Err("弹幕服务长时间未响应，正在重连".into())}ws.send(Message::Binary(packet(2,b"[object Object]").into())).await.map_err(|_|"弹幕心跳发送失败")?;},
            next=tokio::time::timeout(Duration::from_secs(70),ws.next())=>{
                let msg=next.map_err(|_|"弹幕服务长时间未响应")?.ok_or("弹幕连接已关闭")?.map_err(|_|"弹幕连接中断")?;
                received_at=std::time::Instant::now();
                match msg {
                    Message::Binary(bytes)=>{
                        let mut events=Vec::new();decode(&bytes,0,&mut events)?;
                        let mut changed=false;let mut s=inbox.lock().unwrap();let previous_count=s.received;
                        for event in events {match event {
                            Event::Auth(code)=>{if code!=0{return Err(format!("B站弹幕认证失败（{code}）"))}authenticated=true;s.connected=true;s.error.clear();changed=true;diagnostics::live_event(&app.state::<Runtime>().directory,"live_authenticated",0);},
                            Event::Text(text,sender)=>{if authenticated{s.received+=1;s.messages.push_back(json!({"text":text,"sender":sender,"at":system::now()}));while s.messages.len()>100{s.messages.pop_front();}changed=true;}},
                        }}let count=s.received-previous_count;drop(s);if changed{if count>0{diagnostics::live_event(&app.state::<Runtime>().directory,"live_received",count);}let _=app.emit("live-messages",());}
                    },
                    Message::Ping(data)=>{ws.send(Message::Pong(data)).await.map_err(|_|"弹幕心跳响应失败")?;},
                    Message::Close(_)=>return Err("弹幕连接已关闭".into()),_=>{}
                }
            }
        }
    }
}
fn packet(op:u32,body:&[u8])->Vec<u8>{let mut p=Vec::with_capacity(16+body.len());p.extend_from_slice(&((16+body.len())as u32).to_be_bytes());p.extend_from_slice(&16u16.to_be_bytes());p.extend_from_slice(&1u16.to_be_bytes());p.extend_from_slice(&op.to_be_bytes());p.extend_from_slice(&1u32.to_be_bytes());p.extend_from_slice(body);p}
#[derive(Debug,PartialEq)]
enum Event{Auth(i64),Text(String,Value)}
fn sender(value:&Value)->Value{
    let uid=value[0].as_u64().filter(|n|*n>0).map(|n|n.to_string()).or_else(||value[0].as_str().filter(|s|s.len()<=20&&!s.starts_with('0')&&!s.is_empty()&&s.bytes().all(|c|c.is_ascii_digit())).map(str::to_owned)).unwrap_or_default();
    let name:String=value[1].as_str().unwrap_or("").chars().filter(|c|!c.is_control()).take(40).collect();
    json!({"uid":uid,"name":name})
}
fn decode(bytes:&[u8],depth:u8,events:&mut Vec<Event>)->Result<(),String>{
    if depth>3||bytes.len()>MAX_PACKET{return Err("弹幕数据超出限制".into())}
    let mut offset=0;
    while offset<bytes.len(){
        if bytes.len()-offset<16{return Err("弹幕数据不完整".into())}
        let p=&bytes[offset..];let length=u32::from_be_bytes(p[..4].try_into().unwrap())as usize;let header=u16::from_be_bytes(p[4..6].try_into().unwrap())as usize;
        if header<16||length<header||length>p.len(){return Err("弹幕数据长度无效".into())}
        let version=u16::from_be_bytes(p[6..8].try_into().unwrap());let op=u32::from_be_bytes(p[8..12].try_into().unwrap());let body=&p[header..length];offset+=length;
        if op==5 && (version==2||version==3){let mut expanded=Vec::new();let source:Box<dyn Read>=if version==2{Box::new(flate2::read::ZlibDecoder::new(body))}else{Box::new(brotli::Decompressor::new(body,4096))};source.take((MAX_PACKET+1)as u64).read_to_end(&mut expanded).map_err(|_|"弹幕解压失败")?;decode(&expanded,depth+1,events)?;}
        else if op==8{let v:Value=serde_json::from_slice(body).map_err(|_|"弹幕认证格式无效")?;events.push(Event::Auth(v["code"].as_i64().unwrap_or(-1)));}
        else if op==5{if let Ok(v)=serde_json::from_slice::<Value>(body){if v["cmd"].as_str().is_some_and(|s|s.split(':').next()==Some("DANMU_MSG")){if let Some(text)=v["info"][1].as_str(){let text:String=text.chars().filter(|c|!c.is_control()||*c=='\n').take(240).collect();if !text.trim().is_empty(){events.push(Event::Text(text,sender(&v["info"][2])));}}}}}
        if events.len()>1000{return Err("弹幕数量超出限制".into())}
    }Ok(())
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn reads_message_sender_and_auth(){let mut bytes=packet(8,br#"{"code":0}"#);bytes.extend(packet(5,r#"{"cmd":"DANMU_MSG:4:0:2:2:2:0","info":[[],"晚上好",[123,"private name"]]}"#.as_bytes()));bytes.extend(packet(5,br#"{"cmd":"INTERACT_WORD","data":{"uname":"private"}}"#));let mut events=vec![];decode(&bytes,0,&mut events).unwrap();assert_eq!(events,vec![Event::Auth(0),Event::Text("晚上好".into(),json!({"uid":"123","name":"private name"}))]);}
 #[test]fn compressed_packets_are_bounded_and_validated(){use std::io::Write;let body=packet(5,br#"{"cmd":"DANMU_MSG","info":[[],"hello"]}"#);for version in [2u16,3]{let mut compressed=Vec::new();if version==2{let mut e=flate2::write::ZlibEncoder::new(&mut compressed,flate2::Compression::fast());e.write_all(&body).unwrap();e.finish().unwrap();}else{let mut e=brotli::CompressorWriter::new(&mut compressed,4096,3,22);e.write_all(&body).unwrap();}let mut p=packet(5,&compressed);p[6..8].copy_from_slice(&version.to_be_bytes());let mut events=vec![];decode(&p,0,&mut events).unwrap();assert_eq!(events,vec![Event::Text("hello".into(),json!({"uid":"","name":""}))]);}assert!(decode(&[0;16],0,&mut vec![]).is_err());assert!(decode(&body[..18],0,&mut vec![]).is_err());assert!(decode(&body,4,&mut vec![]).is_err());}
 #[test]fn signature_is_stable_and_requires_keys(){assert!(signed_query("123",1,"bad","").is_err());assert_eq!(signed_query("123",1,"0123456789abcdef0123456789abcdef","fedcba9876543210fedcba9876543210").unwrap(),"id=123&type=0&wts=1&w_rid=0e77dfcd3334bd7b243d78c5fb9d91ee");}
 #[test]fn stop_cancels_connection_and_poll_drains_messages_once(){let token=tokio_util::sync::CancellationToken::new();let direct=Direct{inbox:Arc::new(Mutex::new(Inbox{connected:true,messages:VecDeque::from([json!({"text":"hello","at":1})]),..Default::default()})),cancel:token.clone()};assert_eq!(direct.poll("123")["messages"].as_array().unwrap().len(),1);assert!(direct.poll("123")["messages"].as_array().unwrap().is_empty());drop(direct);assert!(token.is_cancelled());}
}
