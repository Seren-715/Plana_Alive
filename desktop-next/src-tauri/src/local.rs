use crate::*;
pub fn initial() -> Value {
    json!({"character":"plana","expression":"00","mouthMode":"auto","mouth":0,"closedMouth":"Mouth_01","openMouth":"Mouth_04","gazeX":0,"gazeY":0,"followMouse":false,"zoom":1,"x":0,"y":0,"background":"transparent","subtitle":"","flip":false,"emotion":"custom","intensity":0.7,"halo":"auto","headTilt":0,"bodyLean":0,"haloLift":0,"haloRotation":0,"blush":-1,"sweat":-1,"tears":-1,"revision":0})
}
fn apply(previous:&Value,route:&str,body:&Option<Value>)->Result<Value,String>{
    let mut next=previous.clone();
    if route=="/api/control"{
        let patch=body.as_ref().and_then(Value::as_object).ok_or("角色状态无效")?;
        let catalog:Value=serde_json::from_str(include_str!("../../public/shared/catalog.json")).map_err(|_|"本地目录损坏")?;
        for (key,value) in patch{
            if key=="revision"||!initial().as_object().unwrap().contains_key(key){return Err("未知角色字段".into())}
            let valid=match key.as_str(){
                "mouth"|"intensity"=>value.as_f64().is_some_and(|v|(0.0..=1.0).contains(&v)),
                "gazeX"|"gazeY"|"x"|"y"=>value.as_f64().is_some_and(|v|(-1.0..=1.0).contains(&v)),
                "blush"|"sweat"|"tears"=>value.as_f64().is_some_and(|v|v==-1.||(0.0..=1.0).contains(&v)),
                "headTilt"=>value.as_f64().is_some_and(|v|(-15.0..=15.0).contains(&v)),
                "bodyLean"=>value.as_f64().is_some_and(|v|(-8.0..=8.0).contains(&v)),
                "haloLift"=>value.as_f64().is_some_and(|v|(-60.0..=60.0).contains(&v)),
                "haloRotation"=>value.as_f64().is_some_and(|v|(-30.0..=30.0).contains(&v)),
                "zoom"=>value.as_f64().is_some_and(|v|(0.5..=2.5).contains(&v)),
                "followMouse"|"flip"=>value.is_boolean(),
                "subtitle"=>value.as_str().is_some_and(|s|s.chars().count()<=2000),
                "character"=>value.as_str().is_some_and(|s|catalog.get(s).is_some()),
                "mouthMode"=>value.as_str().is_some_and(|s|matches!(s,"auto"|"manual"|"original")),
                "background"=>value.as_str().is_some_and(|s|matches!(s,"studio"|"green"|"transparent"|"dark")),
                "emotion"=>value.as_str().is_some_and(|s|s=="custom"||catalog["plana"]["emotions"].get(s).is_some()),
                "halo"=>value.as_str().is_some_and(|s|catalog["plana"]["halos"].get(s).is_some()),
                "expression"=>value.as_str().is_some_and(|s|catalog["plana"]["expressions"].as_array().is_some_and(|a|a.iter().any(|v|v==s))),
                "closedMouth"|"openMouth"=>value.as_str().is_some_and(|s|catalog["plana"]["mouths"].as_array().is_some_and(|a|a.iter().any(|v|v==s))),
                _=>false
            };
            if !valid{return Err(format!("角色字段无效：{key}"))}
        }
        for (key,value) in patch{next[key]=value.clone();}
    }else if route=="/api/action"{
        match body.as_ref().and_then(|v|v["action"].as_str()).ok_or("动作无效")?{
            "reset"=>next=initial(),"stop"=>{next["mouth"]=json!(0);next["subtitle"]=json!("");},"blink"|"pat"=>{},_=>return Err("动作无效".into())
        }
    }
    if route!="/api/state"{next["revision"]=json!(previous["revision"].as_u64().unwrap_or(0)+1);}
    Ok(next)
}
pub fn execute(app:&tauri::AppHandle,state:&Runtime,route:&str,body:&Option<Value>)->Result<Option<Value>,String>{
    if route=="/api/catalog"{return Ok(Some(serde_json::from_str(include_str!("../../public/shared/catalog.json")).map_err(|_|"本地模型目录损坏")?))}
    if !matches!(route,"/api/state"|"/api/control"|"/api/action"){return Ok(None)}
    let mut guard=state.local_state.lock().unwrap();let value=apply(&guard,route,body)?;*guard=value.clone();
    if route=="/api/action"{if let Some(action)=body.as_ref().and_then(|v|v["action"].as_str()).filter(|s|matches!(*s,"blink"|"pat")){let _=app.emit("character-action",json!({"action":action,"id":system::now()}));}}
    let _=app.emit("character-state",&value);Ok(Some(value))
}
#[cfg(test)]mod tests{
    use super::*;
    #[test]fn local_controls_work_without_any_server_or_session(){
        let state=apply(&initial(),"/api/control",&Some(json!({"expression":"15","halo":"happy","subtitle":"老师。"}))).unwrap();
        assert_eq!(state["revision"],1);assert_eq!(state["subtitle"],"老师。");
        let reset=apply(&state,"/api/action",&Some(json!({"action":"reset"}))).unwrap();assert_eq!(reset["revision"],2);assert_eq!(reset["subtitle"],"");
        for patch in [json!({"mouth":2}),json!({"revision":100}),json!({"expression":"missing"}),json!({"halo":"missing"}),json!({"subtitle":null})]{assert!(apply(&state,"/api/control",&Some(patch)).is_err());}
        assert_eq!(state["revision"],1);
    }
}
