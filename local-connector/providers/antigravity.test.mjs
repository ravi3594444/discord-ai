import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createProvider } from './antigravity.mjs';

const fake = String.raw`
const { createInterface } = require('node:readline');
const [scenario] = process.argv.slice(1);
const send = (msg) => process.stdout.write(JSON.stringify({jsonrpc:'2.0', ...msg})+'\n');
const update = (sid, sessionUpdate, text) => send({ method:'session/update',
  params:{sessionId:sid,update:{sessionUpdate,content:{type:'text',text}}} });
let turn, sid;
const setup = { modes:{currentModeId:'accept-edits',availableModes:[{id:'plan'},{id:'default'}]} };
const options = [{optionId:'allow-forever',name:'Always',kind:'allow_always'},
  {optionId:'allow-one',name:'Allow',kind:'allow_once'},
  {optionId:'deny-one',name:'Deny',kind:'reject_once'}];
const ask = (id = 90, requestedSession = sid) => send({ id,method:'session/request_permission',params:{
  sessionId:requestedSession,toolCall:{toolCallId:'tool',kind:'edit',title:'Edit one source file'},options} });
const must = (ok) => { if (!ok) process.exit(71); };
createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params,result,error}=JSON.parse(line);
  switch (method) {
    case 'initialize':
      must(params.protocolVersion === 1 && Object.keys(params.clientCapabilities).length === 0);
      must(!process.env.RELAY_AGENT_TOKEN && !process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY);
      send({id,result:{protocolVersion:1,agentCapabilities:{
        loadSession:scenario==='load',sessionCapabilities:scenario === 'load' || scenario==='no-resume'
          ? {} : {resume:{}, fork:{}},
      }}}); break;
    case 'session/new':
      must(Array.isArray(params.mcpServers) && !params.mcpServers.length && !params.sessionId);
      send({id,result:{...setup,sessionId:'new-session'}}); break;
    case 'session/resume':
      must(scenario!=='load' && params.sessionId==='old');
      send({id,result:setup}); break;
    case 'session/load':
      must(scenario==='load' && params.sessionId==='old');
      update('old','agent_message_chunk','HISTORY SHOULD NOT BE SENT');
      send({id,result:setup}); break;
    case 'session/fork':
      must(params.sessionId==='old' && params.mcpServers.length===0);
      send({id,result:{sessionId:'forked-new'}}); break;
    case 'session/set_mode':
      must(['default','plan'].includes(params.modeId));
      send({id,result:{}}); break;
    case 'session/prompt':
      sid=params.sessionId; turn=id;
      must(params.prompt[0].type==='text' && params.prompt[0].text.includes('test prompt'));
      update('different-session','agent_message_chunk','WRONG SESSION');
      update(sid,'agent_thought_chunk','INTERNAL THOUGHT');
      if (scenario==='path') send({ id:91, method:'fs/read_text_file',params:{sessionId:sid,path:'/elsewhere/credentials'} });
      else if (scenario==='mismatch') ask(90,'foreign-session');
      else if (['permission','pending','readonly'].includes(scenario)) ask();
      else { update(sid,'agent_message_chunk','Hello '); update(sid,'agent_message_chunk',sid); send({id,result:{stopReason:'end_turn'}}); }
      break;
    case 'session/cancel':
      must(params.sessionId===sid);
      send({id:turn,result:{stopReason:'cancelled'}}); break;
    case undefined:
      if (id===90) {
        if (['pending','mismatch'].includes(scenario)) must(result.outcome.outcome==='cancelled');
        else must(['allow-one','deny-one'].includes(result.outcome.optionId));
        if (scenario!=='pending') {
          update(sid,'agent_message_chunk',result.outcome.optionId ?? 'cancelled');
          send({id:turn,result:{stopReason:'end_turn'}});
        }
      }
      else if (id===91) {
        must(error.code===-32601);
        update(sid,'agent_message_chunk','path request denied');
        send({id:turn,result:{stopReason:'end_turn'}});
      } else must(false);
      break;
    default: process.exit(72);
  }
});
`;
function provider(scenario='normal', extra={}) {
  return createProvider({
    env:{...process.env, RELAY_AGENT_TOKEN:'local-test-only',GEMINI_API_KEY:'local-test-only',OPENAI_API_KEY:'local-test-only'},
    spawn(command,args,opts) {
      assert.equal(command,'agy');
      assert.deepEqual(args,['acp','--sandbox','--disable-telemetry']);
      assert.equal(opts.shell,false);
      return spawn(process.execPath,['-e',fake,scenario],opts);
    }, setupTimeoutMs:3000, turnTimeoutMs:5000, cancelGraceMs:100, ...extra,
  });
}
const existing = {id:'local-one',providerSessionId:'old',cwd:process.cwd(),permissionMode:'review'};
const params = {session:existing,prompt:'test prompt'};
test('Antigravity starts, resumes, loads and streams only active visible answer text', async () => {
  const delta=[];
  const fresh=await provider().start({...params,session:{...existing,providerSessionId:undefined},onDelta:s=>delta.push(s)});
  assert.deepEqual(fresh,{text:'Hello new-session',sessionId:'new-session'});
  assert.deepEqual(delta,['Hello ','new-session']);
  const old=await provider().start(params);
  assert.equal(old.text,'Hello old');
  const loaded=await provider('load').start(params);
  assert.deepEqual(loaded,{text:'Hello old',sessionId:'old'});
});
test('Antigravity refuses silent fresh context and supports advertised fork', async () => {
  await assert.rejects(provider('no-resume').start(params),/cannot resume/);
  assert.deepEqual(await provider().fork({session:existing}),{sessionId:'forked-new'});
});
test('Antigravity selects an explicit one-shot approval or denial, not permanent grant', async () => {
  let seen;
  const yes=await provider('permission').start({...params,onApproval:async card=>{seen=card;return true}});
  assert.equal(yes.text,'allow-one');
  assert.equal(seen.kind,'antigravity:edit');
  assert.equal(seen.summary,'Edit one source file');
  const no=await provider('permission').start({...params,onApproval:async()=>false});
  assert.equal(no.text,'deny-one');
  const timedOut=await provider('permission',{approvalTimeoutMs:15}).start({...params,onApproval:()=>new Promise(()=>{})});
  assert.equal(timedOut.text,'deny-one');
});
test('Antigravity read-only, foreign sessions and filesystem requests fail closed', async () => {
  const callback=()=>assert.fail('must not ask user or approve');
  const readOnly=await provider('readonly').start({...params,
    session:{...existing,permissionMode:'read-only'},onApproval:callback});
  assert.equal(readOnly.text,'deny-one');
  const mismatch=await provider('mismatch').start({...params,onApproval:callback});
  assert.equal(mismatch.text,'cancelled');
  const denied=await provider('path').start(params);
  assert.equal(denied.text,'path request denied');
});
test('Antigravity cancels an active turn while an approval is pending', async () => {
  const stop=new AbortController();
  await assert.rejects(provider('pending').start({...params,signal:stop.signal,
    onApproval:()=>{stop.abort();return new Promise(()=>{})}}),/cancelled/);
});
