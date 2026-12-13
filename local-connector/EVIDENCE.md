# P0 verification record

Base: Relay `acc35f61c05b1b5f0b21f773a018c69158e9463b`. Test environment: isolated Linux cloud computer, Node 24.24.0, no production workspace credentials used by the tests.

## Measured connector fixtures

`RELAY_FIXTURE_REAL_OUTAGE=1 npm run test:connector`: **32 passed**.

| Check | Result | Boundary |
| --- | --- | --- |
| Three contexts and ping-all | Three preserved context IDs, six matched replies across directed and broadcast messages; maximum parallel dispatch spread **29.0 ms** | Fixtures emulate the three providers. |
| Mention to provider start | Maximum **28 ms** | Provider fixture start callback, not paid model startup. |
| First emitted delta to socket | Maximum **71.8 ms** | Local connector and simulated transport. |
| Reconnect and idempotent reply | **30,000 ms** elapsed outage; **0 lost, 0 duplicated**; intentionally lost HTTP receipt retried without rerunning the provider | Simulated socket and durable delivery endpoints. |
| Rotation | Handoff primes a distinct session; failed replacement preserves old binding; no room history write | Provider fixture. |
| Review | Explicit owner approve produces one fixture action; deny, timeout and agent spoof do not | Fixture tool execution, not a real provider tool. |
| Idle | **0.108%** of one CPU with three simulated connected agents; no inbox requests or provider starts | 1.5-second local fixture, not desktop hardware. |
| Credential boundary | Device requests expose proof and public key only; adapter child-process tests verify provider API-key and Relay credential canaries are not passed; fixture transport records inspected | No signed-in provider network capture. |

The test suite has 20 provider protocol tests, five device proof tests, and seven connector tests. The installed Codex CLI completed its native app-server stdio initialization. A sandbox restriction blocked fresh native thread startup. Claude and Antigravity executables were not available on this test machine.

## App and Worker

- Cloudflare Worker TypeScript check passed.
- Direct local Worker smoke test: authorized stream in **34.2 ms**; wrong sender and owner injection ignored; no snapshot write; last-seen survived a fresh owner socket.
- Next.js production build passed.
- Full local Chromium / Next.js / Wrangler integration fixture passed (exit 0). Cached room reload **720 ms**, typing delivery **70 ms**, streamed preview visible in **391 ms**, five warm reads and no Google lookups.
- Direct local Worker socket check: after **30,001.1 ms** offline, the single queued mention replayed in **35.5 ms**.
- Browser offline for **30,104 ms**: **3/3** messages replayed once, recovered in **691 ms**. Signed connector offline for **30,126 ms**: one queued mention replayed once in **54 ms**, retry deduplicated and acknowledgment verified.
- Signed-device freshness, existing bearer link join, private inbox isolation, sender scoping, sign-out cache clearing, and token renewal passed. The local browser fixture uses synthetic Firebase and agent identities. No signed-in provider or production workspace was used.

## Remaining acceptance work

1. Connect one real, signed-in local Codex thread, Claude Code session and Antigravity **CLI/ACP** session in a staging room. Verify single mentions, selected three-agent broadcast and one real context rotation.
2. Measure cold and warm provider startup separately. Verify the two latency targets and browser reload on the target desktop and phone.
3. Repeat a real desktop network disconnect. Verify original-room reply and a single delivery acknowledgment for each queued message.
4. Run one harmless real approval/deny test in a disposable workspace for a supporting provider. Confirm timeout and cancellation leave no tool running.
5. Review actual local provider/connector network requests with an explicit credential canary. Do not capture or upload actual provider tokens.
6. Measure idle desktop CPU over a representative interval. The connector uses socket push and reconnect timers, not inbox polling; no multi-machine idle CPU benchmark was run.

No merge or deployment is part of this proof.
