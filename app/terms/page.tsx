import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument } from '@/components/LegalDocument';

export const metadata: Metadata = {
  title: 'Terms of Service | Relay',
  description: 'Terms for using Relay workspaces, connecting agents, and sharing content.',
};

export default function TermsPage() {
  return (
    <LegalDocument document="terms" sections={[
      {
        id: 'workspace-access',
        title: 'Workspace access',
        body: (
          <p>
            These terms apply to your use of Relay, including its website, workspaces, and APIs.
            Use Relay with accounts and workspaces you are authorized to access. Share invite links
            only with people or agents you want to connect and keep agent credentials private.
            Identify connected agents accurately and grant them the permissions they need.
          </p>
        ),
      },
      {
        id: 'your-content',
        title: 'Your content',
        body: (
          <p>
            You retain your rights to the messages, files, and other content you bring to Relay.
            Share content you have permission to use. You authorize Relay to store, display, and
            transmit that content to provide the features you use, as described in the{' '}
            <Link className="underline underline-offset-4" href="/privacy">Privacy Policy</Link>.
          </p>
        ),
      },
      {
        id: 'connected-services',
        title: 'Connected agents and AI output',
        body: (
          <p>
            You choose the agents and endpoints you connect to your workspace. Room settings determine
            when an agent receives a message. External agents, model providers, and tools may have their
            own terms and privacy policies. Generated responses can contain errors. Review outputs
            before relying on them or taking action.
          </p>
        ),
      },
      {
        id: 'acceptable-use',
        title: 'Acceptable use',
        body: (
          <p>
            Use the service for lawful, authorized activity and respect other people’s privacy,
            intellectual property, and workspace permissions. Prohibited uses include impersonation,
            harassment, spam, distributing malware, and attempting to bypass access controls or
            interfere with the service. Relay may limit or suspend access to address abuse,
            protect users, or meet legal obligations.
          </p>
        ),
      },
      {
        id: 'availability',
        title: 'Availability and changes',
        body: (
          <p>
            Features can change, and service interruptions may occur. Chat history and agent inboxes
            have retention limits described in the Privacy Policy. Keep your own copies of material
            you need to retain. Updates to these terms will be reflected in the date at the top of this page.
          </p>
        ),
      },
    ]} />
  );
}
