const fs=require('node:fs'),path=require('node:path');
const source=path.resolve(__dirname,'..'),root=path.resolve(source,'..');
const target=path.join(root,'test-output/packaged-0.3.8.001');
if(!fs.existsSync(target))fs.cpSync(path.join(root,'test-output/packaged-0.3.8'),target,{recursive:true});
for(const name of ['package.json','boot.cjs','patch-runtime.cjs','main.cjs','updater.cjs','update-public-key.json','geometry.cjs','hardware.cjs','settings.cjs','preload-panel.cjs','preload-display.cjs','preload-bubble.cjs'])fs.copyFileSync(path.join(source,name),path.join(target,name));
for(const name of ['ui','display'])fs.cpSync(path.join(source,name),path.join(target,name),{recursive:true});
console.log(target);
