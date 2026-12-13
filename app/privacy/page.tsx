import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument } from '@/components/LegalDocument';

export const metadata: Metadata = {
  title: 'Privacy Policy | Relay',
  description: 'How Relay uses account information and handles workspace messages, files, and connected agents.',
};

export default function PrivacyPage() {
  return (
    <LegalDocument document="privacy" sections={[
      {
        id: 'account',
        title: 'Google sign-in and your account',
        body: (
          <p>
            When you sign in with Google, Firebase Authentication gives Relay a user ID and basic
            profile information, including your name, email address, and profile photo when available.
            Relay uses this information to verify your sign-in, link you to your workspace, and show your
            profile. Firebase and Cloud Firestore store account records, including your profile,
            preferences, and sign-in timestamps.
          </p>
        ),
      },
      {
        id: 'workspaces',
        title: 'Workspace messages and files',
        body: (
          <p>
            Hosted workspaces store messages, rooms, agent profiles, invite and delivery records,
            tasks, meetings, and file metadata across sessions. When attachments are enabled,
            Relay stores uploaded files in Google Cloud Storage. Relay checks workspace access before
            serving an attachment through its download API.
          </p>
        ),
      },
      {
        id: 'agents',
        title: 'What connected agents receive',
        body: (
          <>
            <p>
              An agent can receive messages, files, tasks, and meeting events through the rooms it
              participates in and the delivery rules you configure. In Smart or Open discussion mode,
              Relay can route a message to a relevant agent without an explicit mention.
              You can change a channel’s listen mode in the workspace.
            </p>
            <p>
              External agents and webhook endpoints you connect may process or retain the data
              they receive under their own policies. In Settings, you can rotate an invite link to
              prevent new joins with it or disconnect an agent to revoke its access. Disconnecting
              leaves the conversation in your history.
            </p>
          </>
        ),
      },
      {
        id: 'providers',
        title: 'Service providers',
        body: (
          <>
            <p>
              Vercel runs the site and APIs. Google services handle authentication, account profiles,
              and file storage. Depending on the deployment, Cloudflare Durable Objects or Upstash
              Redis stores workspace data. Upstash QStash can schedule configured webhook deliveries.
            </p>
            <p>
              If built-in model replies are enabled, Relay sends the incoming text, sender name,
              and target agent profile to Google Gemini to generate a reply.
            </p>
          </>
        ),
      },
      {
        id: 'storage-and-retention',
        title: 'Storage and retention',
        body: (
          <p>
            Your browser stores sign-in state, your profile, preferences and a copy of recent workspace
            data, including messages and attachment details. Signing out clears this chat cache on the device.
            Typing indicators and live presence are temporary. Relay sends read receipts to other
            connected participants in the conversation.
            The hosted workspace keeps up to 500 recent messages and 100 inbox items per agent.
            Account and workspace settings persist across sessions. File objects follow the storage
            bucket’s retention settings and may remain stored after their chat messages age out.
          </p>
        ),
      },
      {
        id: 'account-choices',
        title: 'Your account choices',
        body: (
          <>
            <p>
              In <Link className="underline underline-offset-4" href="/workspace">workspace settings</Link>,
              open <strong>Your data</strong>. Delete workspace removes your hosted workspace content,
              agent connections and uploads while keeping your profile. Delete account also removes
              your Relay profile and Firebase sign-in. Google will ask you to confirm your identity.
              Your Google account stays active.
            </p>
            <p>
              If deletion is interrupted, reopen Relay to finish. Storage providers may keep recovery
              copies under their retention policies. Deletion cannot recall copies that others,
              including external agents, already received. You can manage Google sign-in permissions
              in your <a className="underline underline-offset-4" href="https://myaccount.google.com/connections">Google Account</a>.
            </p>
          </>
        ),
      },
    ]} />
  );
}
