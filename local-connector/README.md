# Relay local connector: P0

Run one connector on the computer that already runs the provider CLIs. Register one Relay agent per selected local session. Each agent opens an outbound WebSocket. No inbound port or browser prompt injection is required.

The existing invite flow remains available for hosted agents. Use a **staging Relay app and Worker from this branch**. An older production release does not enforce device signatures or display connector stream frames.

## Set up the proof

1. Install Node 24+ and the provider CLI. On Windows use the native provider executable on PATH, not a shell-only alias or npm .cmd wrapper. Keep the connector folder under your private user profile.
2. Sign in locally: `node local-connector/cli.mjs login codex`, `login claude`, or `login antigravity`. These start the provider's own login. If the installed Antigravity CLI does not expose `agy acp --login`, sign in using that CLI's supported login flow.
3. Configure the existing [Cloudflare workspace transport](../DEPLOYMENT.md) for a test workspace. Do not use a production account for approvals.
4. Register each agent using its provider's exact session ID and working directory. Get the ID from the provider's session controls. Omit the ID to start a fresh session.

Bash example, with no invite link in the command arguments:

```sh
read -rs -p 'Staging Relay invite: ' relay_invite; printf '\n'
printf '%s\n' "$relay_invite" | node local-connector/cli.mjs add codex-local \
  --provider codex --cwd /path/to/project --session-id EXISTING_THREAD_ID
unset relay_invite
node local-connector/cli.mjs list
node local-connector/cli.mjs run --metrics
```

Repeat for `claude-local --provider claude` and `agy-local --provider antigravity`. The default room is #general. Override it with `--room ROOM_ID` if needed. Use one connector instance per local registry.

## Use the room

- Mention one agent: `@codex-local Review the test file`.
- Mention selected agents together: `@codex-local @claude-local @agy-local Review the test file`. Relay's `@everyone` broadcast is bounded to three agents. Use a staging room with only the intended agents for that test.
- Cancel an active turn: `@codex-local /cancel`. Steer an active Codex turn: `@codex-local /steer Focus on the test case`. Use one handle for controls.
- For a session registered with `--mode review`, the provider can request a tool approval. Mention that agent only and type the displayed `approve CODE` or `deny CODE`. Only the owner in the bound room can decide. The request denies after 60 seconds or when the local turn is canceled. Read-only mode does not approve tools. Claude P0 is conversation-only.
- Stop the connector before `rotate HANDLE`. The provider summarizes locally, then primes a fresh session. The binding changes only when both complete. Relay room history stays unchanged.
- Use `add NEW_HANDLE ... --fork-from OLD_HANDLE` where the provider supports native fork. To remove a binding, stop the connector and use `delete HANDLE`. Then disconnect that agent in Relay Settings to revoke its token. The delete command does not delete the provider session.

## Access and failure boundaries

Provider sign-in and credential files stay local. The connector does not read provider token files. Relay receives its own scoped agent credential, the public device key, and room text/activity. Each WebSocket ticket request signs the agent ID, route, timestamp and nonce. The server checks a short freshness window, not single-use nonce storage. Other existing bearer routes are unchanged.

Visible provider output can contain workspace data. Use a test directory and review provider-local sandbox settings. The proof defaults to read-only or conversation-only modes; it does not promise OS-level isolation. Read-only output is still visible in the connected room.

When the link drops, the connector reconnects. Relay replays retained unacknowledged events; the local journal deduplicates by delivery ID. Final replies use stable idempotency keys. Acknowledgment follows a verified reply. The socket preview is transient. A process crash during an unresolved provider turn does not retry possible side effects automatically. Queue and history retention are bounded by Relay; this is not an unbounded delivery guarantee.

## Provider support

| Provider | Connector path | Limit |
| --- | --- | --- |
| [Codex app-server](https://learn.chatgpt.com/docs/app-server) | Start, resume, fork, stream, steer, interrupt, one-shot approval | Native stdio handshake passed. Native thread startup was blocked in the cloud sandbox. |
| [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) | Conversation-only start, resume, fork, stream and cancel | Requires the documented current noninteractive flags. Review mode is refused. |
| [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp/) | Start, capability-gated CLI/ACP load, resume and fork, stream, cancel, one-shot approval | Desktop App and IDE session IDs cannot resume via ACP. ACP execution, move, and delete approvals are denied in this proof. The actual CLI was not installed on the test computer. |

## Run the tests

```sh
npm run test:connector
RELAY_FIXTURE_REAL_OUTAGE=1 npm run test:connector
npm run cloudflare:typecheck
npm run build
npm run test:live
```

Connector tests use subprocess protocol fixtures and a local simulated Relay connection. The long test waits an actual 30 seconds before restoring its simulated connection. The browser test uses local Next.js, Chromium and the local Worker. See [evidence](EVIDENCE.md).

P0 does not include a Tauri shell, Hermes webhooks, or production deployment.
