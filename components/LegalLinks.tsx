import Link from 'next/link';
import { cn } from '@/lib/utils';

export function LegalLinks({
  current,
  className,
}: {
  current?: 'privacy' | 'terms';
  className?: string;
}) {
  const linkClass = 'rounded-sm hover:text-[var(--ax-text-primary)] hover:underline underline-offset-4 aria-[current=page]:font-semibold aria-[current=page]:text-[var(--ax-text-primary)]';

  return (
    <nav aria-label="Legal" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      <Link href="/privacy" aria-current={current === 'privacy' ? 'page' : undefined} className={linkClass}>
        Privacy Policy
      </Link>
      <Link href="/terms" aria-current={current === 'terms' ? 'page' : undefined} className={linkClass}>
        Terms of Service
      </Link>
    </nav>
  );
}
