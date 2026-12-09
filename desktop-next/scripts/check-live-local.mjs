// Manual diagnostic: reads only the local standalone Livehime chat window.
// Builds the real text-model prompt locally; never calls a provider or uploads pixels.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {buildChatContext,chatParameters} from '../../public/chat-request.js';
import {createLiveController} from '../../desktop/ui/live-controller.js';
const root=path.resolve(import.meta.dirname,'../..');
const script="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+
 ['live-ocr-parser.ps1','live-reader.ps1'].map(name=>fs.readFileSync(path.join(root,'desktop-next/src-tauri/src',name),'utf8')).join('\n');
const encoded=Buffer.from(script,'utf16le').toString('base64');
assert.ok(encoded.length<31000,'Windows command line must remain bounded');
const start=performance.now();
const data=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',encoded],{encoding:'utf8',windowsHide:true,timeout:7000,stdio:['ignore','pipe','pipe']}));
const report={checkedAt:new Date().toISOString(),source:data.source,chatFound:data.chatFound,rows:data.rows.length,readMs:Math.round(performance.now()-start),networkUsed:false,screenshotUploaded:false};
assert.equal(data.chatFound,true,data.error);
assert.ok(data.rows.length,'No ordinary message is currently visible');
let clock=Date.now(),replied=false;
const text=data.rows[0].text.slice(0,240);
const live=createLiveController({now:()=>clock,random:()=>0,blocked:()=>false,
 poll:async()=>({running:true,room:'1',title:data.title,source:data.source,chatFound:true,messages:[{text,at:clock}]}),
 reply:async context=>{
  assert.equal(context.message,text);
  const prompt=fs.readFileSync(path.join(root,'prompts/plana.system.md'),'utf8');
  const built=buildChatContext({character:'plana',text:'回应直播观众',history:[],liveContext:context},prompt);
  const {parameters}=chatParameters(built,{model:'local-verification',promptMode:'system'});
  assert.ok(parameters.messages[0].content.includes(JSON.stringify({room:'1',message:text,title:data.title})));
  assert.ok(!JSON.stringify(parameters).includes('data:image'));
  replied=true;report.promptContainsMessage=true;report.textChars=text.length;
 }});
live.start({probability:1,interval:15});clock+=6000;await live.tick();live.stop();
assert.ok(replied);report.controllerPassed=true;
fs.writeFileSync(path.join(root,'output/live-repair-20261206/local-pipeline.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
