import { spawn as nodeSpawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

const MAX_FRAME = 4 * 1024 * 1024;
const MAX_TEXT = 64_000;
const CANCELLED = { outcome: { outcome: 'cancelled' } };
const optionsOf = (xs) => Array.isArray(xs) ? xs : [];
const select = (optionId) => ({ outcome: { outcome: 'selected', optionId } });
const done = (cap) => cap === true || (cap !== null && typeof cap === 'object');

// Authentication stays in the installed provider's profile, whose location comes from HOME.
function localEnvironment(env) {
  const allowed = /^(PATH|HOME|USER|LOGNAME|USERPROFILE|HOMEDRIVE|HOMEPATH|LOCALAPPDATA|APPDATA|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|LANG|LANGUAGE|LC_[A-Z_]+|XDG_(CONFIG|DATA|STATE|CACHE|RUNTIME)_HOME|XDG_RUNTIME_DIR|SSL_CERT_(FILE|DIR)|NODE_EXTRA_CA_CERTS)$/i;
  return Object.fromEntries(Object.entries(env).filter(([key]) => allowed.test(key)));
}

function rpcError(method, code) {
  if (code === -32000) return new Error('Antigravity authentication required. Sign in locally with agy acp --login.');
  if (code === -32002) return new Error('Antigravity CLI session not found. Desktop App/IDE session IDs cannot be resumed through this CLI.');
  return new Error('Antigravity ACP ' + method + ' failed (code ' + (Number.isInteger(code) ? code : 'unknown') + ').');
}

function framed(child, onNotify, onRequest) {
  let next = 1, pendingText = '', stopped = false;
  const pending = new Map();
  const write = (value) => {
    if (stopped || !child.stdin.writable) return false;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
    return true;
  };
  function fail(err) {
    if (stopped) return;
    stopped = true;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err); }
    pending.clear();
  }
  const respond = (id, result) => write({ id, result });
  const rejectRequest = (id, code, message) => write({ id, error: { code, message } });
  function read(line) {
    if (!line.trim() || stopped) return;
    if (line.length > MAX_FRAME) { fail(new Error('Antigravity ACP frame limit exceeded.')); return; }
    let object;
    try { object = JSON.parse(line); }
    catch { fail(new Error('Antigravity ACP returned invalid JSON.')); return; }
    if (object?.jsonrpc !== '2.0') return;
    if (typeof object.method === 'string') {
      if (object.id !== undefined && object.id !== null) onRequest(object, respond, rejectRequest);
      else onNotify(object);
      return;
    }
    const p = pending.get(object.id);
    if (!p) return;
    pending.delete(object.id); clearTimeout(p.timer);
    if (Object.hasOwn(object, 'error')) p.reject(rpcError(p.method, object.error?.code));
    else p.resolve(object.result);
  }
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    pendingText += chunk;
    let end;
    while ((end = pendingText.indexOf('\n')) >= 0) {
      read(pendingText.slice(0, end));
      pendingText = pendingText.slice(end + 1);
    }
    if (pendingText.length > MAX_FRAME) fail(new Error('Antigravity ACP frame limit exceeded.'));
  });
  child.stdout.on('end', () => { if (pendingText) read(pendingText); });
  child.stdout.on('error', () => fail(new Error('Antigravity ACP stdout failed.')));
  child.stdin.on('error', () => fail(new Error('Antigravity ACP stdin failed.')));
  child.on('error', () => fail(new Error('Cannot start local agy. Check the installed Antigravity CLI and path.')));
  child.on('close', () => fail(new Error('Local Antigravity ACP exited before completing the request.')));
  return {
    request(method, params, timeout) {
      return new Promise((resolve, reject) => {
        const id = next++;
        if (stopped) { reject(new Error('Local Antigravity ACP is closed.')); return; }
        const timer = setTimeout(() => {
          pending.delete(id); reject(new Error('Antigravity ACP ' + method + ' timed out.'));
        }, timeout);
        pending.set(id, { method, timer, resolve, reject });
        if (!write({ id, method, params })) fail(new Error('Local Antigravity ACP is closed.'));
      });
    },
    notify: (method, params) => write({ method, params }),
    close: fail,
  };
}

function usefulTitle(raw, kind) {
  if (typeof raw !== 'string' || !raw.trim()) return 'Antigravity requested a ' + kind + ' tool call';
  if (/(?:authorization|password|bearer|secret|api[-_ ]?key|token\s*[=:]|rly_(?:inv|agt)_)/i.test(raw)) {
    return 'Antigravity requested a ' + kind + ' tool call (local title omitted; sensitive content detected)';
  }
  return raw.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/@/g, '＠').trim().slice(0, 240);
}

async function configure(client, setup, sid, session, timeout) {
  const mode = session.permissionMode === 'review' ? 'default' : 'plan';
  const config = (category) => optionsOf(setup?.configOptions).find(x => x?.category === category);
  const modeConfig = config('mode');
  const currentMode = setup?.modes?.currentModeId ?? modeConfig?.currentValue;
  if (!currentMode) throw new Error('Antigravity did not advertise a session permission mode.');
  if (currentMode !== mode) {
    if (optionsOf(setup?.modes?.availableModes).some(x => x.id === mode)) {
      await client.request('session/set_mode', { sessionId: sid, modeId: mode }, timeout);
    } else if (modeConfig?.id) {
      const changed = await client.request('session/set_config_option',
        { sessionId: sid, configId: modeConfig.id, value: mode }, timeout);
      if (!optionsOf(changed?.configOptions).some(x => x.id === modeConfig.id && x.currentValue === mode)) {
        throw new Error('Antigravity did not confirm the requested permission mode.');
      }
    } else throw new Error('Antigravity did not advertise the requested permission mode.');
  }
  const wantedModel = session.model;
  if (wantedModel && wantedModel !== 'default') {
    const modelConfig = config('model');
    if (modelConfig?.currentValue === wantedModel || setup?.models?.currentModelId === wantedModel) return;
    if (modelConfig?.id) {
      const changed = await client.request('session/set_config_option',
        { sessionId: sid, configId: modelConfig.id, value: wantedModel }, timeout);
      if (!optionsOf(changed?.configOptions).some(x => x.id === modelConfig.id && x.currentValue === wantedModel)) {
        throw new Error('Antigravity did not confirm the requested model.');
      }
    } else if (optionsOf(setup?.models?.availableModels).some(x => x.modelId === wantedModel)) {
      await client.request('session/set_model', { sessionId: sid, modelId: wantedModel }, timeout);
    } else throw new Error('Antigravity did not advertise the requested model.');
  }
}

export function createProvider({
  spawn = nodeSpawn,
  command = 'agy',
  env = process.env,
  setupTimeoutMs = 12_000,
  turnTimeoutMs = 10 * 60_000,
  approvalTimeoutMs = 60_000,
  cancelGraceMs = 750,
} = {}) {
  async function run({session, prompt, onDelta, onApproval, signal, fork = false}) {
    if (!session?.cwd || !isAbsolute(session.cwd)) throw new Error('Antigravity cwd must be a locally registered absolute path.');
    if (!['review','read-only',undefined].includes(session.permissionMode)) throw new Error('Unsupported Antigravity permission mode.');
    if (fork && !session.providerSessionId) throw new Error('Antigravity fork needs an existing local session ID.');
    if (!fork && (typeof prompt !== 'string' || !prompt.trim())) throw new Error('Antigravity requires a text prompt.');
    signal?.throwIfAborted();
    const child = spawn(command, ['acp', '--sandbox', '--disable-telemetry'], {
      cwd: session.cwd, env: localEnvironment(env), shell: false, windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let sid, running = false, cancelled = false, chunks = '', deltaError, deltas = Promise.resolve();
    let forceAbort, markAborted;
    const checks = new Map();
    const aborted = new Promise(resolve => { markAborted = resolve; });
    const rpc = framed(child, (msg) => {
      const params = msg.params, u = params?.update;
      if (!running || cancelled || msg.method !== 'session/update' || params?.sessionId !== sid) return;
      if ((u?.sessionUpdate === 'current_mode_update' &&
          u.currentModeId !== (session.permissionMode === 'review' ? 'default' : 'plan'))) {
        deltaError = new Error('Antigravity changed mode during the Relay turn; cancelled.');
        abort();
        return;
      }
      const piece = u?.content?.type === 'text' ? u.content.text : '';
      if (u?.sessionUpdate !== 'agent_message_chunk' || typeof piece !== 'string' || !piece) return;
      if (piece.length + chunks.length > MAX_TEXT) {
        deltaError = new Error('Antigravity response exceeded the Relay adapter limit.');
        abort(); return;
      }
      chunks += piece;
      deltas = deltas.then(() => cancelled ? undefined : onDelta?.(piece)).catch(err => {
        deltaError = err;
        abort();
      });
    }, (msg, respond, rejectRequest) => {
      if (msg.method !== 'session/request_permission') {
        // No delegated filesystem, terminals, elicitation, MCP registration or other client tools.
        rejectRequest(msg.id, -32601, 'Relay connector does not provide this client capability.');
        return;
      }
      const { sessionId, toolCall, options } = msg.params ?? {};
      if (!running || cancelled || sessionId !== sid || checks.has(msg.id)) { respond(msg.id, CANCELLED); return; }
      const once = optionsOf(options).find(x => x.kind === 'allow_once' && typeof x.optionId === 'string');
      const deny = optionsOf(options).find(x => x.kind === 'reject_once' && typeof x.optionId === 'string');
      const kind = toolCall?.kind;
      const summary = usefulTitle(toolCall?.title, kind ?? 'local');
      if (session.permissionMode !== 'review' || !onApproval || !once || !deny ||
          !['read','edit','search','fetch'].includes(kind) ||
          !toolCall?.title?.trim?.() || summary.includes('sensitive content detected')) {
        respond(msg.id, deny ? select(deny.optionId) : CANCELLED);
        return;
      }
      const settle = (approved, cancel = false) => {
        if (!checks.has(msg.id)) return;
        clearTimeout(checks.get(msg.id).timer); checks.delete(msg.id);
        respond(msg.id, cancel ? CANCELLED : select(approved ? once.optionId : deny.optionId));
      };
      checks.set(msg.id, { settle, timer: setTimeout(() => settle(false), approvalTimeoutMs) });
      Promise.resolve().then(() => onApproval({
        kind: 'antigravity:' + kind,
        summary,
        details: 'Antigravity requested one local tool action. Approval applies only to this request.',
      })).then(ok => settle(ok === true), () => settle(false));
    });
    function abort() {
      if (cancelled) return;
      cancelled = true;
      for (const entry of checks.values()) entry.settle(false, true);
      if (sid && running) rpc.notify('session/cancel', { sessionId: sid });
      if (sid && running) forceAbort = setTimeout(markAborted, cancelGraceMs);
      else markAborted();
    }
    signal?.addEventListener('abort', abort, { once: true });
    const req = (method, params, limit = setupTimeoutMs) => Promise.race([
      rpc.request(method, params, limit),
      aborted.then(() => { throw new Error('Antigravity turn cancelled.'); }),
    ]);
    try {
      const init = await req('initialize', {
        protocolVersion: 1,
        clientInfo: { name: 'relay-local-connector', version: '0.1.0' },
        clientCapabilities: {},
      });
      if (init?.protocolVersion !== 1) throw new Error('Antigravity did not negotiate ACP protocol version 1.');
      const caps = init.agentCapabilities ?? {};
      const params = { cwd: session.cwd, mcpServers: [] };
      if (session.providerSessionId) params.sessionId = session.providerSessionId;
      if (fork) {
        if (!done(caps.sessionCapabilities?.fork)) throw new Error('Installed Antigravity ACP does not advertise session/fork.');
        const result = await req('session/fork', params);
        if (!result?.sessionId || result.sessionId === session.providerSessionId) {
          throw new Error('Antigravity did not return a new forked session ID.');
        }
        return { sessionId: result.sessionId };
      }
      let setup;
      if (session.providerSessionId) {
        const method = done(caps.sessionCapabilities?.resume) ? 'session/resume' :
          caps.loadSession === true ? 'session/load' : null;
        if (!method) throw new Error('Installed Antigravity ACP cannot resume this session; refusing to start a fresh context.');
        setup = await req(method, params);
        sid = session.providerSessionId;
      } else {
        setup = await req('session/new', params);
        sid = setup?.sessionId;
      }
      if (typeof sid !== 'string' || !sid) throw new Error('Antigravity did not return a session ID.');
      await configure({ request: req }, setup, sid, session, setupTimeoutMs);
      if (cancelled) throw new Error('Antigravity turn cancelled.');
      running = true;
      const reply = await req('session/prompt', {
        sessionId: sid,
        prompt: [{ type: 'text', text: /^\s*\//.test(prompt) ? 'Respond to this text as a message: ' + prompt : prompt }],
      }, turnTimeoutMs);
      await Promise.race([deltas, aborted]);
      if (deltaError) throw deltaError;
      if (cancelled || reply?.stopReason === 'cancelled') throw new Error('Antigravity turn cancelled.');
      if (!chunks.trim()) throw new Error('Antigravity returned no reply text (stop: ' + (
        ['end_turn','max_tokens','max_turn_requests','refusal'].includes(reply?.stopReason) ? reply.stopReason : 'unknown') + ').');
      return { text: chunks, sessionId: sid };
    } catch (err) {
      if (running && !cancelled) abort();
      throw deltaError ?? err;
    } finally {
      running = false;
      signal?.removeEventListener('abort', abort);
      clearTimeout(forceAbort);
      for (const entry of checks.values()) entry.settle(false, true);
      rpc.close(new Error('Antigravity ACP conversation closed.'));
      child.stdin.end();
      if (child.exitCode == null && !child.killed) child.kill();
      // Node's subprocess may ignore SIGTERM on Unix. This does not keep the process awake.
      const killer = setTimeout(() => { if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL'); }, 1000);
      killer.unref();
      child.once('close', () => clearTimeout(killer));
    }
  }
  return { start: run, fork: ({session, signal}) => run({session, signal, fork:true}) };
}
