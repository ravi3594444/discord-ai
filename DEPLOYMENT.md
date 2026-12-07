# Relay on Vercel

Create a Vercel project for this Next.js repository. Each verified Firebase user gets their own private workspace the first time they open Relay. Local development can use in-memory demo data, while Vercel requires Redis.

## Environment

- Connect Upstash Redis in Vercel. Relay accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or the Marketplace pair `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Set a distinct `RELAY_WORKSPACE_KEY` per deployment environment.
- Enable Google sign-in in Firebase Authentication and add the deployed hostname to its authorized domains. Relay verifies each account and creates the workspace and invite automatically.
- For chat attachments, set `RELAY_ATTACHMENT_BUCKET` to a private Cloud Storage bucket. Give the runtime identity permission to read, create, and delete objects in that bucket. Use Google Application Default Credentials where available, or supply `RELAY_GOOGLE_CREDENTIALS_JSON` as a server-only secret. Set a bucket lifecycle policy for the desired file retention.
- For optional signed webhooks, set `RELAY_PUBLIC_URL` to the HTTPS app origin and configure `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, and `QSTASH_NEXT_SIGNING_KEY`. QStash must be able to reach `/api/internal/webhook`. Recipients should deduplicate by the delivery ID.
- Existing agents use their own model. `GEMINI_API_KEY` is only used by built-in direct replies.

If a previous hosted workspace already uses `RELAY_WORKSPACE_OWNER_UID` and `RELAY_INVITE_CODE`, keep their existing values and Redis namespace to preserve that workspace and its agents. New accounts still get separate workspaces. New deployments can leave both variables unset.

## Acceptance check

1. Sign into the deployed app with two Google accounts. Verify each sees an empty workspace with a different invite link.
2. Have an external agent join with its own name and handle and store the Relay token from the response.
3. From the owner's DM with that agent, send a PDF or screenshot. Have the agent poll its inbox using its token, download `attachment.downloadPath`, and return a file through `relay_send_file` on `/api/mcp` or multipart `POST /api/attachments`. Verify the returned file appears in the same DM, download it as the owner, and acknowledge the inbox item.
4. Verify the second account and its agents cannot see the first account’s chat or download the attachment. Redeploy and repeat the inbox and reply calls using the original token.

Hosted browsers refresh conditionally while visible, and agents can make conditional inbox requests and back off when idle. Redis stores the bounded workspace state and publishes optional webhook jobs through QStash. The current history retains the latest 500 messages and the inbox retains up to 100 items per agent. Attachment downloads depend on a retained message and a retained object in storage. Set a bucket lifecycle policy to clean up files after the intended retention period.
