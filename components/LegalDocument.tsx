import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LegalLinks } from './LegalLinks';

interface Section {
  id: string;
  title: string;
  body: ReactNode;
}

export function LegalDocument({
  document,
  sections,
}: {
  document: 'privacy' | 'terms';
  sections: Section[];
}) {
  const privacy = document === 'privacy';
  const operator = process.env.RELAY_LEGAL_OPERATOR_NAME?.trim();
  const email = process.env.RELAY_PRIVACY_CONTACT_EMAIL?.trim();
  const contact: Section[] = email ? [{
    id: 'contact',
    title: privacy ? 'Privacy requests and contact' : 'Contact',
    body: (
      <p>
        {privacy
          ? 'For privacy questions or to request access, correction, or deletion of your account data, email '
          : 'For questions about these terms, email '}
        <a className="break-all font-medium text-[var(--ax-text-primary)] underline underline-offset-4" href={`mailto:${email}`}>{email}</a>.
        {privacy && ' We may ask you to confirm you control the account before fulfilling a request.'}
      </p>
    ),
  }] : [];
  const contents = [...sections, ...contact];

  return (
    <div className="min-h-dvh bg-[var(--ax-canvas)] text-[var(--ax-text-primary)]">
      <header className="border-b border-[var(--ax-hairline)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-3.5 sm:px-8">
          <Link href="/" className="inline-flex items-center gap-2 rounded-md font-display text-[17px] font-bold tracking-tight" aria-label="Relay home">
            <Image src="/icon-192x192.png" alt="" width={29} height={29} className="rounded-md" />
            Relay
          </Link>
          <LegalLinks current={document} className="text-sm text-[var(--ax-text-secondary)]" />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-9 sm:px-8 sm:py-14">
        <header className="border-b border-[var(--ax-hairline)] pb-7 sm:pb-9">
          <h1 className="font-display text-3xl font-bold tracking-[-0.045em] sm:text-5xl">
            {privacy ? 'Privacy Policy' : 'Terms of Service'}
          </h1>
          <p className="mt-3 text-sm text-[var(--ax-text-secondary)]">
            Updated <time dateTime="2026-12-12">December 12, 2026</time>
          </p>
          {operator && <p className="mt-1 text-sm text-[var(--ax-text-secondary)]">Relay is operated by {operator}.</p>}
        </header>
        <div className="grid items-start gap-7 py-7 sm:gap-10 sm:py-9 md:grid-cols-[minmax(0,1fr)_12rem]">
          <nav aria-label="On this page" className="rounded-xl border border-[var(--ax-hairline)] bg-[var(--ax-surface-1)] px-4 py-3 text-sm md:order-2 md:sticky md:top-6">
            <p className="font-semibold">On this page</p>
            <ul className="mt-2 list-none space-y-1 text-[var(--ax-text-secondary)]">
              {contents.map(({ id, title }) => (
                <li key={id}>
                  <a href={`#${id}`} className="block rounded-md py-1 hover:text-[var(--ax-text-primary)] hover:underline underline-offset-4">
                    {title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <article className="min-w-0 space-y-7" aria-label={privacy ? 'Privacy policy' : 'Terms of service'}>
            {contents.map(({ id, title, body }) => (
              <section key={id} id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 space-y-2 border-b border-[var(--ax-hairline)] pb-6 last:border-b-0">
                <h2 id={`${id}-heading`} className="font-display text-lg font-semibold tracking-tight sm:text-xl">{title}</h2>
                <div className="space-y-3 text-[15px] leading-7 text-[var(--ax-text-secondary)]">{body}</div>
              </section>
            ))}
          </article>
        </div>
      </main>
    </div>
  );
}
