'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface NavMenuItem {
  label: string;
  href: string;
  hint?: string;
  external?: boolean; // opens in a new browser tab
  badge?: number; // small red count (e.g. pending appeals)
  tone?: 'default' | 'developer';
}

export interface NavMenuProps {
  label: string;
  items: NavMenuItem[];
  badge?: number;
}

// One header dropdown. Click to open, click outside / Esc / picking a link to close.
export default function NavMenu({ label, items, badge }: NavMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();

  useEffect(() => setOpen(false), [path]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-2 px-3 py-1.5 border text-xs font-semibold tracking-wider uppercase transition-colors cursor-pointer ${
          open ? 'bg-neutral-700 border-neutral-600 text-white' : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-200'
        }`}
      >
        {label}
        {!!badge && badge > 0 && (
          <span className="px-1.5 py-0.5 bg-red-500 text-white text-[10px] font-mono font-bold rounded-full">{badge}</span>
        )}
        <svg className={`w-3 h-3 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div role="menu" className="absolute left-0 mt-2 min-w-[240px] bg-neutral-900 border border-neutral-800 shadow-2xl py-1 z-40">
          {items.map((it) => (
            <Link
              key={it.href + it.label}
              href={it.href}
              role="menuitem"
              {...(it.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onClick={() => setOpen(false)}
              className={`block px-4 py-2.5 transition-colors ${
                it.tone === 'developer' ? 'text-amber-300 hover:bg-amber-500/10' : 'text-neutral-200 hover:bg-neutral-800 hover:text-white'
              }`}
            >
              <span className="flex items-center justify-between gap-3 text-xs font-semibold tracking-wider uppercase">
                <span>
                  {it.label}
                  {it.external && <span className="text-neutral-500"> &#8599;</span>}
                </span>
                {!!it.badge && it.badge > 0 && (
                  <span className="px-1.5 py-0.5 bg-red-500 text-white text-[10px] font-mono font-bold rounded-full">{it.badge}</span>
                )}
              </span>
              {it.hint && <span className="block text-[10px] font-normal normal-case tracking-normal text-neutral-500 mt-0.5">{it.hint}</span>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
