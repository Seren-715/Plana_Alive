const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {stagePatch}=require('../patch-runtime.cjs');
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'plana-patch-smoke-')),baseRoot=path.join(dir,'source'),directory=path.join(dir,'userdata/patches');
  try{
    fs.mkdirSync(baseRoot,{recursive:true});
    const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
    for(const name of ['boot.cjs','patch-runtime.cjs','updater.cjs'])fs.copyFileSync(path.resolve(__dirname,'..',name),path.join(baseRoot,name));
    fs.writeFileSync(path.join(baseRoot,'update-public-key.json'),JSON.stringify({publicKey:publicKey.export({type:'spki',format:'pem'})}));
    const boot=fs.readFileSync(path.join(baseRoot,'boot.cjs'),'utf8').replace('const baseRoot=__dirname;',`app.setPath('userData',${JSON.stringify(path.dirname(directory))});const baseRoot=__dirname;`);
    fs.writeFileSync(path.join(baseRoot,'boot.cjs'),boot);
    fs.writeFileSync(path.join(baseRoot,'package.json'),JSON.stringify({name:'patch-smoke',version:'0.3.8',patchVersion:'0.3.8.001',main:'boot.cjs'}));
    fs.writeFileSync(path.join(baseRoot,'main.cjs'),"require('electron').app.whenReady().then(()=>{console.log('EMBEDDED');require('electron').app.exit(0);});");
    const data=Buffer.from("const {app}=require('electron');app.whenReady().then(()=>{console.log('PATCHED:'+app.getVersion());app.exit(0);});");
    const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
    const bytes=Buffer.from(JSON.stringify({schema:1,baseVersion:'0.3.8',version:'0.3.8.002',files:[{path:'main.cjs',data:data.toString('base64'),sha256:hash(data)}]}));
    const patch={baseVersion:'0.3.8',version:'0.3.8.002',artifact:'PlanaAlive-0.3.8.002-Patch.json',size:bytes.length,sha256:hash(bytes),downloadPath:'/api/releases/download/PlanaAlive-0.3.8.002-Patch.json'};
    const payload=Buffer.from(JSON.stringify({schema:1,channel:'Pre-Release',checkedAt:new Date().toISOString(),patch})).toString('base64');
    const envelope={payload,signature:crypto.sign(null,Buffer.from(payload),privateKey).toString('base64')};
    await stagePatch({baseRoot,directory,envelope,publicKey,currentVersion:'0.3.8.001',origin:'https://fixture.invalid',cloudSession:{fetch:async()=>new Response(bytes)}});
    const {createPackage}=await import('@electron/asar');
    const asar=path.join(dir,'app.asar');await createPackage(baseRoot,asar);
    const run=()=>spawnSync(path.resolve(__dirname,'../node_modules/electron/dist/electron.exe'),[asar],{windowsHide:true,encoding:'utf8',timeout:20000});
    const patched=run();assert.equal(patched.status,0,patched.stderr);assert.match(patched.stdout,/PATCHED:0.3.8.002/);
    fs.writeFileSync(path.join(directory,patch.artifact),'corrupted');
    const fallback=run();assert.equal(fallback.status,0,fallback.stderr);assert.match(fallback.stdout,/EMBEDDED/);
    console.log('PASS: packaged bootstrap loads signed patch from ASAR and rolls back damaged patch without showing windows');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
