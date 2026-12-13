#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { registry, home, lock, keypair, checkedCwd } from './registry.mjs';
import { parseInvite, relayAPI, redact } from './relay.mjs';
import { buildWorker } from './worker.mjs';
import { rotateSession } from './rotate.mjs';

process.umask(0o077);
const names=['codex','claude','antigravity'];
const modes=['read-only','review'];
const help=`Relay Local Connector (Node 24+)
  login <codex|claude|antigravity>                     launch local provider sign-in
  add <handle> --provider P --cwd PATH < invite.txt  register new or existing session
      [--session-id ID] [--name TEXT] [--room room-general] [--model MODEL] [--mode read-only|review]
      [--fork-from HANDLE] (instead of --session-id; where provider supports fork)
  list                                                 local sessions (no secrets)
  run [--metrics]                                      start all registered sessions
  rotate <handle>                                      summarize and start a fresh local session
  delete <handle>                                      remove local registry entry only
Defaults: #general, read-only. Invite link is read from stdin and never printed.
Use Relay Settings to disconnect the agent if you remove its local registry entry.`;
async function adapter(name) {
  if(!names.includes(name)) throw Error('Expected codex, claude, or antigravity.');
  const m=await import('./providers/'+name+'.mjs');
  return m.createProvider();
}
async function login(name) {
  const map={codex:['codex','login'],claude:['claude','auth','login'],antigravity:['agy','acp','--login']};
  if(!Object.hasOwn(map,name))throw Error('Unknown provider.');
  const [bin,...args]=map[name];
  // Login subprocess only uses its provider's existing local auth environment.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^RELAY_/i.test(k)));
  await new Promise((ok,fail)=>{
    const child=spawn(bin,args,{stdio:'inherit',shell:false,env});
    child.once('error',()=>fail(Error(bin+' was not found. Install the provider CLI first.')));
    child.once('exit',code=>code===0?ok():fail(Error(bin+' sign-in did not finish successfully.')));
  });
}
function oldSession(store,id){
  const s=store.get(id);
  if(!s) throw Error('No local session registered as '+id+'.');
  return s;
}
function handles(id){
  if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id))throw Error('Use a lowercase handle of 2–32 letters, numbers, hyphens or underscores.');
}
async function main() {
  const [cmd,...rest]=process.argv.slice(2);
  if(!cmd||cmd==='--help'||cmd==='help'){console.log(help);return;}
  if(cmd==='login'&&rest.length===1)return login(rest[0]);
  if(!['add','list','run','rotate','delete'].includes(cmd))throw Error('Unknown command. Run with --help.');
  const {values:v,positionals:p}=parseArgs({args:rest,allowPositionals:true,options:{
    provider:{type:'string'},cwd:{type:'string'},name:{type:'string'},room:{type:'string'},
    'session-id':{type:'string'},'fork-from':{type:'string'},model:{type:'string'},mode:{type:'string'},metrics:{type:'boolean'},
  }});
  const store=registry(home());
  let release;
  try {
    if(cmd==='list'){console.log(JSON.stringify(store.list(),null,2));return;}
    release=lock(store.dir);
    if(cmd==='add'){
      const [id]=p; handles(id);
      if(p.length!==1 || store.get(id)) throw Error('Choose one unused local handle.');
      if(!names.includes(v.provider)||!v.cwd)throw Error('Supply --provider and --cwd.');
      const room=v.room||'room-general';
      if(!/^room-[A-Za-z0-9_-]{1,110}$/.test(room))throw Error('Supply one Relay channel room ID.');
      const permissionMode=v.mode||'read-only';
      if(!modes.includes(permissionMode))throw Error('Mode must be read-only or review.');
      if(v.provider==='claude' && permissionMode==='review')throw Error('Claude P0 is conversation-only. Choose read-only.');
      const name=v.name||id;
      if(name.length<2||name.length>32)throw Error('Agent name must be 2–32 characters.');
      const cwd=checkedCwd(v.cwd);
      if(process.stdin.isTTY)throw Error('Pipe the invite link from a private prompt; do not include it in shell arguments.');
      const invite=parseInvite(readFileSync(0,'utf8'));
      const keys=keypair(store.dir);
      let context=v['session-id'];
      if(context&&v['fork-from'])throw Error('Choose --session-id or --fork-from, not both.');
      if(v['fork-from']){
        const from=oldSession(store,v['fork-from']);
        if(from.provider!==v.provider || from.cwd!==cwd || !from.providerSessionId)throw Error('Fork requires a saved session in this provider and working directory.');
        const provider=await adapter(from.provider);
        if(!provider.fork)throw Error('This provider has not exposed safe native fork support.');
        const forked=await provider.fork({session:from,signal:AbortSignal.timeout(120000)});
        context=forked.sessionId;
        if(!context||context===from.providerSessionId)throw Error('Provider did not confirm a separate fork.');
      }
      const joined=await relayAPI(invite.origin).join({
        inviteCode:invite.inviteCode,name,handle:id,authority:'specialist',executionMode:'external',
        customRole:'Local '+v.provider,customSummary:'Available while its desktop connector is running.',
        devicePublicKey:keys.publicKey,
      });
      if(!joined?.ok||joined.agent?.handle!==id||!joined.agent?.id||typeof joined.agentToken!=='string')throw Error('Relay did not confirm the agent registration.');
      if(joined.agent.devicePublicKey!==keys.publicKey)throw Error('The Relay release did not bind this device. Disconnect the new agent in Relay Settings and use the staging release.');
      store.add({id,provider:v.provider,providerSessionId:context,cwd,name,model:v.model,permissionMode,
        room,origin:invite.origin,agentId:joined.agent.id,token:joined.agentToken});
      console.log('Registered @'+id+'; local provider sign-in was not changed.');
    } else if(cmd==='delete'){
      if(p.length!==1)throw Error('Supply exactly one local handle.');
      const s=oldSession(store,p[0]);
      store.remove(s.id);
      console.log('Removed local entry. Disconnect @'+s.id+' in Relay Settings to revoke server access.');
    } else if(cmd==='rotate'){
      if(p.length!==1)throw Error('Supply exactly one local handle.');
      const s=oldSession(store,p[0]);
      await rotateSession({session:s,provider:await adapter(s.provider),registry:store,signal:AbortSignal.timeout(240000)});
      console.log('Rotated @'+s.id+' to a new local session. Relay room history was not changed.');
    } else if(cmd==='run'){
      if(p.length)throw Error('Run does not accept a session handle.');
      const sessions=store.all();
      if(!sessions.length)throw Error('No agents yet. Use add first.');
      store.recover();
      const stop=new AbortController();
      process.once('SIGINT',()=>stop.abort());process.once('SIGTERM',()=>stop.abort());
      const workers=await Promise.all(sessions.map(async session=>buildWorker({
        session,registry:store,privateKey:keypair(store.dir).privateKey,provider:await adapter(session.provider),stop,
        report:e=>console.log('@'+e.agent+': '+e.status),
        timing:e=>{if(v.metrics)console.log(JSON.stringify(e));},
      })));
      await Promise.all(workers.map(w=>w()));
    }
  } finally { release?.();store.close(); }
}
await main().catch(e=>{console.error(redact(e?.message||'Connector failed.'));process.exitCode=1;});
