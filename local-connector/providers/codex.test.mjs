import assert from 'node:assert/strict';
import test from 'node:test';
import { createProvider, codexEnvironment } from './codex.mjs';

const FIXTURE=String.raw`
const rl=require('node:readline').createInterface({input:process.stdin});
const mode=process.argv[1];
let thread='new-thread', intercepted=false, approved=false, initialized=false, steered=false;
function send(x){ process.stdout.write(JSON.stringify(x)+'\n'); }
function reply(x,result){send({id:x.id,result});}
function note(method,params){send({method,params});}
function done(status='completed'){
 note('turn/completed',{threadId:thread,turn:{id:'turn-life',status}});
}
function deltas(){
 note('item/agentMessage/delta',{threadId:'other-thread',turnId:'turn-life',itemId:'other',delta:'ignored'});
 note('item/agentMessage/delta',{threadId:thread,turnId:'turn-life',itemId:'m1',delta:'Hello'});
 note('item/agentMessage/delta',{threadId:thread,turnId:'turn-life',itemId:'m1',delta:' world'});
 note('item/completed',{threadId:thread,turnId:'turn-life',item:{id:'m1',type:'agentMessage',text:'Hello world!'}});
 done();
}
function fail(x){send({id:x.id,error:{code:-32602,message:'fixture assertion'}});}
rl.on('line',s=>{
 const x=JSON.parse(s), p=x.params??{};
 if(x.method==='initialize'){
   if(['RELAY_AGENT_TOKEN','OPENAI_API_KEY','AZURE_API_KEY','GITHUB_TOKEN'].some(k=>process.env[k])) return fail(x);
   if(p.clientInfo?.name!=='relay_local_connector') return fail(x);
   return reply(x,{});
 }
 if(x.method==='initialized'){initialized=true;return;}
 if(x.method==='thread/start'){
   if(!initialized || p.cwd!==process.cwd() || !['read-only','workspace-write'].includes(p.sandbox)) return fail(x);
   return reply(x,{thread:{id:thread}});
 }
 if(x.method==='thread/resume'){
   if(!initialized || !p.excludeTurns || p.threadId!=='saved-thread') return fail(x);
   thread=p.threadId;
   return reply(x,{thread:{id:thread}});
 }
 if(x.method==='thread/fork'){
   if(!initialized || !p.excludeTurns || p.threadId!=='saved-thread') return fail(x);
   return reply(x,{thread:{id:'forked-thread',sessionId:'saved-thread'}});
 }
 if(x.method==='turn/start'){
   if(p.threadId!==thread || p.input?.[0]?.type!=='text' || p.sandboxPolicy?.networkAccess!==false) return fail(x);
   if(!p.cwd || !p.approvalPolicy || p.input[0].text!=='fixture question') return fail(x);
   note('turn/started',{threadId:thread,turn:{id:'turn-life',status:'inProgress'}});
   reply(x,{turn:{id:'turn-life',status:'inProgress'}});
   if(mode==='abort' || mode==='steer'){
      note('item/agentMessage/delta',{threadId:thread,turnId:'turn-life',itemId:'m1',delta:'waiting'});
      return;
   }
   if(mode==='approve' || mode==='deny' || mode==='foreign' || mode==='read-only' || mode==='secret'){
      send({id:'rpc-card',method:'item/commandExecution/requestApproval',params:{threadId:mode==='foreign'?'outside':thread,turnId:'turn-life',itemId:'cmd',cwd:process.cwd(),command:mode==='secret'?'echo API_KEY=mock-secret':'git status',availableDecisions:['accept','decline']}});
      send({id:'provider-input',method:'item/tool/requestUserInput',params:{threadId:thread,turnId:'turn-life'}});
      return;
   }
   return deltas();
 }
 if(x.method==='turn/steer'){
   if(mode!=='steer'||p.threadId!==thread||p.expectedTurnId!=='turn-life'||p.input?.[0]?.text!=='more context') return fail(x);
   steered=true; reply(x,{turnId:'turn-life'}); return deltas();
 }
 if(x.method==='turn/interrupt'){
   if(mode!=='abort'||p.threadId!==thread||p.turnId!=='turn-life') return fail(x);
   reply(x,{});done('interrupted');return;
 }
 if(x.id==='rpc-card'){
   approved=x.result?.decision==='accept'; intercepted=true;
 }
 if(x.id==='provider-input' && x.error?.code===-32601) {
   // The provider-input error can arrive before the host decision.
   setTimeout(()=>{
     if(!intercepted || approved!==(mode==='approve')) return done('failed');
     deltas();
   },70);
 }
});
`;
const opts=(mode) => ({
  command:process.execPath,args:['-e',FIXTURE,mode],
  env:{...process.env,RELAY_AGENT_TOKEN:'fixture-relay',OPENAI_API_KEY:'fixture-key',GITHUB_TOKEN:'fixture-github',AZURE_API_KEY:'fixture-other'},
  requestTimeoutMs:1800,turnTimeoutMs:4000,
});
const sess=(extras={})=>({id:'codex-local',cwd:process.cwd(),permissionMode:'read-only',...extras});
const startArgs=(extras={})=>({session:sess(),prompt:'fixture question',...extras});

test('Codex starts a thread and streams the scoped turn in order',async()=>{
  const chunks=[];
  const started=[];
  const result=await createProvider(opts('basic')).start(startArgs({onTurnStart:m=>started.push(m),onDelta:async d=>{ assert.equal(started.length,1); chunks.push(d); }}));
  assert.deepEqual(chunks,['Hello',' world','!']);
  assert.equal(result.text,'Hello world!');
  assert.equal(result.sessionId,'new-thread');
  assert.deepEqual(started,[{sessionId:'new-thread',turnId:'turn-life'}]);
  assert.ok(result.metrics.turnStartMs<result.metrics.firstDeltaMs);
  assert.ok(result.metrics.firstDeltaMs<1000);
});

test('Codex resumes exact thread id and forks to a distinct thread id',async()=>{
  const provider=createProvider(opts('basic'));
  const session=sess({providerSessionId:'saved-thread'});
  assert.equal((await provider.start(startArgs({session}))).sessionId,'saved-thread');
  assert.deepEqual(await provider.fork({session}),{sessionId:'forked-thread'});
});

for (const mode of ['approve','deny','foreign','read-only','secret']) {
  test('Codex one-time approval request '+mode, async()=>{
    const cards=[];
    const provider=createProvider(opts(mode));
    const result=await provider.start(startArgs({
      session:sess({permissionMode:mode==='read-only'?'read-only':'review'}),
      onApproval:async c=>{cards.push(c);return mode==='approve';},
    }));
    assert.equal(result.sessionId,'new-thread');
    if(['approve','deny'].includes(mode)) assert.deepEqual(cards,[{kind:'command',summary:'Run once: git status'}]);
    else assert.deepEqual(cards,[]);
  });
}

test('Codex abort issues scoped turn interruption',async()=>{
  const control=new AbortController();
  const provider=createProvider(opts('abort'));
  const started=performance.now();
  await assert.rejects(provider.start(startArgs({signal:control.signal,onDelta:()=>control.abort()})),{name:'AbortError'});
  assert.ok(performance.now()-started<1500);
});

test('Codex steers only the active expected turn',async()=>{
  const provider=createProvider(opts('steer'));
  await assert.rejects(provider.steer({executionId:'nope',prompt:'more context'}),/No active/);
  const r=await provider.start(startArgs({executionId:'my-turn',onDelta(d){if(d==='waiting') return provider.steer({executionId:'my-turn',text:'more context'});}}));
  assert.equal(r.text,'Hello world!');
});

test('Credential-bearing variables are excluded from the local harness environment',()=>{
  assert.deepEqual(codexEnvironment({PATH:'/bin',HOME:'/safe',CODEX_HOME:'/state',RELAY_AGENT_TOKEN:'secret',OPENAI_API_KEY:'secret',GH_TOKEN:'secret'}),{PATH:'/bin',HOME:'/safe',CODEX_HOME:'/state'});
});
