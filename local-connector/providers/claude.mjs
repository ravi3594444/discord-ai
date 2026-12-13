import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_LINE = 4 * 1024 * 1024;
const MAX_TEXT = 512 * 1024;
const LOCAL_ENV = /^(PATH|HOME|USER|LOGNAME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|SYSTEMROOT|WINDIR|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMDATA|TEMP|TMP|TMPDIR|LANG|LC_[A-Z_]+|TERM|TZ|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_STATE_HOME|XDG_CACHE_HOME|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|CLAUDE_CONFIG_DIR)$/i;

export function localClaudeEnvironment(env = process.env) {
  return Object.fromEntries(Object.entries(env)
    .filter(([key, value]) => LOCAL_ENV.test(key) && typeof value === 'string'));
}

export function createProvider({ command = 'claude', spawn: launch = spawn, env = process.env } = {}) {
  async function run({ session, prompt, onDelta = () => {}, signal, fork = false }) {
    if ((session?.permissionMode ?? 'read-only') !== 'read-only') {
      throw new Error('Claude review mode is unavailable in this proof; no Claude tools are enabled.');
    }
    if (!isAbsolute(session?.cwd ?? '')) throw new Error('Claude requires an absolute local working directory.');
    if (typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt) > 128 * 1024) {
      throw new Error('Claude requires a nonempty prompt of at most 128 KiB.');
    }
    const prior = session.providerSessionId || null;
    if ((prior && !UUID.test(prior)) || (fork && !prior)) throw new Error('A valid local Claude session UUID is required.');
    if (session.model && !/^[a-zA-Z0-9._:-]{1,96}$/.test(session.model)) throw new Error('Invalid Claude model name.');
    signal?.throwIfAborted();
    // Strictly conversation-only. The provider itself still persists its local session.
    const args = [
      '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--safe-mode', '--no-chrome', '--permission-mode', 'dontAsk', '--permission-prompts', 'none',
      '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--disallowedTools', 'mcp__*',
    ];
    if (prior) args.push('--resume', prior);
    if (fork) args.push('--fork-session');
    if (session.model) args.push('--model', session.model);

    let child;
    try {
      child = launch(command, args, {
        cwd: session.cwd, env: localClaudeEnvironment(env), shell: false, windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch { throw new Error('Could not start the local Claude Code executable.'); }
    const closed = new Promise(resolve => {
      child.once('error', () => resolve({ error: true }));
      child.once('close', (code, stoppedBy) => resolve({ code, stoppedBy }));
    });
    child.stderr.resume(); // Diagnostics may contain local paths or secrets. Never publish these.
    child.stdin.on('error', () => {}); // An early exit can close stdin before it is written.
    // Never put room input in argv and do not let a leading slash invoke a CLI command.
    child.stdin.end('Relay room message:\n' + prompt);
    let killTimer;
    function terminate() {
      if (!killTimer) {
        child.kill('SIGTERM');
        killTimer = setTimeout(() => child.kill('SIGKILL'), 1500);
        killTimer.unref();
      }
    }
    signal?.addEventListener('abort', terminate, { once: true });
    if (signal?.aborted) terminate();

    let identity = null, result = null, streamed = '', pending = '';
    async function readLine(line) {
      if (!line.trim()) return;
      let event;
      try { event = JSON.parse(line); }
      catch { throw new Error('Claude emitted invalid stream JSON.'); }
      if (!event || typeof event !== 'object') throw new Error('Claude emitted an invalid stream event.');
      if (event.type === 'system' && event.subtype === 'init') {
        if (!UUID.test(event.session_id ?? '') || (prior && (!fork && prior !== event.session_id ||
            fork && prior === event.session_id)) || (identity && identity !== event.session_id)) {
          throw new Error('Claude reported an unexpected session ID.');
        }
        if ((Array.isArray(event.tools) && event.tools.length) ||
            (Array.isArray(event.mcp_servers) && event.mcp_servers.length)) {
          throw new Error('Claude attempted to enable tools; the conversation-only proof stopped.');
        }
        identity = event.session_id;
      }
      if (result || event.parent_tool_use_id) return;
      if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' &&
          event.event.delta?.type === 'text_delta' && typeof event.event.delta.text === 'string') {
        if (!identity || (event.session_id && identity !== event.session_id)) {
          throw new Error('Claude text arrived without a verified session ID.');
        }
        const delta = event.event.delta.text;
        streamed += delta;
        if (streamed.length > MAX_TEXT) throw new Error('Claude reply exceeds the connector limit.');
        if (!fork && delta) await onDelta(delta);
      } else if (event.type === 'result') {
        if (!identity || event.session_id !== identity || event.subtype !== 'success' || event.is_error ||
            typeof event.result !== 'string' || event.result.length > MAX_TEXT) {
          throw new Error('Claude did not return a verified successful result.');
        }
        result = event.result;
      }
    }

    try {
      child.stdout.setEncoding('utf8');
      for await (const chunk of child.stdout) {
        signal?.throwIfAborted();
        pending += chunk;
        let at;
        while ((at = pending.indexOf('\n')) !== -1) {
          if (at > MAX_LINE) throw new Error('Claude stream line exceeds the connector limit.');
          const line = pending.slice(0, at);
          pending = pending.slice(at + 1);
          await readLine(line);
          signal?.throwIfAborted();
        }
        if (pending.length > MAX_LINE) throw new Error('Claude stream line exceeds the connector limit.');
      }
      if (pending.trim()) await readLine(pending);
      const exit = await closed;
      signal?.throwIfAborted();
      if (exit.error) throw new Error('Could not start Claude Code. Check the local CLI installation.');
      if (exit.code !== 0 || result === null) throw new Error('Claude did not complete this turn. Verify local login and CLI version.');
      if (!fork && !streamed && result) await onDelta(result);
      return { text: result, sessionId: identity };
    } catch (error) {
      terminate();
      await closed;
      throw error;
    } finally {
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', terminate);
    }
  }

  return {
    start: input => run(input),
    async fork({ session, signal }) {
      const result = await run({ session, signal, fork: true,
        prompt: 'This is a local session fork checkpoint. Reply only with Ready.' });
      return { sessionId: result.sessionId };
    },
  };
}
