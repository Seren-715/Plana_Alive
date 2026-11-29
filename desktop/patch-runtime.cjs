const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {verifyManifest,validatePatchMetadata,compareVersions,downloadUpdate}=require('./updater.cjs');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function validateBundle(bytes,patch){
  validatePatchMetadata(patch);
  if(bytes.length!==patch.size||hash(bytes)!==patch.sha256)throw Error('补丁完整性校验失败');
  const bundle=JSON.parse(bytes.toString('utf8'));
  if(bundle.schema!==1||bundle.baseVersion!==patch.baseVersion||bundle.version!==patch.version||!Array.isArray(bundle.files)||bundle.files.length<1||bundle.files.length>200)throw Error('补丁内容无效');
  const names=new Set();let total=0;
  for(const file of bundle.files){
    // Keep the bootstrap and verification code immutable until a full update.
    if(!file||typeof file.path!=='string'||! /^(?:(?:ui|display)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|css|html|json)|(?:main|settings|geometry|hardware|preload-panel|preload-display|preload-bubble)\.cjs)$/.test(file.path)||file.path.split('/').some(p=>p==='.'||p==='..')||names.has(file.path.toLowerCase()))throw Error('补丁路径无效');
    names.add(file.path.toLowerCase());
    if(file.path.split('/').some(p=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw Error('补丁路径无效');
    if(typeof file.data!=='string'||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(file.data))throw Error('补丁文件编码无效');
    const data=Buffer.from(file.data,'base64');total+=data.length;
    if(total>7000000||hash(data)!==file.sha256)throw Error('补丁文件校验失败');
  }
  return bundle;
}
function readTree(root,prefix='',entries=new Map()){
  for(const item of fs.readdirSync(path.join(root,prefix),{withFileTypes:true})){
    const name=prefix?prefix+'/'+item.name:item.name;
    if(item.isDirectory())readTree(root,name,entries);
    else if(item.isFile())entries.set(name,fs.readFileSync(path.join(root,name)));
    else throw Error('客户端文件结构无效');
  }
  return entries;
}
function treeHash(entries){return hash(Buffer.from([...entries].sort(([a],[b])=>a.localeCompare(b,'en')).map(([name,bytes])=>name+':'+hash(bytes)).join('\n')));}
function materialize({baseRoot,directory,bundle}){
  const entries=readTree(baseRoot);
  for(const file of bundle.files)entries.set(file.path,Buffer.from(file.data,'base64'));
  const digest=treeHash(entries),runtime=path.join(directory,'runtime-'+bundle.version+'-'+digest.slice(0,16));
  if(fs.existsSync(runtime)){
    try{if(treeHash(readTree(runtime))===digest)return runtime;}catch{}
    fs.rmSync(runtime,{recursive:true,force:true});
  }
  const staging=runtime+'.tmp';fs.rmSync(staging,{recursive:true,force:true});fs.mkdirSync(staging,{recursive:true});
  try{
    for(const [name,data] of entries){const target=path.join(staging,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,data);}
    fs.renameSync(staging,runtime);return runtime;
  }catch(error){fs.rmSync(staging,{recursive:true,force:true});throw error;}
}
function loadRuntime({baseRoot,directory,publicKey,log=()=>{}}){
  const pkg=JSON.parse(fs.readFileSync(path.join(baseRoot,'package.json'),'utf8'));
  const embedded=pkg.patchVersion||pkg.version;
  try{
    const envelope=JSON.parse(fs.readFileSync(path.join(directory,'active.json'),'utf8'));
    // Expiry protects network requests. Previously installed, signed patches remain usable offline.
    const {patch}=verifyManifest(envelope,publicKey,{allowExpired:true});
    if(!patch||patch.baseVersion!==pkg.version||compareVersions(patch.version,embedded)<=0)return {root:baseRoot,version:embedded};
    const bundle=validateBundle(fs.readFileSync(path.join(directory,patch.artifact)),patch);
    return {root:materialize({baseRoot,directory,bundle}),version:patch.version};
  }catch(error){if(error.code!=='ENOENT')log('patch rollback: '+error.message);return {root:baseRoot,version:embedded};}
}
async function stagePatch({envelope,baseRoot,directory,cloudSession,origin,publicKey,currentVersion,onProgress}){
  const {patch}=verifyManifest(envelope,publicKey);
  const pkg=JSON.parse(fs.readFileSync(path.join(baseRoot,'package.json'),'utf8'));
  if(!patch||patch.baseVersion!==pkg.version||compareVersions(patch.version,currentVersion)<=0)return null;
  const source=await downloadUpdate({manifest:patch,cloudSession,origin,directory,onProgress});
  const bundle=validateBundle(fs.readFileSync(source),patch);
  const root=materialize({baseRoot,directory,bundle});
  const active=path.join(directory,'active.json');
  fs.writeFileSync(active+'.tmp',JSON.stringify(envelope));fs.renameSync(active+'.tmp',active);
  return {root,version:patch.version};
}
module.exports={validateBundle,materialize,loadRuntime,stagePatch};
