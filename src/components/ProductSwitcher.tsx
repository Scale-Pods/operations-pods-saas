import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

// P1 (CRR) and P3 (Audit Checker) are active; P2, P4, P5 are not built yet
const PRODUCTS: Array<{
  code: 'P1' | 'P2' | 'P3' | 'P4' | 'P5';
  name: string;
  path?: string;
  enabled: boolean;
}> = [
  { code: 'P1', name: 'CRR', path: '/', enabled: true },
  { code: 'P2', name: '', enabled: false },
  { code: 'P3', name: 'Audit Checker', path: '/p3', enabled: true },
  { code: 'P4', name: '', enabled: false },
  { code: 'P5', name: '', enabled: false }
];

const label = (p: { code: string; name: string }) => (p.name ? `${p.code} (${p.name})` : p.code);

interface ProductSwitcherProps {
  currentCode?: 'P1' | 'P3';
  onNavigatePath?: (path: string) => void;
}

export const ProductSwitcher: React.FC<ProductSwitcherProps> = ({
  currentCode = 'P1',
  onNavigatePath
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = PRODUCTS.find((p) => p.code === currentCode) || PRODUCTS[0];

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const rowClass = 'w-full flex items-center gap-2 px-2 py-2 rounded-lg text-[13px] text-left';

  const handleSelect = (product: (typeof PRODUCTS)[number]) => {
    if (!product.enabled || !product.path) return;
    setOpen(false);
    if (onNavigatePath) {
      onNavigatePath(product.path);
    } else if (window.location.pathname !== product.path) {
      window.history.pushState({}, '', product.path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div ref={ref} className="relative px-3 pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="crr-products"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-left"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-[11px] text-slate-400 leading-tight">Product</span>
          <span className="block text-sm font-semibold text-white truncate">{label(current)}</span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          id="crr-products"
          aria-label="All products"
          className="absolute left-3 right-3 top-full mt-1 z-30 p-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] shadow-xl max-h-[60vh] overflow-y-auto"
        >
          {PRODUCTS.map((product) => {
            const isCurrent = product.code === current.code;
            return (
              <li key={product.code}>
                <button
                  type="button"
                  disabled={!product.enabled}
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => handleSelect(product)}
                  className={`${rowClass} ${
                    isCurrent
                      ? 'bg-indigo-500/15 text-cyan-300 font-medium'
                      : product.enabled
                        ? 'text-slate-200 hover:bg-[var(--raised)]'
                        : 'text-slate-500 cursor-default'
                  }`}
                >
                  <span className="flex-1">{label(product)}</span>
                  {isCurrent ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : !product.enabled ? (
                    <span className="text-[10px] uppercase tracking-wider">Soon</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
