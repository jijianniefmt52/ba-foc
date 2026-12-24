import { History, Home, ShoppingBag, Sparkles, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useBasket } from '../lib/basket';
import { cx, Logo } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/products', label: 'Products', icon: Sparkles },
  { to: '/basket', label: 'My FOC', icon: ShoppingBag },
  { to: '/history', label: 'History', icon: History },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

export default function BALayout({ children }: { children: ReactNode }) {
  const { count } = useBasket();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-2.5 px-4">
          <Logo size={26} />
          <div className="leading-tight">
            <p className="text-[15px] font-bold text-primary">BA Monthly FOC</p>
            <p className="text-[11px] text-muted">Forever Makeup Trading LLC</p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-40 pt-4">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white safe-bottom" aria-label="Main">
        <ul className="mx-auto grid max-w-2xl grid-cols-5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) => cx('relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-primary' : 'text-muted hover:text-ink')}
              >
                <Icon className="size-[22px]" aria-hidden />
                {label}
                {to === '/basket' && count > 0 && (
                  <span key={count} className="animate-pop absolute right-[22%] top-2 min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-bold leading-5 text-white" aria-label={`${count} items`}>
                    {count}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
