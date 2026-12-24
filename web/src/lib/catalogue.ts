import { useEffect, useState } from 'react';
import type { CatalogueProduct } from '../../../shared/types';
import { flowOk } from './api';

export interface IndexedProduct extends CatalogueProduct {
  hay: string;
}

let cache: IndexedProduct[] | null = null;
const listeners = new Set<(p: IndexedProduct[]) => void>();

/** The product list arrives with the login response and is searched on the phone (no call per keystroke). */
export function setCatalogue(products: CatalogueProduct[]) {
  cache = products.map((p) => ({ ...p, hay: `${p.sku} ${p.barcode} ${p.name} ${p.brand}`.toLowerCase() }));
  listeners.forEach((l) => l(cache!));
}

export function resetCatalogue() {
  cache = null;
}

export function useCatalogue() {
  const [products, setProducts] = useState<IndexedProduct[] | null>(cache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listeners.add(setProducts);
    if (cache) setProducts(cache);
    return () => { listeners.delete(setProducts); };
  }, []);
  const retry = () => {
    setError(null);
    flowOk<{ ok: boolean; products?: CatalogueProduct[] }>('me', { includeProducts: true })
      .then((r) => setCatalogue(r.products ?? []))
      .catch((e) => setError(e.message));
  };
  return { products, error, retry };
}

export function searchProducts(list: IndexedProduct[], query: string, brand: string): IndexedProduct[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return list.filter((p) => (!brand || p.brand === brand) && terms.every((t) => p.hay.includes(t)));
}
