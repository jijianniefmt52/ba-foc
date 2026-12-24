import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCatalogue } from './catalogue';
import { aed } from './format';

type Items = Record<string, number>;
const KEY = 'myfoc.basket'; // product codes and quantities only – no personal data

export type LocalStatus = 'EMPTY' | 'BELOW' | 'READY' | 'OVER';

/**
 * On-device basket check against the OFFICIAL allowance only. Whether an over-allowance basket can be
 * submitted is decided by the server (Office Script) on the Review page – the limit is not in this app.
 */
export interface LocalCheck {
  status: LocalStatus;
  message: string;
  total: number;
  qty: number;
  remaining: number;
}

interface BasketCtx {
  items: Items;
  count: number;
  add: (sku: string) => void;
  setQty: (sku: string, qty: number) => void;
  remove: (sku: string) => void;
  clear: () => void;
  check: LocalCheck;
  maxUnits: number;
}

const Ctx = createContext<BasketCtx>(null as never);

function readStored(): Items {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export function BasketProvider({ children, maxUnits, allowance }: { children: ReactNode; maxUnits: number; allowance: number }) {
  const [items, setItems] = useState<Items>(readStored);
  const { products } = useCatalogue();

  useEffect(() => {
    sessionStorage.setItem(KEY, JSON.stringify(items));
  }, [items]);

  const check = useMemo<LocalCheck>(() => {
    const price = new Map((products ?? []).map((p) => [p.sku, p.rrp]));
    let total = 0;
    let qty = 0;
    for (const [sku, q] of Object.entries(items)) {
      total += (price.get(sku) ?? 0) * q;
      qty += q;
    }
    const remaining = Math.max(0, allowance - total);
    if (qty === 0) return { status: 'EMPTY', message: 'Please select at least one product to continue.', total, qty, remaining };
    if (total < allowance) return { status: 'BELOW', message: `You have ${aed(remaining)} of unused FOC allowance. You may continue or submit your request.`, total, qty, remaining };
    if (total === allowance) return { status: 'READY', message: 'Your FOC request is ready to submit.', total, qty, remaining };
    return { status: 'OVER', message: 'Your selected products exceed your monthly FOC allowance. Please review your selection before submitting.', total, qty, remaining };
  }, [items, products, allowance]);

  const add = useCallback((sku: string) => setItems((s) => ({ ...s, [sku]: Math.min(maxUnits, (s[sku] ?? 0) + 1) })), [maxUnits]);
  const setQty = useCallback((sku: string, qty: number) =>
    setItems((s) => {
      const n = { ...s };
      if (qty <= 0) delete n[sku];
      else n[sku] = Math.min(maxUnits, qty);
      return n;
    }), [maxUnits]);
  const remove = useCallback((sku: string) => setItems((s) => {
    const n = { ...s };
    delete n[sku];
    return n;
  }), []);
  const clear = useCallback(() => setItems({}), []);

  return <Ctx.Provider value={{ items, count: check.qty, add, setQty, remove, clear, check, maxUnits }}>{children}</Ctx.Provider>;
}

export const useBasket = () => useContext(Ctx);
