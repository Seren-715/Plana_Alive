import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.resolve(root,'../public'),dest=path.join(root,'public');
fs.mkdirSync(path.join(dest,'shared'),{recursive:true});
for(const file of fs.readdirSync(source))if(file.endsWith('.js'))fs.copyFileSync(path.join(source,file),path.join(dest,'shared',file));
for(const folder of ['assets','vendor']){
  if(!fs.existsSync(path.join(source,folder)))throw Error(`Missing renderer resources: ${folder}`);
  fs.cpSync(path.join(source,folder),path.join(dest,folder),{recursive:true});
}

for(const file of ['live-controller.js','proactive-controller.js'])fs.copyFileSync(path.join(root,'../desktop/ui',file),path.join(dest,'shared',file));
fs.writeFileSync(path.join(dest,'shared/plana-prompt.json'),JSON.stringify({systemPrompt:fs.readFileSync(path.join(root,'../prompts/plana.system.md'),'utf8').trim()}));
fs.cpSync(path.join(root,'../desktop/ui/voices'),path.join(dest,'voices'),{recursive:true});

fs.appendFileSync(path.join(dest,'shared/proactive-controller.js'),'\nexport {createProactiveController};\n');
