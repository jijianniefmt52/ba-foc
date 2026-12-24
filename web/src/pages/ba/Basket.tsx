import { Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BasketBar, { BarAction, toneFor } from '../../components/BasketBar';
import QtyStepper from '../../components/QtyStepper';
import { Alert, Button, Card, EmptyState, ProgressBar } from '../../components/ui';
import { useBA } from '../../lib/auth';
import { useBasket } from '../../lib/basket';
import { useCatalogue } from '../../lib/catalogue';
import { aed } from '../../lib/format';

export function LocalMessage() {
  const { check } = useBasket();
  if (check.status === 'EMPTY') return null;
  const tone = { BELOW: 'info', READY: 'success', OVER: 'warning' } as const;
  return <Alert tone={tone[check.status]}>{check.message}</Alert>;
}

export default function Basket() {
  const { me } = useBA();
  const { items, setQty, remove, count, check, maxUnits } = useBasket();
  const { products } = useCatalogue();
  const nav = useNavigate();
  const bySku = useMemo(() => new Map((products ?? []).map((p) => [p.sku, p])), [products]);
  const entries = Object.entries(items);

  if (!me) return null;

  if (count === 0) {
    return (
      <div>
        <h1 className="mb-2 text-xl font-bold">My FOC basket</h1>
        <EmptyState icon={<ShoppingBag className="size-6" />} title="Your basket is empty">
          Please select at least one product.
          <div className="mt-4"><Button onClick={() => nav('/products')} disabled={!me.canStart}><Plus className="size-4" /> Add products</Button></div>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">My FOC basket</h1>
        <Link to="/products" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><Plus className="size-4" /> Add more</Link>
      </div>

      <Card className="p-0">
        <ul className="divide-y divide-line">
          {entries.map(([sku, qty]) => {
            const p = bySku.get(sku);
            const unit = p?.rrp ?? 0;
            return (
              <li key={sku} className="p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium leading-snug">{p?.name ?? sku}</p>
                    <p className="text-xs text-muted">{sku}{p ? ` · ${p.brand} · ${aed(unit)} each` : ' · no longer available'}</p>
                  </div>
                  <button onClick={() => remove(sku)} className="rounded-lg p-2 text-muted hover:bg-red-50 hover:text-danger" aria-label={`Remove ${p?.name ?? sku}`}><Trash2 className="size-4" /></button>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  {maxUnits > 1 ? <QtyStepper qty={qty} max={maxUnits} onChange={(q) => setQty(sku, q)} label={p?.name ?? sku} /> : <span className="text-sm text-muted">Qty 1</span>}
                  <p className="font-semibold tabular-nums">{aed(unit * qty)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="space-y-3">
        <div className="grid grid-cols-2 gap-y-2 text-sm">
          <span className="text-muted">Total quantity</span><span className="text-right font-semibold">{count}</span>
          <span className="text-muted">Combined RRP</span><span className="text-right font-semibold">{aed(check.total)}</span>
          <span className="text-muted">Monthly allowance</span><span className="text-right font-semibold">{aed(me.allowance)}</span>
          <span className="text-muted">Remaining allowance</span><span className="text-right font-semibold">{aed(check.remaining)}</span>
        </div>
        <ProgressBar value={check.total} max={me.allowance} tone={toneFor(check.status)} />
        <LocalMessage />
      </Card>

      <BasketBar allowance={me.allowance} action={<BarAction onClick={() => nav('/review')} disabled={count === 0 || !me.canStart}>Review</BarAction>} />
    </div>
  );
}
