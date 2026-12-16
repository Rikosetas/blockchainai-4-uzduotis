import {spawn} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {root} from './compile.mjs';
import {deploy} from './deploy.mjs';
import {startWeb} from './web.mjs';
process.chdir(root);
async function free(port){await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',()=>reject(Error('Port '+port+' is occupied. Stop the previous local project first.')));s.listen(port,'127.0.0.1',()=>s.close(resolve));});}
await free(8545);await free(5173);
const child=spawn(process.execPath,[path.join(root,'node_modules/hardhat/dist/src/cli.js'),'node','--hostname','127.0.0.1','--port','8545'],{cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true});
child.stdout.on('data',b=>{const s=b.toString();if(s.includes('Started HTTP'))console.log('Local JSON-RPC: http://127.0.0.1:8545 (chain 31337)');});
child.stderr.on('data',b=>process.stderr.write(b));
let web,stopping=false;
async function stop(){if(stopping)return;stopping=true;web?.close();child.kill();}
process.once('SIGINT',()=>{stop().then(()=>process.exit(0));});process.once('SIGTERM',()=>{stop().then(()=>process.exit(0));});
child.once('exit',code=>{if(!stopping){console.error('Local node stopped: '+code);web?.close();process.exitCode=1;}});
try{
 let ready=false;
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw Error('Hardhat could not start');
  try{const r=await fetch('http://127.0.0.1:8545',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_chainId',params:[]})});const j=await r.json();if(j.result==='0x7a69'){ready=true;break;}}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 if(!ready)throw Error('Local node did not become ready');
 await deploy();web=startWeb();
 console.log('Keep this terminal open. Ctrl+C stops both services.');
}catch(e){await stop();console.error(e.message);process.exitCode=1;}
