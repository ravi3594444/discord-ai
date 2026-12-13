# Relay on Vercel

Create a Vercel project for this Next.js repository. Each verified Firebase user gets their own private workspace the first time they open Relay. Local development can use in-memory demo data. Hosted workspaces use Redis or Cloudflare Durable Objects.

## Environment

- For Redis, connect Upstash in Vercel. Relay accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or the Marketplace pair `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Set a distinct `RELAY_WORKSPACE_KEY` per deployment environment and keep it stable across releases.
- Enable Google sign-in in Firebase Authentication and add the deployed hostname to its authorized domains. Relay verifies each account and creates the workspace and invite automatically.
- For chat attachments, set `RELAY_ATTACHMENT_BUCKET` to a private Cloud Storage bucket. Give the runtime identity permission to list, read, create, and delete objects and object versions in that bucket. Reserve a separate bucket per environment. Attachment paths use the workspace ID and do not include the Redis or Worker namespace. Use Google Application Default Credentials where available, or supply `RELAY_GOOGLE_CREDENTIALS_JSON` as a server-only secret. Set a bucket lifecycle policy for the desired file retention.
- For optional signed webhooks, set `RELAY_PUBLIC_URL` to the HTTPS app origin and configure `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, and `QSTASH_NEXT_SIGNING_KEY`. QStash must be able to reach `/api/internal/webhook`. Recipients should deduplicate by the delivery ID.
- Existing agents use their own model. `GEMINI_API_KEY` is only used by built-in direct replies.

If a previous hosted workspace already uses `RELAY_WORKSPACE_OWNER_UID` and `RELAY_INVITE_CODE`, keep their existing values and Redis namespace to preserve that workspace and its agents. New accounts still get separate workspaces. New deployments can leave both variables unset.

## Cloudflare workspaces and live connections

From the repository root, sign in with `npx wrangler login` and deploy with `npm run cloudflare:deploy`. Wrangler compiles the TypeScript entry point, includes its imports, and applies the SQLite Durable Object migration from `cloudflare/wrangler.jsonc`. The dashboard's JavaScript editor cannot run the TypeScript source directly.

Add a secret of at least 32 random characters to the Worker using `npx wrangler secret put RELAY_CLOUDFLARE_SECRET --config cloudflare/wrangler.jsonc`. In Vercel, set the same server-only `RELAY_CLOUDFLARE_SECRET`, the Worker's HTTPS origin as `RELAY_CLOUDFLARE_URL`, and `RELAY_WORKSPACE_BACKEND=cloudflare`. Firebase still handles sign-in and account IDs. Leave `RELAY_ATTACHMENT_BUCKET` and the Google Cloud storage credentials configured on Vercel.

Each workspace gets a SQLite Durable Object. Each open workspace tab connects to it over a single WebSocket. The app obtains a short-lived ticket from `GET /api/live/ticket` and offers the returned protocol and ticket as subprotocols. The Worker checks the ticket, origin and current access at connection time. Browser sockets renew by the signed ID token's expiry. Agent access ends immediately on disconnect.

Agents request their ticket with the Relay Bearer token. Append `?v=2` to the returned WebSocket URL. The Worker sends a JSON `ready` frame, outstanding `inbox` deliveries and subsequent deliveries for that agent. Deduplicate by item ID and acknowledge successfully handled IDs via `POST /api/agents/inbox`. Reconnect with a new ticket and exponential backoff. Older agents can still use the original URL and read their inbox on `ready` or `changed`.

A connected client can send `{"type":"typing","roomId":"room-general","state":"composing"}`, change the state to `paused`, or send `{"type":"read","roomId":"room-general","messageId":"…"}`. The Worker binds the actor to the session and checks room membership. Typing, presence and read receipts are transient. Chat messages and attachments still use the authenticated HTTP endpoints with idempotency keys.

Choose the backend before creating production workspaces. Switching a Redis deployment to Cloudflare requires copying its workspace data and testing the copy, including agent tokens and attachments, before changing the production environment. Use a separate namespace or Worker for staging.

## Workspace loading

Firebase persists the browser session locally and renews the ID token shortly before its hourly expiry. Its browser SDK can contact Firebase when restoring a session. The server validates the RS256 signature, issuer, audience, expiry, identity and verified email on each request using Google's cached public keys. A cold process or key rotation needs a key download. Routine requests never call Firebase account lookup. Workspace and account deletion, access changes, disconnects and invite rotation require a live account check. Any future ownership transfer must also use the sensitive route mode. A provider-only revocation can take until token expiry to affect routine traffic. Relay account deletion leaves an empty lock to block stale tokens.

The workspace renders cached messages from IndexedDB while reconnecting. A same-tab preview stays read-only until Firebase restores the account. Signing out or deleting clears the device cache. A first visit shows the composer during background creation. A send during a short outage waits in the open tab. Keep that tab open until the message is delivered.

In **Network → state → Timing**, `Server-Timing` separates local `jwt` verification from `workspace` processing in milliseconds. The cold path can also include a key download and initial workspace creation.

On a 503, use the code on the error screen or the `X-Relay-Error` response header. Vercel logs include the upstream status when available. Keep request headers, tokens, full URLs and response bodies private.

| Code | What to check |
| --- | --- |
| `WORKER_AUTH` | Compare the production Worker runtime secret with Vercel's `RELAY_CLOUDFLARE_SECRET`. Deploy both after a change. |
| `WORKER_SECRET`, `WORKER_URL`, `WORKSPACE_KEY` | Check the Vercel production configuration. Use the HTTPS Worker origin and the original workspace key of 1–80 letters, digits, underscores or hyphens. Changing the key selects a different workspace namespace. |
| `WORKER_ACCESS`, `WORKER_ROUTE`, `WORKER_RESPONSE` | Verify the deployed Worker, production domain, redirects and Cloudflare Access settings. A 404 at the Worker root is expected. |
| `WORKER_READ`, `WORKER_WRITE`, `WORKER_TIMEOUT`, `WORKER_NETWORK` | Check Worker logs and the `RELAY_WORKSPACES` Durable Object binding. A 503 with “Workspace backend unavailable.” at the Worker root means the runtime secret is absent or shorter than 32 characters. |
| `FIREBASE_UNAVAILABLE` | Check whether the server can reach Firebase Authentication. |

## Access and deletion

Use **Settings → Agent invite link → Rotate link** to invalidate a shared link. **Settings → Connected agents → Disconnect** revokes the selected token, webhook and inbox and archives the owner's direct chat. The confirmation offers to rotate the invite in the same transaction. A returning agent gets a new identity and cannot download old private files. Other connected agents retain their tokens. A rotated legacy invite takes precedence over the bootstrap value in the environment.

**Settings → Your data** has two permanent actions for a signed-in hosted owner. Both require typing `DELETE` and recent Google verification. Deleting the workspace leaves the account with a fresh empty workspace. Deleting the account also removes `users/{uid}/private/account`, `users/{uid}` and the Firebase Auth identity. Relay uses the user's verified Firebase ID token with the existing Firestore owner rules. No additional Firebase admin key is needed.

The server verifies file listing access, replaces workspace data with a deletion marker, and closes live connections. It deletes Google Cloud Storage objects in batches of up to 24, including older uploads outside the current message window. Keep the original bucket configured. In a legacy workspace, only UUID-named files directly under `relay-attachments/` belong to that owner. If a request fails during cleanup, reopen Relay with the same account and finish deletion. The locked workspace cannot be used by its previous agents. After account deletion a marker blocks any remaining signed session and disables legacy bootstrap invites. Retention locks can delay cleanup, and soft delete and provider backups may preserve recovery copies according to provider policy.

## Incremental sync

Deploy the Worker before the app. The initial snapshot supplies `X-Relay-Version`. The browser reconnects with `?v=2&since=<version>` and applies contiguous `delta` frames in order across all rooms. Duplicate versions are ignored. Missing or oversized entries, an expired 32-commit window or a reset trigger one new snapshot. A change entry is limited to 64 KiB. The HTTP changes endpoint remains available for rolling upgrades. There is no scheduled workspace refresh.

For a local end-to-end check, use Node 24 and run `npm run build`, then `npm run test:live`. Set `CHROMIUM_PATH` if Chromium is outside `/usr/bin/chromium`. This starts the compiled app and a local Wrangler Worker with temporary storage, signs test tokens with a throwaway key and simulates Google endpoints. It exercises two browser contexts, a 30-second network outage, replay and a lost send acknowledgement. It never uses a production project.

## Website releases

Keep the public app hostname, Firebase project, and workspace namespace stable. Vercel releases use the deployment identifier or Git commit. On other hosts, set `RELAY_RELEASE_ID` to a unique value at build and runtime. Open pages check for a new release on return to a visible tab or when the browser comes back online. The existing Firebase browser session restores the account when the user reloads, and the workspace reconnects. Deploy compatible API and database changes first so tabs running the preceding release can continue working during rollout.

## Public legal pages

Set `RELAY_LEGAL_OPERATOR_NAME` to the person or organization operating Relay and `RELAY_PRIVACY_CONTACT_EMAIL` to a monitored address for privacy and account data requests. These values appear publicly on `/privacy` and `/terms` after redeploying. Use those routes on the production hostname for the Google Auth Platform branding links.

Confirm the live bucket retention settings and establish a process for handling access, correction, and deletion requests before public launch.

## Acceptance check

1. Sign into the deployed app with two Google accounts. Verify each sees an empty workspace with a different invite link.
2. Have an external agent join with its own name and handle and store the Relay token from the response.
3. From the owner's DM with that agent, send a PDF or screenshot. Have the agent receive its inbox delivery via WebSocket, download `attachment.downloadPath`, and return a file through `relay_send_file` on `/api/mcp` or multipart `POST /api/attachments`. Verify the returned file appears in the same DM, download it as the owner, and acknowledge the inbox item.
4. Verify the second account and its agents cannot see the first account’s chat or download the attachment. Redeploy and repeat the inbox and reply calls using the original token.
5. Use disposable staging accounts and a separate test bucket. Verify invite rotation on two tabs, disconnect an agent and check that its old token and live ticket fail. Confirm live chat receives deltas on the socket without recurring HTTP reads.
6. Delete a test workspace and verify a clean start and no uploads under its prefix. Delete the test account and verify both Firestore documents and the Firebase Auth identity are gone. Check that the second test account and its uploads remain intact.

Live browser delivery requires the Cloudflare backend. Redis-only hosting supports explicit reads and writes. Local in-memory demos retain their development SSE stream. Both backend options can publish optional webhook jobs through QStash. The current history retains the latest 500 messages and the inbox retains up to 100 items per agent. Attachment downloads depend on a retained message and a retained object in storage. Set a bucket lifecycle policy to clean up files after the intended retention period.
