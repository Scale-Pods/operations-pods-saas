import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye } from 'lucide-react';

interface P2InfoPopoverProps {
  id: string;
  activeId: string | null;
  onToggle: (id: string | null) => void;
  description: string;
  label: string;
}

const POPOVER_WIDTH = 256; // w-64

export const P2InfoPopover: React.FC<P2InfoPopoverProps> = ({
  id,
  activeId,
  onToggle,
  description,
  label,
}) => {
  const isOpen = activeId === id;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!isOpen || !buttonRef.current) return;

    const updatePosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const minLeft = window.innerWidth >= 1024 ? 252 : 12;
      const maxLeft = Math.max(minLeft, window.innerWidth - POPOVER_WIDTH - 12);

      let left = rect.right - POPOVER_WIDTH;
      if (left < minLeft) {
        left = Math.max(minLeft, rect.left);
      }
      left = Math.min(left, maxLeft);

      setCoords({
        top: rect.bottom + 6,
        left,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      onToggle(null);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, onToggle]);

  return (
    <div className="relative inline-flex items-center">
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle(isOpen ? null : id);
        }}
        aria-label={`More info about ${label}`}
        aria-expanded={isOpen}
        className="p-0.5 rounded text-slate-400 hover:text-white transition-colors focus:outline-none focus:ring-1 focus:ring-cyan-400"
      >
        <Eye className="w-3.5 h-3.5" />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={label}
            style={{ top: coords.top, left: coords.left, width: POPOVER_WIDTH }}
            className="fixed p-3 rounded-xl border border-white/15 bg-slate-900/95 backdrop-blur-md shadow-xl text-xs text-slate-200 leading-relaxed z-[9999]"
          >
            {description}
          </div>,
          document.body
        )}
    </div>
  );
};
