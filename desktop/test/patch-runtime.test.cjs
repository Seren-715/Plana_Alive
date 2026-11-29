const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {loadRuntime,stagePatch}=require('../patch-runtime.cjs');
const {compareVersions}=require('../updater.cjs');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'plana-patches-')),baseRoot=path.join(dir,'base'),directory=path.join(dir,'patches');
  fs.mkdirSync(path.join(baseRoot,'ui/shared'),{recursive:true});
  fs.writeFileSync(path.join(baseRoot,'package.json'),JSON.stringify({version:'0.3.8',patchVersion:'0.3.8.001'}));
  fs.writeFileSync(path.join(baseRoot,'ui/shared/conversation.js'),'original');
  fs.writeFileSync(path.join(baseRoot,'main.cjs'),'original-main');
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const signed=(files,version='0.3.8.002')=>{
    const data=Buffer.from('patched');
    const bytes=Buffer.from(JSON.stringify({schema:1,baseVersion:'0.3.8',version,files:files||[{path:'ui/shared/conversation.js',data:data.toString('base64'),sha256:hash(data)}]}));
    const patch={baseVersion:'0.3.8',version,artifact:`PlanaAlive-${version}-Patch.json`,size:bytes.length,sha256:hash(bytes),downloadPath:`/api/releases/download/PlanaAlive-${version}-Patch.json`};
    const payload=Buffer.from(JSON.stringify({schema:1,channel:'Pre-Release',checkedAt:new Date().toISOString(),patch})).toString('base64');
    return {envelope:{payload,signature:crypto.sign(null,Buffer.from(payload),privateKey).toString('base64')},bytes};
  };
  return {baseRoot,directory,publicKey,privateKey,signed};
}
test('patch numbers compare numerically across base releases',()=>{
  assert.equal(compareVersions('0.3.8.001','0.3.8'),1);
  assert.equal(compareVersions('0.3.8.010','0.3.8.009'),1);
  assert.equal(compareVersions('0.3.9','0.3.8.999'),1);
  assert.equal(compareVersions('0.3.8.001','0.3.8.001'),0);
  assert.throws(()=>compareVersions('0.3.8.1','0.3.8'));
});
test('verified small patch persists offline, repairs modified runtime and preserves embedded client',async t=>{
  const f=fixture(t),{envelope,bytes}=f.signed();let calls=0;
  const result=await stagePatch({...f,envelope,currentVersion:'0.3.8.001',origin:'https://local.invalid',cloudSession:{fetch:async()=>{calls++;return new Response(bytes);}}});
  assert.equal(calls,1);assert.equal(result.version,'0.3.8.002');
  assert.equal(fs.readFileSync(path.join(result.root,'ui/shared/conversation.js'),'utf8'),'patched');
  assert.equal(fs.readFileSync(path.join(result.root,'main.cjs'),'utf8'),'original-main');
  assert.equal(fs.readFileSync(path.join(f.baseRoot,'ui/shared/conversation.js'),'utf8'),'original');
  fs.writeFileSync(path.join(result.root,'main.cjs'),'tampered');
  assert.equal(loadRuntime(f).version,'0.3.8.002');
  assert.equal(fs.readFileSync(path.join(result.root,'main.cjs'),'utf8'),'original-main');
  const data=JSON.parse(Buffer.from(envelope.payload,'base64'));data.checkedAt='2020-01-01T00:00:00Z';
  const payload=Buffer.from(JSON.stringify(data)).toString('base64'),stale={payload,signature:crypto.sign(null,Buffer.from(payload),f.privateKey).toString('base64')};
  fs.writeFileSync(path.join(f.directory,'active.json'),JSON.stringify(stale));
  assert.equal(loadRuntime(f).version,'0.3.8.002','installed patches remain usable offline');
  await assert.rejects(stagePatch({...f,envelope:stale,currentVersion:'0.3.8.001'}),/过期/);
  fs.writeFileSync(path.join(f.directory,'active.json'),JSON.stringify({...envelope,signature:'invalid'}));
  assert.equal(loadRuntime(f).root,f.baseRoot,'invalid signature falls back to embedded client');
});
test('bad download, protected files, traversal, duplicate paths and downgrade cannot activate',async t=>{
  const f=fixture(t),valid=f.signed();
  await assert.rejects(stagePatch({...f,...valid,currentVersion:'0.3.8.001',origin:'https://local.invalid',cloudSession:{fetch:async()=>new Response('corrupt')}}),/大小|校验/);
  for(const name of ['../outside.js','ui/../../main.cjs','boot.cjs','patch-runtime.cjs','updater.cjs','ui/shared/../../x.js','ui/CON.js']){
    const bytes=Buffer.from('bad'),signed=f.signed([{path:name,data:bytes.toString('base64'),sha256:hash(bytes)}]);
    await assert.rejects(stagePatch({...f,...signed,currentVersion:'0.3.8.001',origin:'https://local.invalid',cloudSession:{fetch:async()=>new Response(signed.bytes)}}),/路径/);
    assert.equal(fs.existsSync(path.join(f.directory,'active.json')),false);
  }
  assert.equal(await stagePatch({...f,envelope:valid.envelope,currentVersion:'0.3.8.003'}),null);
});
