use crate::*;
use std::path::Path;

pub fn blocked(directory:&Path,version:&str)->bool {
    fs::read(directory.join("updater/blocked.json")).ok().and_then(|v|serde_json::from_slice::<Value>(&v).ok()).is_some_and(|v|v["version"]==version)
}
fn is_update_restart(state:&Value)->bool {
    state["probation"]==true&&state["phase"]=="testing"&&state["version"]==env!("CARGO_PKG_VERSION")
        &&state["previousVersion"].as_str().is_some_and(|v|!v.is_empty()&&v!=env!("CARGO_PKG_VERSION"))
}
pub fn update_restart(directory:&Path)->bool {
    // Also recognizes upgrades launched by older clients that did not pass --background.
    std::env::args().any(|a|a=="--managed-client")&&fs::read(directory.join("updater/state.json")).ok()
        .and_then(|bytes|serde_json::from_slice::<Value>(&bytes).ok()).is_some_and(|state|is_update_restart(&state))
}
fn prepare(directory:&Path)->Result<(),String>{
    fs::create_dir_all(directory.join("client")).map_err(|e|e.to_string())?;
    fs::create_dir_all(directory.join("updater")).map_err(|e|e.to_string())?;
    let path=directory.join("updater/launcher.ps1");
    let content=concat!("\u{feff}",include_str!("update-launcher.ps1"));
    if fs::read(&path).ok().as_deref()==Some(content.as_bytes()){return Ok(())}
    let temp=directory.join(format!("updater/launcher-{}.tmp",std::process::id()));
    fs::write(&temp,content).map_err(|e|e.to_string())?;
    fs::rename(temp,path).map_err(|e|e.to_string())
}
pub fn stage(directory:&Path,current:&Path,bytes:&[u8],version:&str)->Result<(),String>{
    prepare(directory)?;
    let area=directory.join("updater");
    // Older installations have no fixed client yet; preserve the actual running base.
    if !directory.join("client/PlanaAlive.exe").exists(){fs::copy(current,area.join("previous.exe")).map_err(|e|e.to_string())?;}
    use std::io::Write;
    let mut file=fs::File::create(area.join("next.part")).map_err(|e|e.to_string())?;
    file.write_all(bytes).and_then(|_|file.sync_all()).map_err(|e|e.to_string())?;
    drop(file);
    fs::rename(area.join("next.part"),area.join("next.exe")).map_err(|e|e.to_string())?;
    store(area.join("pending.json"),&json!({"version":version,"baseVersion":env!("CARGO_PKG_VERSION"),"hash":releases::hash(bytes)}))
}
pub fn launch(directory:&Path,parent:u32,background:bool)->Result<(),String>{
    let mut command=std::process::Command::new("powershell.exe");
    command.args(["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File"])
        .arg(directory.join("updater/launcher.ps1")).arg("-Root").arg(directory)
        .arg("-ParentProcessId").arg(parent.to_string());
    if background{command.arg("-Background");}
    if std::env::args().any(|a|a=="--bilibili-login"){command.arg("-Login");}
    #[cfg(windows)]{use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
    command.spawn().map(|_|()).map_err(|e|format!("无法启动更新守护：{e}"))
}
pub fn ready(directory:&Path){
    if std::env::args().any(|a|a=="--managed-client"){
        let testing=fs::read(directory.join("updater/state.json")).ok().and_then(|b|serde_json::from_slice::<Value>(&b).ok()).is_some_and(|v|v["probation"]==true);
        if testing{let _=fs::write(directory.join(format!("updater/ready-{}",std::process::id())),b"ready");}
    }
}
pub fn bootstrap()->Result<bool,String>{
    if cfg!(debug_assertions)||!cfg!(windows)||std::env::args().any(|a|a=="--managed-client"){return Ok(false)}
    let directory=PathBuf::from(std::env::var_os("APPDATA").ok_or("用户应用目录不可用")?).join("com.planaalive.next");
    let current=std::env::current_exe().map_err(|e|e.to_string())?;
    let target=directory.join("client/PlanaAlive.exe");
    if !current.eq_ignore_ascii_case_path(&target){
        let state=fs::read(directory.join("updater/state.json")).ok().and_then(|v|serde_json::from_slice::<Value>(&v).ok());
        let newer=state.as_ref().and_then(|s|s["version"].as_str()).is_none_or(|v|releases::compare_versions(env!("CARGO_PKG_VERSION"),v).is_ok_and(|o|o.is_gt()));
        if (!target.exists()||newer)&&!blocked(&directory,env!("CARGO_PKG_VERSION")) {
            let bytes=fs::read(&current).map_err(|e|e.to_string())?;
            stage(&directory,&current,&bytes,env!("CARGO_PKG_VERSION"))?;
        }
    }else{
        prepare(&directory)?;
    }
    if !directory.join("updater/launcher.ps1").exists(){prepare(&directory)?;}
    launch(&directory,std::process::id(),std::env::args().any(|a|a=="--background"))?;
    Ok(true)
}
trait PathCaseEq{fn eq_ignore_ascii_case_path(&self,other:&Path)->bool;}
impl PathCaseEq for PathBuf{fn eq_ignore_ascii_case_path(&self,other:&Path)->bool{self.to_string_lossy().eq_ignore_ascii_case(&other.to_string_lossy())}}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_managed_version_upgrades_skip_foreground_startup(){
        let state=json!({"probation":true,"phase":"testing","version":env!("CARGO_PKG_VERSION"),"previousVersion":"0.4.0-alpha.34"});
        assert!(is_update_restart(&state));
        for change in [json!({"probation":false}),json!({"phase":"healthy"}),json!({"phase":"rolled-back"}),json!({"version":"0.4.0-alpha.34"}),json!({"previousVersion":env!("CARGO_PKG_VERSION")}),json!({"previousVersion":""}),json!({"previousVersion":null})]{
            let mut candidate=state.clone();candidate.as_object_mut().unwrap().extend(change.as_object().unwrap().clone());
            assert!(!is_update_restart(&candidate));
        }
    }
    #[test]
    fn staging_uses_fixed_paths_and_preserves_the_running_base(){
        let root=std::env::temp_dir().join(format!("plana-updater-test-{}-{}",std::process::id(),chrono::Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(&root).unwrap();
        let original=root.join("original.exe");fs::write(&original,b"MZ old binary").unwrap();
        stage(&root,&original,b"MZ replacement","0.4.0-alpha.30").unwrap();
        assert_eq!(fs::read(root.join("updater/previous.exe")).unwrap(),b"MZ old binary");
        assert_eq!(fs::read(root.join("updater/next.exe")).unwrap(),b"MZ replacement");
        assert!(!root.join("versions").exists());
        let pending:Value=serde_json::from_slice(&fs::read(root.join("updater/pending.json")).unwrap()).unwrap();
        assert_eq!(pending["hash"],releases::hash(b"MZ replacement"));
        assert!(!blocked(&root,"0.4.0-alpha.30"));
        store(root.join("updater/blocked.json"),&json!({"version":"0.4.0-alpha.30"})).unwrap();
        assert!(blocked(&root,"0.4.0-alpha.30"));assert!(!blocked(&root,"0.4.0-alpha.31"));
        fs::remove_dir_all(root).unwrap();
    }
}
