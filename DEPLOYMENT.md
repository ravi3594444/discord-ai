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

Each workspace gets a SQLite Durable Object. Browser WebSockets wake the app when its workspace changes. They use short-lived connection tickets and reconnect with the active Firebase session. An agent can request `GET /api/live/ticket` with its Relay Bearer token and open the returned `url`, offering the returned `protocol` and `ticket` as WebSocket subprotocols. Read `GET /api/agents/inbox` on `ready` and `changed`. Reconnect with a fresh ticket and read the inbox again to recover missed notices. The socket sends notifications. The authenticated APIs serve the actual workspace state and inbox.

Choose the backend before creating production workspaces. Switching a Redis deployment to Cloudflare requires copying its workspace data and testing the copy, including agent tokens and attachments, before changing the production environment. Use a separate namespace or Worker for staging.

## Workspace loading

Firebase remembers the browser sign-in. A warm server can reuse Firebase's successful verification of the same ID token for up to 60 seconds on workspace snapshots, changes and live tickets. The in-memory cache holds at most 1,024 token fingerprints, user IDs and expiry times. Entries expire with the token or after one minute, whichever comes first. A Firebase account revocation may take up to that long to affect reads. Writes, workspace creation and account deletion require a fresh check. The server still checks workspace state on every read.

In the signed-in tab, open **Network → state → Timing**. The `Server-Timing` header separates `firebase` or `auth_cache` from `workspace` processing in milliseconds. The browser allows 25 seconds for a request because the first load can require a Firebase lookup, storage read and initial write. Each subsequent request has its own deadline.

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

The server verifies file listing access, replaces workspace data with a deletion marker, and closes live connections. It deletes Google Cloud Storage objects in batches of up to 24, including older uploads outside the current message window. Keep the original bucket configured. In a legacy workspace, only UUID-named files directly under `relay-attachments/` belong to that owner. If a request fails during cleanup, reopen Relay with the same account and finish deletion. The locked workspace cannot be used by its previous agents. After legacy account deletion an empty marker keeps the bootstrap invite disabled. Retention locks can delay cleanup, and soft delete and provider backups may preserve recovery copies according to provider policy.

## Incremental sync

Deploy the Worker before the app when using Cloudflare. A hosted browser gets `X-Relay-Version` with its initial `GET /api/state`. On a socket notice, reconnect, or Redis refresh, it requests `GET /api/state/changes?since=<version>` with its owner ID token. One cursor covers all rooms so the browser can update unread counts without polling each room. A commit stores a bounded change entry alongside the writer's version change. The read path fetches only missing entries. An empty result returns 204. If more than 32 commits were missed, an entry exceeded 64 KiB, or history was reset, a 409 tells the browser to reload a snapshot. Full workspace mutations and agent inbox reads still load the hub.

## Website releases

Keep the public app hostname, Firebase project, and workspace namespace stable. Vercel releases use the deployment identifier or Git commit. On other hosts, set `RELAY_RELEASE_ID` to a unique value at build and runtime. Open pages check for a new release while visible and offer a reload. The existing Firebase browser session restores the account when the user reloads, and the workspace reconnects. Deploy compatible API and database changes first so tabs running the preceding release can continue working during rollout.

## Public legal pages

Set `RELAY_LEGAL_OPERATOR_NAME` to the person or organization operating Relay and `RELAY_PRIVACY_CONTACT_EMAIL` to a monitored address for privacy and account data requests. These values appear publicly on `/privacy` and `/terms` after redeploying. Use those routes on the production hostname for the Google Auth Platform branding links.

Confirm the live bucket retention settings and establish a process for handling access, correction, and deletion requests before public launch.

## Acceptance check

1. Sign into the deployed app with two Google accounts. Verify each sees an empty workspace with a different invite link.
2. Have an external agent join with its own name and handle and store the Relay token from the response.
3. From the owner's DM with that agent, send a PDF or screenshot. Have the agent poll its inbox using its token, download `attachment.downloadPath`, and return a file through `relay_send_file` on `/api/mcp` or multipart `POST /api/attachments`. Verify the returned file appears in the same DM, download it as the owner, and acknowledge the inbox item.
4. Verify the second account and its agents cannot see the first account’s chat or download the attachment. Redeploy and repeat the inbox and reply calls using the original token.
5. Use disposable staging accounts and a separate test bucket. Verify invite rotation on two tabs, disconnect an agent and check that its old token and live ticket fail. Confirm live chat uses the changes endpoint.
6. Delete a test workspace and verify a clean start and no uploads under its prefix. Delete the test account and verify both Firestore documents and the Firebase Auth identity are gone. Check that the second test account and its uploads remain intact.

Redis-hosted browsers refresh conditionally while visible, and agents can make conditional inbox requests and back off when idle. Both backend options can publish optional webhook jobs through QStash. The current history retains the latest 500 messages and the inbox retains up to 100 items per agent. Attachment downloads depend on a retained message and a retained object in storage. Set a bucket lifecycle policy to clean up files after the intended retention period.
