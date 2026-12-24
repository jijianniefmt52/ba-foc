import type { PricedLine } from '../../../shared/types';
import { aed } from '../lib/format';

export default function LinesList({ lines }: { lines: PricedLine[] }) {
  return (
    <ul className="divide-y divide-line">
      {lines.map((l) => (
        <li key={l.sku} className="flex items-start justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium leading-snug">{l.name}</p>
            <p className="text-xs text-muted">{l.sku} · {l.brand} · {aed(l.unitRrp)} × {l.qty}</p>
          </div>
          <p className="shrink-0 text-sm font-semibold tabular-nums">{aed(l.lineTotal)}</p>
        </li>
      ))}
    </ul>
  );
}
