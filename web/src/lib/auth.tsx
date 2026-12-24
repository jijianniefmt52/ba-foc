import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CatalogueProduct, MeResponse } from '../../../shared/types';
import { ApiError, flowOk, session } from './api';
import { resetCatalogue, setCatalogue } from './catalogue';

interface BAAuth {
  me: MeResponse | null | undefined; // undefined = loading
  refresh: () => Promise<MeResponse | null>;
  login: (mobile: string, pin: string) => Promise<void>;
  logout: () => void;
}
const BACtx = createContext<BAAuth>(null as never);

type MeResult = { ok: boolean; me: MeResponse; products?: CatalogueProduct[]; token?: string };

export function BAAuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null | undefined>(session.get() ? undefined : null);

  const refresh = useCallback(async () => {
    if (!session.get()) {
      setMe(null);
      return null;
    }
    try {
      const r = await flowOk<MeResult>('me');
      setMe(r.me);
      return r.me;
    } catch (e) {
      // A network hiccup must not log the BA out; only an expired/invalid session does.
      if (e instanceof ApiError && e.status === 401) setMe(null);
      return null;
    }
  }, []);

  // Restore an existing session after a page reload.
  useEffect(() => {
    if (session.get()) {
      flowOk<MeResult>('me', { includeProducts: true })
        .then((r) => {
          if (r.products) setCatalogue(r.products);
          setMe(r.me);
        })
        .catch(() => setMe(null));
    }
    const onUnauth = () => setMe(null);
    window.addEventListener('myfoc:unauthorized', onUnauth);
    return () => window.removeEventListener('myfoc:unauthorized', onUnauth);
  }, []);

  const login = useCallback(async (mobile: string, pin: string) => {
    session.clear();
    const r = await flowOk<MeResult>('login', { mobile, pin });
    session.set(r.token!);
    setCatalogue(r.products ?? []);
    setMe(r.me);
  }, []);

  const logout = useCallback(() => {
    session.clear();
    sessionStorage.removeItem('myfoc.basket');
    resetCatalogue();
    setMe(null);
  }, []);

  return <BACtx.Provider value={{ me, refresh, login, logout }}>{children}</BACtx.Provider>;
}

export const useBA = () => useContext(BACtx);
