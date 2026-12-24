import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useBasket, type LocalStatus } from '../lib/basket';
import { aed } from '../lib/format';
import { ProgressBar } from './ui';

export function toneFor(status: LocalStatus | string | undefined) {
  if (status === 'OVER_BLOCK' || status === 'UNAVAILABLE') return 'danger' as const;
  if (status === 'OVER' || status === 'OVER_REVIEW') return 'warning' as const;
  if (status === 'READY') return 'success' as const;
  return 'primary' as const;
}

/** Sticky summary above the bottom navigation. The progress bar is based on the official allowance only. */
export default function BasketBar({ allowance, action }: { allowance: number; action: ReactNode }) {
  const { check, count } = useBasket();
  return (
    <div className="fixed inset-x-0 bottom-16 z-30 border-t border-line bg-white/95 backdrop-blur safe-bottom">
      <div className="mx-auto max-w-2xl space-y-2 px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">{count} item{count === 1 ? '' : 's'} · Allowance {aed(allowance)}</p>
            <p key={check.total} className="animate-pop text-lg font-bold">{aed(check.total)}</p>
          </div>
          {action}
        </div>
        <ProgressBar value={check.total} max={allowance} tone={toneFor(check.status)} />
      </div>
    </div>
  );
}

export function BarAction({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 font-semibold text-white disabled:bg-primary/40">
      {children} <ArrowRight className="size-4" />
    </button>
  );
}
