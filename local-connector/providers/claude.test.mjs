import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { createProvider } from './claude.mjs';

const A = '6f3ee58e-1c4a-4a52-8449-ac781302f267';
const B = 'f73949d0-d711-4a12-b2cc-92f50afbc467';
const session = { cwd: process.cwd(), providerSessionId: A, model: 'sonnet', permissionMode: 'read-only' };
const init = (session_id, more = {}) => ({ type: 'system', subtype: 'init', session_id, tools: [], ...more });
const event = (session_id, text, extra = {}) => ({ type: 'stream_event', session_id,
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text } }, ...extra });
const result = (session_id, text) => ({ type: 'result', subtype: 'success', is_error: false, session_id, result: text });
const fixture = (make, inspect = () => {}) => (command, args, options) => {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(),
    stdin: new PassThrough() });
  let finished = false;
  const finish = code => {
    if (finished) return;
    finished = true;
    child.stdout.end(); child.stderr.end();
    queueMicrotask(() => child.emit('close', code));
  };
  child.kill = () => { finish(143); return true; };
  let input = '';
  child.stdin.setEncoding('utf8').on('data', chunk => { input += chunk; });
  child.stdin.on('end', () => {
    try {
      inspect({ command, args, options, input });
      const output = make(args);
      if (!output) return;
      const wire = Buffer.from(output.map(x => JSON.stringify(x)).join('\n'));
      for (let i = 0; i < wire.length; i += 11) child.stdout.write(wire.subarray(i, i + 11));
      finish(0);
    } catch (error) {
      child.stdout.destroy(error);
      finish(1);
    }
  });
  return child;
};

test('streams exactly the main text, preserves session identity, and does not expose local auth or Relay token in argv/env', async () => {
  const prompt = '/possibly-command 😎';
  const provider = createProvider({ env: { PATH: '/bin', HOME: '/demo', RELAY_AGENT_TOKEN: 'fixture', ANTHROPIC_API_KEY: 'fixture', CI: 'true' },
    spawn: fixture(() => [init(A), event(A, 'Hi '), event(A, 'internal', { parent_tool_use_id: 'x' }),
      event(A, '🌿'), { type: 'assistant', message: { content: [{ type: 'text', text: 'Hi 🌿' }] } },
      result(A, 'Hi 🌿'), { type: 'system', subtype: 'task_notification' }], ({command,args,options,input}) => {
        assert.equal(command,'claude'); assert.equal(options.shell,false);
        assert.deepEqual(options.env, {PATH:'/bin',HOME:'/demo'});
        assert.ok(args.includes('--tools') && args.includes('--permission-prompts') && args.includes('--no-chrome'));
        assert.deepEqual(args.slice(-4), ['--resume',A,'--model','sonnet']);
        assert.ok(!args.includes(prompt)); assert.equal(input,'Relay room message:\n'+prompt);
      }),
  });
  const deltas = [];
  assert.deepEqual(await provider.start({session,prompt,onDelta:async text=>{ deltas.push(text); }}), {text:'Hi 🌿',sessionId:A});
  assert.deepEqual(deltas,['Hi ','🌿']);
});

test('fresh session uses the returned identity and emits the final text when partials are absent', async () => {
  const provider = createProvider({spawn:fixture(() => [init(B),result(B,'Ready')], ({args})=>assert.ok(!args.includes('--resume')))});
  const deltas=[];
  assert.deepEqual(await provider.start({session:{...session,providerSessionId:null},prompt:'hello',onDelta:x=>deltas.push(x)}),{text:'Ready',sessionId:B});
  assert.deepEqual(deltas,['Ready']);
});

test('forks through native resume and fork flags and returns a different ID', async () => {
  const provider=createProvider({spawn:fixture(()=>[init(B),event(B,'Ready'),result(B,'Ready')],({args})=>{
    assert.ok(args.includes('--fork-session')); assert.equal(args[args.indexOf('--resume')+1],A);
  })});
  assert.deepEqual(await provider.fork({session}),{sessionId:B});
});

test('review, wrong session and unexpected tools fail without a published response', async () => {
  let started=false;
  await assert.rejects(createProvider({spawn:()=>{started=true;}}).start({session:{...session,permissionMode:'review'},prompt:'hello'}),/review mode/);
  assert.equal(started,false);
  const unexpected = [init(B), init(A,{tools:['Bash']})];
  for (const bad of unexpected) {
    const provider=createProvider({spawn:fixture(()=>[bad,event(A,'must not publish')])});
    await assert.rejects(provider.start({session,prompt:'hello',onDelta:()=>assert.fail('unexpected delta')}),/unexpected session ID|attempted to enable tools/);
  }
});

test('cancellation closes a waiting provider', async () => {
  const ctl=new AbortController();
  const provider=createProvider({spawn:fixture(()=>null)});
  const active=provider.start({session,prompt:'hello',signal:ctl.signal});
  ctl.abort();
  await assert.rejects(active,{name:'AbortError'});
});
