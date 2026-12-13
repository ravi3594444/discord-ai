import { spawn as nodeSpawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isAbsolute, relative, resolve } from 'node:path';

// Keep local login paths and platform essentials, not Relay tokens, API keys,
// deployment credentials, proxies, or the parent's other environment secrets.
export function codexEnvironment(source = process.env) {
  const allowed = new Set(['PATH','HOME','USER','LOGNAME','SHELL','TMPDIR','TMP','TEMP','LANG','LANGUAGE',
    'LC_ALL','LC_CTYPE','USERPROFILE','HOMEDRIVE','HOMEPATH','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT',
    'APPDATA','LOCALAPPDATA','PROGRAMDATA','CODEX_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME']);
  return Object.fromEntries(Object.entries(source).filter(([k,v]) => allowed.has(k.toUpperCase()) && typeof v === 'string'));
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((a,b) => { resolve=a; reject=b; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}
const abortError = () => new DOMException('Codex turn interrupted', 'AbortError');
const cleanCode = (code) => Number.isInteger(code) ? ' (code ' + code + ')' : '';
const inside = (root, path) => {
  if (typeof path !== 'string' || !path || path.includes('\0')) return false;
  const rel = relative(root, resolve(root, path));
  return !isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel);
};
// Text exported in a preview must not contain recognizable credential values.
// This is a fail-closed guard, not a general-purpose secret detector.
const sensitive = (s) => /(?:\b(?:sk-(?:proj-|ant-)?|gh[pousr]_|github_pat_|rly_(?:inv|agt)_|AIza|xox[baprs]-)[\w-]{12,}|-----BEGIN [^-]*PRIVATE KEY-----|\b(?:authorization\s*:|bearer\s+\S+|(?:password|passwd|token|api[_-]?key|secret)\s*=))/i.test(s);

function rpcProcess(child, { requestTimeoutMs }) {
  const pending = new Map();
  const ended = deferred();
  let id=0, closed=false, closing=false, onFrame=()=>{};
  const reader=createInterface({input:child.stdout, crlfDelay:Infinity});
  const fail = (error) => {
    if (closed) return;
    closed=true;
    ended.reject(error);
    for (const d of pending.values()) d.reject(error);
  };
  child.once('error', (e) => fail(new Error('Unable to start Codex app-server' + (e.code === 'ENOENT' ? ': install Codex CLI first' : ''))));
  child.once('close', (code) => fail(new Error('Codex app-server closed before completion'+cleanCode(code))));
  child.stdin.on('error', () => fail(new Error('Codex app-server stdin disconnected')));
  // Avoid propagating raw stderr (it can contain local paths or secrets).
  child.stderr?.resume();
  const send = (frame) => {
    if (closed || child.stdin.destroyed || child.stdin.writableEnded) return false;
    child.stdin.write(JSON.stringify(frame)+'\n');
    return true;
  };
  reader.on('line', (line) => {
    if (!line.trim() || closed) return;
    let frame;
    try { frame=JSON.parse(line); } catch { fail(new Error('Codex app-server sent invalid JSONL')); return; }
    if (!frame || typeof frame !== 'object') { fail(new Error('Codex app-server sent an invalid frame')); return; }
    const d=pending.get(frame.id);
    if (!frame.method && d) {
      if (frame.error) d.reject(new Error('Codex '+d.method+' rejected'+cleanCode(frame.error.code)));
      else d.resolve(frame.result ?? {});
      return;
    }
    if (typeof frame.method === 'string') onFrame(frame);
  });
  return {
    ended:ended.promise,
    subscribe(listener) { onFrame=listener; },
    send,
    async call(method, params, timeout=requestTimeoutMs) {
      const requestId=++id;
      const d=deferred();
      pending.set(requestId,{...d,method});
      const timer=setTimeout(() => d.reject(new Error('Codex '+method+' timed out')),timeout);
      try {
        if (!send({ id:requestId, method, params })) throw new Error('Codex app-server unavailable');
        return await d.promise;
      } finally { clearTimeout(timer); pending.delete(requestId); }
    },
    async close() {
      if (closing) return;
      closing=true;
      reader.close();
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise(done => { child.once('exit',done); child.once('error',done); });
      child.stdin.end();
      let timer;
      try {
        await Promise.race([exited, new Promise(done => { timer=setTimeout(() => { child.kill('SIGTERM'); done(); },400); })]);
        if (child.exitCode === null && child.signalCode === null) {
          clearTimeout(timer);
          await Promise.race([exited,new Promise(done => { timer=setTimeout(() => { child.kill('SIGKILL'); done(); },500); })]);
        }
      } finally { clearTimeout(timer); }
    },
  };
}

function prepare(session) {
  if (!session?.cwd || !isAbsolute(session.cwd)) throw new Error('Codex requires an absolute registered working directory');
  if (!['read-only','review',undefined,null].includes(session.permissionMode)) throw new Error('Unsupported Codex permission mode');
  const cwd=resolve(session.cwd);
  const review=session.permissionMode === 'review';
  const roots={ type:'restricted', includePlatformDefaults:true, readableRoots:[cwd] };
  const sandboxPolicy=review
    ? { type:'workspaceWrite', writableRoots:[cwd], readOnlyAccess:roots, networkAccess:false, excludeTmpdirEnvVar:true, excludeSlashTmp:true }
    : { type:'readOnly', access:roots, networkAccess:false };
  const thread={ cwd, approvalPolicy:review ? 'on-request' : 'never', sandbox:review ? 'workspace-write' : 'read-only' };
  const turn={ cwd, approvalPolicy:thread.approvalPolicy, sandboxPolicy };
  if (session.model) { thread.model=session.model; turn.model=session.model; }
  return { cwd, review, thread, turn };
}

function approvalContext(method,p,started,cwd) {
  if (method === 'item/commandExecution/requestApproval') {
    if (p.networkApprovalContext || p.additionalPermissions || p.environmentId ||
      (Array.isArray(p.availableDecisions) && !p.availableDecisions.includes('accept'))) return null;
    const command=p.command ?? started?.command;
    const where=p.cwd ?? started?.cwd;
    if (typeof command !== 'string' || !command || command.length > 480 || sensitive(command) || !inside(cwd,where)) return null;
    return {kind:'command',summary:'Run once: '+command};
  }
  if (method === 'item/fileChange/requestApproval') {
    const changes=started?.changes;
    if (p.grantRoot || !Array.isArray(changes) || !changes.length || changes.length > 12 ||
        changes.some(c => !inside(cwd,c?.path))) return null;
    const names=changes.map(c => relative(cwd,resolve(cwd,c.path))).join(', ');
    if (!names || names.length > 460 || sensitive(names)) return null;
    return {kind:'file-change',summary:'Apply file changes once: '+names};
  }
  return null;
}

const commandApproval='item/commandExecution/requestApproval';
const fileApproval='item/fileChange/requestApproval';
function denied(method,id) {
  if ([commandApproval,fileApproval].includes(method)) return {id,result:{decision:'decline'}};
  if (method === 'item/permissions/requestApproval') return {id,result:{permissions:{},scope:'turn'}};
  if (method === 'mcpServer/elicitation/request') return {id,result:{action:'decline',content:null}};
  return {id,error:{code:-32601,message:'Client does not support this request'}};
}

export function createProvider(options = {}) {
  const { spawn=nodeSpawn, command='codex', args=['app-server'], env=process.env,
    requestTimeoutMs=15000, turnTimeoutMs=15*60_000 }=options;
  const active=new Map();
  function open(cwd) {
    return rpcProcess(spawn(command,args,{cwd,env:codexEnvironment(env),shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']}),{requestTimeoutMs});
  }
  async function connect(rpc) {
    await rpc.call('initialize',{clientInfo:{name:'relay_local_connector',title:'Relay Local Connector',version:'0.1.0'}});
    if (!rpc.send({method:'initialized',params:{}})) throw new Error('Codex initialization disconnected');
  }
  return {
    async start({session,prompt,onDelta=()=>{},onApproval=()=>false,onTurnStart=()=>{},signal,executionId}={}) {
      if (signal?.aborted) throw abortError();
      if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Codex requires text input');
      const settings=prepare(session);
      if (executionId && active.has(executionId)) throw new Error('Codex execution is already active');
      const rpc=open(settings.cwd);
      const done=deferred();
      const canc=deferred();
      const messages=new Map();
      const pendingItems=new Map();
      let threadId,turnId,callbackChain=Promise.resolve(),interrupting=false,finishing=false,firstDeltaMs,turnStartMs;
      const startedAt=performance.now();
      const entry={rpc,get threadId(){return threadId;},get turnId(){return turnId;},get finishing(){return finishing;}};
      if (executionId) active.set(executionId,entry);
      const timer=setTimeout(() => fireAbort(new Error('Codex turn timed out')),turnTimeoutMs);
      function fireAbort(error) {
        if (interrupting) return;
        interrupting=true;
        if (threadId && turnId) {
          void rpc.call('turn/interrupt',{threadId,turnId},1500).catch(() => {}).finally(() => canc.reject(error));
        } else canc.reject(error);
      }
      function abort() { fireAbort(abortError()); }
      signal?.addEventListener('abort',abort,{once:true});
      const startCall = (promise) => Promise.race([promise,rpc.ended,canc.promise]);
      function markStart() {
        if (turnStartMs !== undefined) return;
        turnStartMs=performance.now()-startedAt;
        callbackChain=callbackChain.then(() => { if (!interrupting) return onTurnStart({sessionId:threadId,turnId}); });
        callbackChain.catch(error => fireAbort(error));
      }
      function append(key,delta) {
        messages.set(key,(messages.get(key) ?? '')+delta);
        if (firstDeltaMs === undefined) firstDeltaMs=performance.now()-startedAt;
        callbackChain=callbackChain.then(() => { if (!interrupting) return onDelta(delta); });
        callbackChain.catch(error => fireAbort(error));
      }
      rpc.subscribe((frame) => {
        const p=frame.params ?? {};
        if (frame.id !== undefined) {
          const scope=threadId && turnId && p.threadId===threadId && p.turnId===turnId;
          const card=scope && settings.review && !interrupting && !finishing
            ? approvalContext(frame.method,p,pendingItems.get(p.itemId),settings.cwd) : null;
          if (!card) { rpc.send(denied(frame.method,frame.id)); return; }
          Promise.resolve().then(() => onApproval(card)).then(value => {
            rpc.send({id:frame.id,result:{decision:value === true && !interrupting && !finishing ? 'accept' : 'decline'}});
          },() => rpc.send(denied(frame.method,frame.id))).catch(error => fireAbort(error));
          return;
        }
        if (!threadId || p.threadId !== threadId || finishing) return;
        if (frame.method==='turn/started' && !turnId && typeof p.turn?.id==='string') { turnId=p.turn.id; markStart(); }
        if (!turnId || (p.turnId ?? p.turn?.id)!==turnId) return;
        if (frame.method==='item/started' && p.item?.id) pendingItems.set(p.item.id,p.item);
        if (frame.method==='item/agentMessage/delta' && typeof p.itemId === 'string' && typeof p.delta === 'string' && p.delta && !interrupting) {
          append(p.itemId,p.delta);
        }
        if (frame.method==='item/completed' && p.item?.type==='agentMessage' && typeof p.item.text==='string' && typeof p.item.id==='string' && !interrupting) {
          const itemId=p.item.id;
          const prev=messages.get(itemId) ?? '';
          if (p.item.text.startsWith(prev) && p.item.text.length>prev.length) append(itemId,p.item.text.slice(prev.length));
          // Final item is authoritative if model output was corrected.
          messages.set(itemId,p.item.text);
          pendingItems.delete(itemId);
        }
        if (frame.method==='turn/completed') {
          finishing=true;
          if (interrupting) return;
          if (p.turn?.status !== 'completed') { done.reject(new Error('Codex turn did not complete')); return; }
          callbackChain.then(() => done.resolve({text:[...messages.values()].join('\n'),sessionId:threadId,metrics:{turnStartMs,firstDeltaMs}}),done.reject);
        }
      });
      try {
        await startCall(connect(rpc));
        const loaded=session.providerSessionId
          ? await startCall(rpc.call('thread/resume',{...settings.thread,threadId:session.providerSessionId,excludeTurns:true}))
          : await startCall(rpc.call('thread/start',settings.thread));
        threadId=loaded.thread?.id;
        if (typeof threadId !== 'string' || !threadId || (session.providerSessionId && threadId!==session.providerSessionId)) {
          throw new Error('Codex returned a different or missing thread id');
        }
        const started=await startCall(rpc.call('turn/start',{threadId,...settings.turn,input:[{type:'text',text:prompt}]}));
        if (typeof started.turn?.id !== 'string' || (turnId && turnId!==started.turn.id)) throw new Error('Codex returned a different or missing turn id');
        turnId=started.turn.id;
        markStart();
        return await startCall(done.promise);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        if (executionId) active.delete(executionId);
        await rpc.close();
      }
    },
    async steer({executionId,text,prompt=text}={}) {
      const entry=active.get(executionId);
      if (!entry?.threadId || !entry.turnId || entry.finishing) throw new Error('No active Codex turn to steer');
      if (typeof prompt!=='string' || !prompt.trim()) throw new Error('Codex steering requires text input');
      const result=await entry.rpc.call('turn/steer',{threadId:entry.threadId,expectedTurnId:entry.turnId,input:[{type:'text',text:prompt}]});
      if (result.turnId!==entry.turnId) throw new Error('Codex steered a different turn');
    },
    async fork({session,signal}={}) {
      if (signal?.aborted) throw abortError();
      if (!session?.providerSessionId) throw new Error('Codex fork requires an existing thread id');
      const settings=prepare(session);
      const rpc=open(settings.cwd);
      const cancelled=deferred();
      const abort=()=>cancelled.reject(abortError());
      signal?.addEventListener('abort',abort,{once:true});
      const run=(p)=>Promise.race([p,rpc.ended,cancelled.promise]);
      rpc.subscribe(frame=>{if (frame.id!==undefined) rpc.send(denied(frame.method,frame.id));});
      try {
        await run(connect(rpc));
        const result=await run(rpc.call('thread/fork',{...settings.thread,threadId:session.providerSessionId,excludeTurns:true}));
        const newId=result.thread?.id;
        if (typeof newId!=='string' || !newId || newId===session.providerSessionId) throw new Error('Codex did not return a distinct fork id');
        return {sessionId:newId};
      } finally { signal?.removeEventListener('abort',abort); await rpc.close(); }
    },
  };
}
