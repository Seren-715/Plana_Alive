// Patch packages are cumulative relative to a trusted base source snapshot.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validateBundle}=require('../patch-runtime.cjs');
const [baseArg,targetArg,version,outputArg]=process.argv.slice(2);
if(!baseArg||!targetArg||!version||!outputArg)throw Error('Usage: build-patch.cjs BASE_SOURCE TARGET_SOURCE 0.3.8.001 OUTPUT');
const base=path.resolve(baseArg),target=path.resolve(targetArg),output=path.resolve(outputArg);
const baseVersion=JSON.parse(fs.readFileSync(path.join(target,'package.json'),'utf8')).version;
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const files=[];
function visit(prefix=''){
  for(const item of fs.readdirSync(path.join(target,prefix),{withFileTypes:true})){
    const name=prefix?prefix+'/'+item.name:item.name;
    if(item.isDirectory())visit(name);
    else if(item.isFile()){
      const data=fs.readFileSync(path.join(target,name)),old=path.join(base,name);
      if(fs.existsSync(old)&&fs.readFileSync(old).equals(data))continue;
      // Bootstrap/updater changes require distributing a new full bootstrap EXE.
      if(! /^(?:(?:ui|display)\/.*\.(?:js|css|html|json)|(?:main|settings|geometry|hardware|preload-panel|preload-display|preload-bubble)\.cjs)$/.test(name))continue;
      files.push({path:name,data:data.toString('base64'),sha256:hash(data)});
    }
  }
}
visit();
const artifact=`PlanaAlive-${version}-Patch.json`,bytes=Buffer.from(JSON.stringify({schema:1,baseVersion,version,files}));
validateBundle(bytes,{baseVersion,version,artifact,size:bytes.length,sha256:hash(bytes),downloadPath:'/api/releases/download/'+artifact});
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,bytes);
console.log(JSON.stringify({version,files:files.map(f=>f.path),bytes:bytes.length,sha256:hash(bytes)}));
