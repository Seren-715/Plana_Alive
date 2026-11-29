// A small non-activating fixture; never interacts with the user's active app.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { readWindowText } = require('../ui/window-text.js');
const source = String.raw`Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System;using System.Windows.Forms;using System.Drawing;
public class PlanaTextFixture:Form{
 protected override bool ShowWithoutActivation {get{return true;}}
 public PlanaTextFixture(){Text="Plana accessibility test";Size=new Size(320,160);StartPosition=FormStartPosition.Manual;Location=new Point(40,40);
 var label=new Label(){Text="PLANA_VISIBLE_TEXT_008",AutoSize=true,Location=new Point(10,10)};Controls.Add(label);
 var secret=new TextBox(){Text="PLANA_SECRET_008",UseSystemPasswordChar=true,Location=new Point(10,40)};Controls.Add(secret);
 var hidden=new Label(){Text="PLANA_HIDDEN_008",Visible=false,Location=new Point(10,70)};Controls.Add(hidden);
 var timer=new Timer(){Interval=10000};timer.Tick+=(s,e)=>Close();timer.Start();
 Shown+=(s,e)=>Console.WriteLine("{\"handle\":\""+Handle.ToInt64()+"\",\"processId\":"+System.Diagnostics.Process.GetCurrentProcess().Id+"}");}
}
'@
[Windows.Forms.Application]::Run((New-Object PlanaTextFixture))`;
const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let buffer = '', passed = false;
child.stderr.on('data', () => {});
child.stdout.on('data', async data => {
  buffer += data.toString('utf8'); if (!buffer.includes('\n')) return;
  child.stdout.removeAllListeners('data');
  try {
    const observation = {};
    Object.defineProperty(observation, 'windowTarget', { value: JSON.parse(buffer.trim()) });
    const result = await readWindowText(observation, new AbortController().signal);
    assert.equal(result.status, 'readable');
    assert.match(result.text, /PLANA_VISIBLE_TEXT_008/);
    assert.doesNotMatch(result.text, /PLANA_SECRET_008|PLANA_HIDDEN_008/);
    passed = true; console.log('PASS: real Windows accessibility reads visible text and excludes password and hidden controls');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { child.kill(); }
});
child.on('exit', () => { if (!passed) { console.error('Accessibility fixture did not pass'); process.exitCode = 1; } });
