import React from 'react';
import { Menu, Sun, Moon, HelpCircle, Sparkles } from 'lucide-react';
import type { Theme } from '../lib/theme';

interface NavbarProps {
  title: string;
  subtitle: string;
  theme: Theme;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onOpenHelp: () => void;
  onRunPrediction: () => void;
  isPredicting: boolean;
  canPredict: boolean;
  showRunPrediction?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  title,
  subtitle,
  theme,
  onToggleTheme,
  onToggleSidebar,
  onOpenHelp,
  onRunPrediction,
  isPredicting,
  canPredict,
  showRunPrediction = true
}) => (
  <header className="sticky top-0 z-30 h-16 px-4 lg:px-8 flex items-center justify-between gap-3 bg-[var(--surface)] border-b border-[var(--line)]">
    <div className="flex items-center gap-3 min-w-0">
      <button type="button" onClick={onToggleSidebar} aria-label="Open navigation" className="btn-ghost p-2 lg:hidden">
        <Menu className="w-5 h-5" />
      </button>
      <div className="min-w-0">
        <h1 className="text-base font-semibold text-white leading-tight truncate">{title}</h1>
        <p className="helper-text truncate hidden sm:block">{subtitle}</p>
      </div>
    </div>

    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        className="btn-secondary w-9 h-9"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
      <button type="button" onClick={onOpenHelp} aria-label="Help" title="Help" className="btn-secondary w-9 h-9">
        <HelpCircle className="w-4 h-4" />
      </button>
      {showRunPrediction && (
        <button
          type="button"
          onClick={onRunPrediction}
          disabled={isPredicting || !canPredict}
          title={canPredict ? 'Recalculate reorder predictions from your order history' : 'Sync order data first'}
          className="glass-btn-primary h-9 px-3.5 rounded-lg text-sm flex items-center gap-2"
        >
          <Sparkles className={`w-4 h-4 ${isPredicting ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{isPredicting ? 'Predicting…' : 'Run prediction'}</span>
        </button>
      )}
    </div>
  </header>
);
