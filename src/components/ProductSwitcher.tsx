import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

const PRODUCTS: Array<{
  id: string;
  code: 'P1' | 'P2' | 'P3' | 'P4' | 'P5';
  name: string;
  path?: string;
  enabled: boolean;
}> = [
  { id: 'm1_p1', code: 'P1', name: 'CRR', path: '/', enabled: true },
  { id: 'm1_p2', code: 'P2', name: 'Customer Care', path: '/', enabled: true },
  { id: 'm2_p3', code: 'P3', name: 'Audit Checker', path: '/p3', enabled: true },
  { id: 'm3_p4', code: 'P4', name: 'Inventory', path: '/p4', enabled: true },
  { id: 'm4_p5', code: 'P5', name: '', enabled: false },
];

const label = (p: { code: string; name: string }) => (p.name ? `${p.code} (${p.name})` : p.code);

interface ProductSwitcherProps {
  activeModule?: string;
  onModuleSelect?: (moduleId: string) => void;
  currentCode?: 'P1' | 'P2' | 'P3' | 'P4';
  onNavigatePath?: (path: string) => void;
}

export const ProductSwitcher: React.FC<ProductSwitcherProps> = ({
  activeModule,
  onModuleSelect,
  currentCode = 'P1',
  onNavigatePath,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const current =
    (activeModule ? PRODUCTS.find((p) => p.id === activeModule) : undefined) ||
    PRODUCTS.find((p) => p.code === currentCode) ||
    PRODUCTS[0];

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
    if (!product.enabled) return;
    setOpen(false);

    if (product.id === 'm1_p1' || product.id === 'm1_p2') {
      onModuleSelect?.(product.id);
    }

    if (product.path && window.location.pathname !== product.path) {
      if (onNavigatePath) {
        onNavigatePath(product.path);
      } else {
        window.history.pushState({}, '', product.path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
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
            const isCurrent = product.id === current.id;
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
                      ? 'text-slate-200 hover:bg-[var(--raised)] hover:text-white cursor-pointer'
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
