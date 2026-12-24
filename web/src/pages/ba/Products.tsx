import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Check, Plus, ScanLine, Search, X } from 'lucide-react';
import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import BasketBar, { BarAction } from '../../components/BasketBar';
import QtyStepper from '../../components/QtyStepper';
import Scanner, { scannerSupported } from '../../components/Scanner';
import { Alert, Button, cx, EmptyState, Skeleton } from '../../components/ui';
import { useBA } from '../../lib/auth';
import { useBasket } from '../../lib/basket';
import { searchProducts, useCatalogue } from '../../lib/catalogue';
import { aed } from '../../lib/format';

export default function Products() {
  const { me } = useBA();
  const { products, error, retry } = useCatalogue();
  const { items, add, setQty, maxUnits } = useBasket();
  const nav = useNavigate();
  const [query, setQuery] = useState('');
  const [brand, setBrand] = useState('');
  const [scan, setScan] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const deferred = useDeferredValue(query);

  const brands = useMemo(() => [...new Set((products ?? []).map((p) => p.brand))].sort(), [products]);
  const results = useMemo(() => (products ? searchProducts(products, deferred, brand) : []), [products, deferred, brand]);

  const listRef = useRef<HTMLDivElement>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    setMargin(listRef.current?.offsetTop ?? 0);
  }, [products, error]);
  const virtualizer = useWindowVirtualizer({ count: results.length, estimateSize: () => 92, overscan: 8, scrollMargin: margin });

  const onAdd = (sku: string) => {
    add(sku);
    setFlash(sku);
    setTimeout(() => setFlash((f) => (f === sku ? null : f)), 900);
  };

  const onCode = useCallback((code: string) => {
    setScan(false);
    setQuery(code);
    setBrand('');
  }, []);

  if (!me) return null;
  if (!me.canStart) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Products</h1>
        <Alert tone="info">{me.startBlockedReason}</Alert>
        <Button variant="secondary" onClick={() => nav('/')}>Back to dashboard</Button>
      </div>
    );
  }

  return (
    <div>
      <div className="sticky top-14 z-20 -mx-4 space-y-2 bg-canvas px-4 pb-3 pt-1">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, SKU, barcode or brand"
              aria-label="Search products"
              className="w-full rounded-xl border border-line bg-white py-2.5 pl-10 pr-9 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted" aria-label="Clear search"><X className="size-4" /></button>
            )}
          </div>
          {scannerSupported() && (
            <button onClick={() => setScan(true)} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-primary" aria-label="Scan barcode">
              <ScanLine className="size-5" />
            </button>
          )}
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Brand filter">
          {['', ...brands].map((b) => (
            <button
              key={b || 'all'}
              role="tab"
              aria-selected={brand === b}
              onClick={() => setBrand(b)}
              className={cx('shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium', brand === b ? 'border-primary bg-primary text-white' : 'border-line bg-white text-ink')}
            >
              {b || 'All brands'}
            </button>
          ))}
        </div>
        {products && <p className="text-xs text-muted">{results.length.toLocaleString()} product{results.length === 1 ? '' : 's'}</p>}
      </div>

      {error && <Alert tone="danger" className="mb-3">{error} <button className="font-semibold underline" onClick={retry}>Retry</button></Alert>}
      {!products && !error && (
        <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20" />)}</div>
      )}
      {products && results.length === 0 && <EmptyState icon={<Search className="size-6" />} title="No products found">Try another name, SKU or barcode.</EmptyState>}

      <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const p = results[v.index];
          const qty = items[p.sku] ?? 0;
          return (
            <div key={p.sku} data-index={v.index} ref={virtualizer.measureElement} className="absolute inset-x-0 pb-2" style={{ transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}>
              <div className={cx('flex items-center gap-3 rounded-2xl border bg-white p-3 transition-colors', flash === p.sku ? 'border-success bg-green-50' : 'border-line')}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium leading-snug">{p.name}</p>
                  <p className="mt-0.5 text-xs text-muted">{p.sku} · {p.brand}</p>
                  <p className="mt-1 text-[15px] font-bold text-primary">{aed(p.rrp)}</p>
                </div>
                {qty > 0 ? (
                  maxUnits > 1 ? <QtyStepper qty={qty} max={maxUnits} onChange={(q) => setQty(p.sku, q)} label={p.name} />
                    : <button onClick={() => setQty(p.sku, 0)} className="flex min-h-10 items-center gap-1 rounded-xl bg-green-50 px-3 text-sm font-semibold text-success"><Check className="size-4" /> Added</button>
                ) : (
                  <button onClick={() => onAdd(p.sku)} className="flex min-h-10 items-center gap-1 rounded-xl bg-primary px-3.5 text-sm font-semibold text-white" aria-label={`Add ${p.name}`}>
                    <Plus className="size-4" /> Add
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Scanner open={scan} onClose={() => setScan(false)} onCode={onCode} />
      <BasketBar allowance={me.allowance} action={<BarAction onClick={() => nav('/basket')}>View basket</BarAction>} />
    </div>
  );
}
