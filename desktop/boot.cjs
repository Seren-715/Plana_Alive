const {app}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const baseRoot=__dirname;
const runtime=require('./patch-runtime.cjs').loadRuntime({baseRoot,directory:path.join(app.getPath('userData'),'patches'),
  log:message=>{try{fs.appendFileSync(path.join(app.getPath('userData'),'client.log'),new Date().toISOString()+' '+message+'\n');}catch{}}});
app.getVersion=()=>runtime.version;
global.planaPatchRuntime={baseRoot};
try{require(path.join(runtime.root,'main.cjs'));}
catch(error){
  // A synchronously broken patch must not prevent the embedded client from starting.
  if(runtime.root===baseRoot)throw error;
  fs.renameSync(path.join(app.getPath('userData'),'patches/active.json'),path.join(app.getPath('userData'),'patches/rejected.json'));
  app.relaunch();app.exit(0);
}
