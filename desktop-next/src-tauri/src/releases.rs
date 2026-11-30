use crate::*;
pub fn verify(envelope: &Value) -> Result<Value, String> {
    let payload = envelope["payload"]
        .as_str()
        .filter(|s| s.len() <= 40000)
        .ok_or("公告格式无效")?;
    let signature = STANDARD
        .decode(envelope["signature"].as_str().ok_or("公告缺少签名")?)
        .map_err(|_| "公告签名无效")?;
    let pem: Value = serde_json::from_str(include_str!("../../../desktop/update-public-key.json"))
        .map_err(|_| "公告公钥无效")?;
    let encoded = pem["publicKey"]
        .as_str()
        .ok_or("公钥无效")?
        .lines()
        .filter(|l| !l.starts_with('-'))
        .collect::<String>();
    let key = STANDARD.decode(encoded).map_err(|_| "公钥无效")?;
    let key = key.get(key.len().saturating_sub(32)..).ok_or("公钥无效")?;
    ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, key)
        .verify(payload.as_bytes(), &signature)
        .map_err(|_| "公告签名校验失败")?;
    let value: Value =
        serde_json::from_slice(&STANDARD.decode(payload).map_err(|_| "公告编码无效")?)
            .map_err(|_| "公告格式无效")?;
    let at =
        chrono::DateTime::parse_from_rfc3339(value["checkedAt"].as_str().ok_or("公告缺少时间")?)
            .map_err(|_| "公告时间无效")?;
    if value["schema"] != 1
        || value["channel"] != "Pre-Release"
        || (chrono::Utc::now().timestamp() - at.timestamp()).abs() > 86400
    {
        return Err("公告无效或已过期".into());
    }
    if let Some(a) = value.get("announcement") {
        if a["id"].as_str().is_none_or(|s| s.len() > 100)
            || a["title"].as_str().is_none_or(|s| s.chars().count() > 120)
            || a["body"].as_str().is_none_or(|s| s.chars().count() > 6000)
        {
            return Err("公告内容无效".into());
        }
    }
    Ok(value)
}
#[tauri::command]
pub async fn check_releases(
    window: WebviewWindow,
    state: State<'_, Runtime>,
) -> Result<Value, String> {
    authorize(&window)?;
    let data = manifest(&state).await?;
    let native=data.get("native").filter(|n|!n.is_null());
    let mut available=false;let mut patch_available=false;
    if let Some(n)=native {
        validate_native(n)?;
        available=compare_versions(n["version"].as_str().unwrap(),env!("CARGO_PKG_VERSION"))?.is_gt();
        if let Some(p)=n.get("patch") {
            if p["baseVersion"]==env!("CARGO_PKG_VERSION") {
                let exe=fs::read(std::env::current_exe().map_err(|_|"程序路径不可用")?).map_err(|_|"无法读取当前程序")?;
                patch_available=hash(&exe)==p["baseSha256"].as_str().unwrap_or("");
            }
        }
    }
    Ok(json!({"announcement":data["announcement"],"version":native.map(|n|n["version"].clone()),"notes":native.map(|n|n["notes"].clone()),"compatible":native.is_some(),"available":available,"patchAvailable":available&&patch_available,"size":native.map(|n|n["size"].clone()),"patchSize":native.map(|n|n["patch"]["size"].clone()),"currentVersion":env!("CARGO_PKG_VERSION")}))
}
async fn manifest(state:&Runtime)->Result<Value,String>{
    let response = state
        .client
        .get(format!("{CLOUD}/api/releases/latest"))
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|_| "公告连接失败")?;
    if !response.status().is_success() {
        return Err("公告服务暂不可用".into());
    }
    let bytes = response.bytes().await.map_err(|_| "公告读取中断")?;
    if bytes.len() > 64000 {
        return Err("公告响应过大".into());
    }
    let envelope: Value = serde_json::from_slice(&bytes).map_err(|_| "公告格式无效")?;
    verify(&envelope)
}
pub fn hash(bytes:&[u8])->String{ring::digest::digest(&ring::digest::SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()}
pub fn compare_versions(a:&str,b:&str)->Result<std::cmp::Ordering,String>{
    fn parse(s:&str)->Result<(Vec<u32>,Vec<&str>),String>{
        if !regex::Regex::new(r"^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-zA-Z0-9.-]{1,40})?$").unwrap().is_match(s){return Err("版本号无效".into())}
        let (main,pre)=s.split_once('-').unwrap_or((s,""));
        Ok((main.split('.').map(|n|n.parse().unwrap()).collect(),if pre.is_empty(){vec![]}else{pre.split('.').collect()}))
    }
    let (am,ap)=parse(a)?;let (bm,bp)=parse(b)?;let c=am.cmp(&bm);if !c.is_eq(){return Ok(c)}
    if ap.is_empty()||bp.is_empty(){return Ok(ap.is_empty().cmp(&bp.is_empty()))}
    for (x,y) in ap.iter().zip(&bp){let c=match (x.parse::<u64>(),y.parse::<u64>()){(Ok(x),Ok(y))=>x.cmp(&y),(Ok(_),Err(_))=>std::cmp::Ordering::Less,(Err(_),Ok(_))=>std::cmp::Ordering::Greater,_=>x.cmp(y)};if !c.is_eq(){return Ok(c)}}
    Ok(ap.len().cmp(&bp.len()))
}
fn digest_valid(v:&Value)->bool{v.as_str().is_some_and(|s|s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)))}
fn validate_artifact(n:&Value,artifact:&str,max:u64)->Result<(),String>{
    if n["artifact"]!=artifact||n["downloadPath"]!=format!("/api/releases/download/{artifact}")||!n["size"].as_u64().is_some_and(|s|s>0&&s<=max)||!digest_valid(&n["sha256"]){return Err("更新包元数据无效".into())}Ok(())
}
fn validate_native(n:&Value)->Result<(),String>{
    let version=n["version"].as_str().ok_or("缺少原生版本号")?;compare_versions(version,"0.0.0")?;
    if n["runtime"]!="tauri"||n["size"].as_u64().unwrap_or(0)<1000000{return Err("更新包不适用于原生客户端".into())}
    validate_artifact(n,&format!("PlanaAlive-{version}-Next.exe"),100000000)?;
    if let Some(p)=n.get("patch"){
        let base=p["baseVersion"].as_str().ok_or("缺少补丁基础版本")?;compare_versions(base,"0.0.0")?;
        if !digest_valid(&p["baseSha256"]){return Err("补丁基础校验信息无效".into())}
        validate_artifact(p,&format!("PlanaAlive-{base}-to-{version}-Next.patch.json"),40000000)?;
    }Ok(())
}
pub fn apply_patch(base:&[u8],patch:&Value,target:&Value)->Result<Vec<u8>,String>{
    if patch["schema"]!=2||patch["runtime"]!="tauri"||patch["version"]!=target["version"]||patch["targetSha256"]!=target["sha256"]||patch["targetSize"]!=target["size"]||patch["baseVersion"]!=target["patch"]["baseVersion"]||patch["baseSha256"]!=target["patch"]["baseSha256"]||patch["baseSha256"]!=hash(base){return Err("补丁与当前程序不匹配，请下载完整安装包".into())}
    let size=target["size"].as_u64().filter(|s|*s<=100000000).ok_or("补丁目标大小无效")? as usize;
    let ops=patch["operations"].as_array().filter(|a|!a.is_empty()&&a.len()<=10000).ok_or("补丁指令无效")?;
    let mut out=Vec::with_capacity(size);
    for op in ops {
        let obj=op.as_object().filter(|o|o.len()==1).ok_or("补丁指令格式无效")?;
        if let Some(copy)=obj.get("copy"){
            let c=copy.as_array().filter(|c|c.len()==2).ok_or("补丁复制范围无效")?;
            let start=c[0].as_u64().ok_or("补丁复制范围无效")?;let len=c[1].as_u64().ok_or("补丁复制范围无效")?;
            if len==0||start>base.len() as u64||len>base.len() as u64-start||len>size.saturating_sub(out.len()) as u64{return Err("补丁复制越界".into())}
            out.extend_from_slice(&base[start as usize..(start+len) as usize]);
        }else if let Some(data)=obj.get("data").and_then(Value::as_str){
            if data.len()>40000000{return Err("补丁数据过大".into())}
            let bytes=STANDARD.decode(data).map_err(|_|"补丁数据编码无效")?;
            if bytes.len()>size.saturating_sub(out.len()){return Err("补丁目标大小越界".into())}out.extend(bytes);
        }else{return Err("补丁含不支持的操作".into())}
    }
    if out.len()!=size||hash(&out)!=target["sha256"].as_str().unwrap_or(""){return Err("补丁合成校验失败".into())}Ok(out)
}
static UPDATE_BUSY:AtomicBool=AtomicBool::new(false);
static UPDATE_LAUNCHING:AtomicBool=AtomicBool::new(false);
static UPDATE_CANCEL:Mutex<Option<CancellationToken>>=Mutex::new(None);
#[tauri::command]
pub fn cancel_update(window:WebviewWindow)->Result<(),String>{authorize(&window)?;if UPDATE_LAUNCHING.load(Ordering::Acquire){return Err("正在切换到新版，请稍候".into())}if let Some(token)=UPDATE_CANCEL.lock().unwrap().as_ref(){token.cancel()}Ok(())}
#[tauri::command]
pub async fn install_update(app:tauri::AppHandle,window:WebviewWindow,state:State<'_,Runtime>,version:String,mode:String)->Result<(),String>{
    use std::io::Write;
    authorize(&window)?;
    if !matches!(mode.as_str(),"patch"|"full"){return Err("更新方式无效".into())}
    if UPDATE_BUSY.swap(true,Ordering::AcqRel){return Err("更新正在进行".into())}
    struct Reset;impl Drop for Reset{fn drop(&mut self){UPDATE_BUSY.store(false,Ordering::Release);UPDATE_LAUNCHING.store(false,Ordering::Release);*UPDATE_CANCEL.lock().unwrap()=None;}}
    let _reset=Reset;let token=CancellationToken::new();*UPDATE_CANCEL.lock().unwrap()=Some(token.clone());
    let report=|phase:&str,received:u64,total:u64|{let _=app.emit("update-progress",json!({"phase":phase,"received":received,"total":total,"percent":if total>0{received*100/total}else{0}}));};
    let operation=async {
        report("checking",0,0);let data=manifest(&state).await?;let n=&data["native"];validate_native(n)?;
        if n["version"]!=version||!compare_versions(&version,env!("CARGO_PKG_VERSION"))?.is_gt(){return Err("版本已变化，请重新检查更新".into())}
        let current=std::env::current_exe().map_err(|_|"程序路径不可用")?;
        let base=if mode=="patch"{let bytes=fs::read(&current).map_err(|_|"无法读取当前程序")?;if n["patch"]["baseVersion"]!=env!("CARGO_PKG_VERSION")||n["patch"]["baseSha256"]!=hash(&bytes){return Err("补丁与当前程序不匹配，请使用完整安装包".into())}Some(bytes)}else{None};
        let entry=if mode=="patch"{&n["patch"]}else{n};let total=entry["size"].as_u64().unwrap();
        let mut response=state.client.get(format!("{CLOUD}{}",entry["downloadPath"].as_str().unwrap())).timeout(Duration::from_secs(300)).send().await.map_err(|_|"更新包连接失败")?;
        if !response.status().is_success(){return Err(format!("更新包下载失败：HTTP {}",response.status().as_u16()))}
        if response.content_length().is_some_and(|s|s!=total){return Err("更新包大小已变化".into())}
        let mut bytes=Vec::with_capacity(total as usize);let mut progress=std::time::Instant::now();report("downloading",0,total);
        while let Some(part)=response.chunk().await.map_err(|_|"下载中断，请重试")?{
            if bytes.len()+part.len()>total as usize{return Err("下载内容超过签名大小".into())}bytes.extend_from_slice(&part);
            if progress.elapsed()>Duration::from_millis(100){report("downloading",bytes.len() as u64,total);progress=std::time::Instant::now()}
        }
        report("verifying",bytes.len() as u64,total);
        if bytes.len()!=total as usize||hash(&bytes)!=entry["sha256"].as_str().unwrap(){return Err("更新包校验失败，已保留原程序".into())}
        let executable=if let Some(base)=base{report("patching",total,total);let patch:Value=serde_json::from_slice(&bytes).map_err(|_|"补丁格式无效")?;apply_patch(&base,&patch,n)?}else{bytes};
        if !executable.starts_with(b"MZ"){return Err("更新包不是有效的 Windows 程序".into())}
        let directory=state.directory.join("versions").join(&version);fs::create_dir_all(&directory).map_err(|_|"无法创建新版目录")?;
        let target=directory.join("PlanaAlive.exe");let staged=directory.join("PlanaAlive.exe.part");
        {let mut file=fs::File::create(&staged).map_err(|_|"无法写入新版程序")?;file.write_all(&executable).and_then(|_|file.sync_all()).map_err(|_|"新版程序写入失败")?;}
        if target.exists(){fs::remove_file(&target).map_err(|_|"新版程序正在使用，请关闭后重试")?}fs::rename(&staged,&target).map_err(|_|"无法保存新版程序")?;
        UPDATE_LAUNCHING.store(true,Ordering::Release);
        if token.is_cancelled(){return Err("更新已取消".into())}
        report("launching",total,total);
        let mut command=std::process::Command::new(&target);command.arg("--after-update").arg(std::process::id().to_string()).arg(&current);
        #[cfg(windows)]{use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
        command.spawn().map_err(|_|"无法启动新版，原程序继续运行")?;
        tokio::time::sleep(Duration::from_millis(350)).await;app.exit(0);Ok(())
    };
    // Once launching begins, cancellation must not leave two active programs.
    tokio::select!{biased;r=operation=>r,_=token.cancelled()=>Err("更新已取消，原程序继续运行".into())}
}
pub fn after_update()->Option<PathBuf>{
    let args:Vec<String>=std::env::args().collect();let i=args.iter().position(|a|a=="--after-update")?;
    let parent=args.get(i+1)?.parse::<u32>().ok()?;let old=PathBuf::from(args.get(i+2)?);
    if !old.is_absolute()||old.extension().is_none_or(|e|!e.eq_ignore_ascii_case("exe")){return None}
    #[cfg(windows)]unsafe{use windows_sys::Win32::System::Threading::*;let handle=OpenProcess(0x00100000,0,parent);if !handle.is_null(){let result=WaitForSingleObject(handle,15000);windows_sys::Win32::Foundation::CloseHandle(handle);if result==258{std::process::exit(1)}}}
    #[cfg(not(windows))]let _=parent;
    Some(old)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unsigned_announcements() {
        assert!(verify(&json!({"payload":"e30=","signature":"bad"})).is_err());
    }
    #[test]fn version_order(){assert!(compare_versions("0.4.0-alpha.10","0.4.0-alpha.3").unwrap().is_gt());assert!(compare_versions("0.4.0","0.4.0-alpha.3").unwrap().is_gt());assert!(compare_versions("../bad","0.4.0").is_err());}
    #[test]fn patch_bounds_and_hash(){let base=b"MZabcdef";let output=b"MZabcXYZ";let target=json!({"version":"0.4.0","size":output.len(),"sha256":hash(output),"patch":{"baseVersion":"0.3.0","baseSha256":hash(base)}});let mut patch=json!({"schema":2,"runtime":"tauri","version":"0.4.0","baseVersion":"0.3.0","baseSha256":hash(base),"targetSha256":hash(output),"targetSize":output.len(),"operations":[{"copy":[0,5]},{"data":STANDARD.encode(b"XYZ")}]});assert_eq!(apply_patch(base,&patch,&target).unwrap(),output);patch["operations"][0]=json!({"copy":[999,5]});assert!(apply_patch(base,&patch,&target).is_err());}

}
