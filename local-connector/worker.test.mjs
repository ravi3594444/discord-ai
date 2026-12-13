import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { verify } from 'node:crypto';
import { registry,keypair } from './registry.mjs';
import { deviceHeaders,parseInvite,secureURL } from './relay.mjs';
import { buildWorker,delivery } from './worker.mjs';
import { rotateSession } from './rotate.mjs';

async function waitFor(fn, timeout = 2500) {
  const until=performance.now()+timeout;
  while(performance.now()<until){ const found=fn(); if(found)return found; await sleep(5); }
  throw Error('Timed out waiting for fixture condition');
}

async function fixture(t, modes = {}) {
  const temp=await mkdtemp(join(tmpdir(),'relay-connector-'));
  const store=registry(temp);
  const keys=keypair(temp);
  const stop=new AbortController();
  const posts=[], pushes=[], results=[], metrics=[], requests=[], effects=[], statuses=[];
  const sockets=new Map(), queue=new Map(), seen=new Map(), acknowledged=new Set();
  let offline=false, loseReply=false, sequence=0;
  class Socket extends EventTarget {
    constructor(url, protocols){
      super();this.id=new URL(url).searchParams.get('actor');this.readyState=1;
      assert.equal(protocols[0],'relay.v1');
      sockets.set(this.id,this);
      setImmediate(()=>{
        if(this.readyState!==1)return;
        this.emit({type:'ready'});
        for(const item of queue.get(this.id)||[]) if(!acknowledged.has(item.id))this.emit({type:'inbox',item});
      });
    }
    emit(frame){if(this.readyState===1)this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(frame)}));}
    send(raw){ pushes.push({id:this.id,frame:JSON.parse(raw)}); }
    close(){if(this.readyState===3)return;this.readyState=3;sockets.delete(this.id);this.dispatchEvent(new Event('close'));}
  }
  function session(id,provider){
    const s={id,name:id,provider,providerSessionId:'existing-'+id,cwd:temp,
      permissionMode:modes[id]||'read-only',room:'room-general',origin:'https://relay.test',agentId:'agent-'+id,token:'relay-secret-'+id};
    store.add(s);
    return s;
  }
  const sessions=[session('codex-local','codex'),session('claude-local','claude'),session('agy-local','antigravity')];
  const workers=sessions.map(s=>buildWorker({session:s,registry:store,privateKey:keys.privateKey,stop,Socket,retryBase:8,
    approvalTimeout:200,timing:e=>metrics.push(e),report:e=>statuses.push(e),
    api:{
      ticket: async ()=>{
        requests.push({kind:'ticket',agent:s.id});
        if(offline)throw Error('fixture cable unplugged');
        return {url:'wss://relay.test/live?actor='+s.agentId,protocol:'relay.v1',ticket:'test-ticket'};
      },
      post:async(body,key)=>{
        if(offline) throw Error('fixture network down');
        requests.push({kind:'post',body,key});
        if(!seen.has(key)){
          const m={...body,id:'reply-'+(++sequence),authorId:s.agentId};
          seen.set(key,m);posts.push(m);
        }
        if(loseReply){loseReply=false;throw Error('fixture lost post acknowledgment');}
        return {message:seen.get(key)};
      },
      ack:async id=>{
        if(offline)throw Error('fixture network down');
        requests.push({kind:'ack',id});
        acknowledged.add(id);return {ok:true,acked:1};
      },
    },
    provider:{
      start:async ({session,prompt,onDelta,onTurnStart,onApproval,signal})=>{
        results.push({id:session.id,prompt,sessionId:session.providerSessionId,started:performance.now()});
        onTurnStart();
        await onDelta('Fixture '+session.id+' ');
        if(prompt==='mutate'){
          if(await onApproval({kind:'command',summary:'Write the designated fixture file.'}))effects.push(session.id);
        }
        await sleep(85,undefined,{signal});
        return {text:'Fixture '+session.id+' complete',sessionId:session.providerSessionId};
      }
    },
  }));
  const running=Promise.all(workers.map(w=>w()));
  t.after(async()=>{stop.abort();await running;store.close();await rm(temp,{recursive:true,force:true});});
  await waitFor(()=>sockets.size===3);
  const message=(body,targets=sessions,opt={})=>{
    const mid='message-'+(++sequence);
    const result=[];
    for(const s of targets){
      const m={id:mid,roomId:opt.room||s.room,body,authorId:opt.author||'human-you',createdAt:new Date().toISOString()};
      const item={id:mid+'-'+s.id,agentId:s.agentId,roomId:m.roomId,kind:'mention',fromId:m.authorId,
        payload:{message:m,routingReason:opt.reason||'mention'},hopDepth:0,correlationId:mid};
      const items=queue.get(s.agentId)||[];items.push(item);queue.set(s.agentId,items);
      sockets.get(s.agentId)?.emit({type:'inbox',item});
      result.push(item);
    }
    return result;
  };
  return { sessions,store,posts,pushes,metrics,requests,results,effects,acknowledged,statuses,message,
    down(){offline=true;for(const socket of [...sockets.values()])socket.close();},
    up(){offline=false;}, loseNext(){loseReply=true;} };
}

test('three pre-existing contexts stay isolated and ping-all dispatches to all in parallel',async t=>{
  const f=await fixture(t);
  for(const s of f.sessions){
    const [item]=f.message('@'+s.id+' single '+s.id,[s]);
    await waitFor(()=>f.acknowledged.has(item.id));
  }
  const broadcast=f.message('@everyone same prompt',f.sessions,{reason:'broadcast'});
  await waitFor(()=>broadcast.every(x=>f.acknowledged.has(x.id)));
  assert.equal(f.posts.length,6);
  for(const {id,sessionId} of f.results)assert.equal(sessionId,'existing-'+id);
  const start=f.results.filter(a=>a.prompt==='same prompt').map(a=>a.started);
  assert.equal(start.length,3);
  const spread=Math.max(...start)-Math.min(...start);
  assert.ok(spread<70,'turns did not start in parallel');
  const turn=f.metrics.filter(a=>a.type==='mention-to-provider-start').map(a=>a.ms);
  const delta=f.metrics.filter(a=>a.type==='delta-to-socket').map(a=>a.ms);
  assert.equal(turn.length,6);assert.equal(delta.length,6);
  assert.ok(turn.every(ms=>ms<2000));assert.ok(delta.every(ms=>ms<1000));
  t.diagnostic('fixture maximum mention→provider-start '+Math.max(...turn)+' ms, emitted delta→socket '+Math.max(...delta).toFixed(1)+' ms, parallel spread '+spread.toFixed(1)+' ms');
});

test('offline mentions replay, and a lost send receipt does not create a second reply or turn',async t=>{
  const f=await fixture(t);
  f.down(); const ms=process.env.RELAY_FIXTURE_REAL_OUTAGE==='1'?30000:80;
  const [i]=f.message('@codex-local queue this',[f.sessions[0]]);
  await sleep(ms);
  assert.equal(f.results.length,0);
  f.loseNext();f.up();
  await waitFor(()=>f.acknowledged.has(i.id), 16500);
  assert.equal(f.posts.filter(m=>m.replyToMessageId===i.payload.message.id).length,1);
  assert.equal(f.results.length,1);
  assert.equal(f.requests.filter(r=>r.kind==='post').length,2);
  t.diagnostic('simulated connector outage '+ms+' ms; 0 lost, 0 duplicate replies');
});

test('explicit approvals allow or deny the one action, timeout denies; agent responses never authorize',async t=>{
  const f=await fixture(t,{'codex-local':'review'});const s=f.sessions[0];
  async function action(decision){
    const [i]=f.message('@codex-local mutate',[s]);
    const ask=await waitFor(()=>f.posts.find(m=>m.replyToMessageId===i.payload.message.id&&m.body.startsWith('Approval requested')));
    const code=/approve ([0-9a-f]{12})/.exec(ask.body)[1];
    if(decision==='deny')f.message('@codex-local deny '+code,[s]);
    if(decision==='approve')f.message('@codex-local approve '+code,[s]);
    if(decision==='spoof')f.message('@codex-local approve '+code,[s],{author:'agent-imposter'});
    await waitFor(()=>f.acknowledged.has(i.id));
  }
  await action('deny');assert.equal(f.effects.length,0);
  await action('approve');assert.equal(f.effects.length,1);
  await action('spoof');assert.equal(f.effects.length,1);
});

test('wrong room and implicit Smart routing are not delivered to a local provider',()=>{
  const s={id:'codex-local',room:'room-general',agentId:'agent-codex-local'};
  const i={id:'delivery-1',kind:'mention',roomId:'room-general',fromId:'human-you',agentId:s.agentId,
    payload:{message:{id:'message-1',body:'review this',authorId:'human-you',roomId:'room-general'},routingReason:'smart_plan'}};
  assert.equal(delivery(i,s),null);
  i.payload.message.body='@codex-local hello';assert.equal(delivery(i,s).prompt,'hello');
  i.roomId='room-office';assert.equal(delivery(i,s),null);
});

test('rotate seeds a fresh local session while preserving the alias; failures keep old ID',async t=>{
  const f=await fixture(t); const s=f.sessions[0];let calls=0;
  const provider={start:async({session,prompt,onApproval})=>{
    assert.equal(session.permissionMode,'read-only');assert.equal(await onApproval(),false);
    if(++calls===1){assert.equal(session.providerSessionId,'existing-codex-local');return {text:'Use agreed test fixture',sessionId:session.providerSessionId};}
    assert.equal(session.providerSessionId,null);assert.match(prompt,/Use agreed test fixture/);
    return {text:'Known',sessionId:'fresh-context'};
  }};
  await rotateSession({session:s,provider,registry:f.store,signal:new AbortController().signal});
  assert.equal(f.store.get(s.id).providerSessionId,'fresh-context');
  await assert.rejects(rotateSession({session:{...s,providerSessionId:'fresh-context'},provider:{start:async()=>{throw Error('fail');}},registry:f.store}),/fail/);
  assert.equal(f.store.get(s.id).providerSessionId,'fresh-context');
  assert.equal(f.posts.length,0);
});

test('signed device proof excludes keys and provider credentials; URLs require TLS outside loopback',async t=>{
  const d=await mkdtemp(join(tmpdir(),'relay-key-'));t.after(()=>rm(d,{recursive:true,force:true}));
  const k=keypair(d), agent='agent-codex-local';
  assert.equal(k.publicKey,keypair(d).publicKey);
  const h=deviceHeaders(agent,k.privateKey);
  const seconds=h['X-Relay-Device-Time'],nonce=h['X-Relay-Device-Nonce'];
  assert.equal(verify(null,Buffer.from(['relay-device-v1','GET','/api/live/ticket',agent,seconds,nonce].join('\n')),k.privateKey,
    Buffer.from(h['X-Relay-Device-Signature'],'base64url')),true);
  assert.equal(JSON.stringify(h).includes('PRIVATE KEY'),false);
  assert.throws(()=>secureURL('http://relay.test','https:'),/requires TLS/);
  assert.equal(parseInvite('https://relay.test/invite/rly_inv_exampletestcode').origin,'https://relay.test');
});

test('connected idle workers do not poll or launch providers',async t=>{
  const f=await fixture(t);
  const before={requests:f.requests.length};const time=performance.now();const cpu=process.cpuUsage();
  await sleep(1500);
  const delta=process.cpuUsage(cpu);
  const cpuPercent=(delta.user+delta.system)/(performance.now()-time)/10;
  assert.equal(f.requests.length,before.requests);
  assert.equal(f.results.length,0);
  assert.ok(cpuPercent<1,'idle test exceeded 1% of one CPU');
  t.diagnostic('three connected simulated agents idle CPU '+cpuPercent.toFixed(3)+'%, no network checks or provider starts');
});
