import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { completeIgConnect, formatIgError, IgApiError } from '../../lib/igApi';

interface P2InstagramCallbackProps {
  onDone: () => void;
}

export const P2InstagramCallback: React.FC<P2InstagramCallbackProps> = ({ onDone }) => {
  const ranRef = useRef(false);
  const [status, setStatus] = useState<'loading' | 'confirm_replace' | 'error' | 'success'>('loading');
  const [message, setMessage] = useState('Completing Instagram connection...');
  const [pendingCreds, setPendingCreds] = useState<{
    code: string;
    state: string;
    existingUsername?: string;
    newUsername?: string;
  } | null>(null);

  const runComplete = async (code: string, state: string, replaceExisting: boolean) => {
    setStatus('loading');
    setMessage('Completing Instagram connection...');
    try {
      await completeIgConnect(code, state, replaceExisting);
      setStatus('success');
      setMessage('Instagram connected! Returning to Channel Integrations...');
      setTimeout(() => onDone(), 900);
    } catch (err) {
      if (err instanceof IgApiError && err.code === 'confirm_replace') {
        setPendingCreds({
          code,
          state,
          existingUsername: err.existingUsername,
          newUsername: err.newUsername,
        });
        setStatus('confirm_replace');
        setMessage(err.message);
        return;
      }
      setStatus('error');
      setMessage(formatIgError(err));
    }
  };

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code') || '';
    const state = params.get('state') || '';
    const error = params.get('error') || '';

    window.history.replaceState({}, '', window.location.pathname);

    if (error === 'access_denied') {
      setStatus('error');
      setMessage(formatIgError(new IgApiError('', 'cancelled', 400)));
      return;
    }

    if (error) {
      setStatus('error');
      setMessage(params.get('error_description') || formatIgError(new IgApiError('', 'unknown', 400)));
      return;
    }

    if (!code || !state) {
      setStatus('error');
      setMessage(formatIgError(new IgApiError('', 'invalid_state', 400)));
      return;
    }

    runComplete(code, state, false);
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4 text-white">
      <div className="max-w-md w-full liquid-glass-card rounded-2xl border border-white/10 p-6 space-y-4">
        {status === 'loading' && (
          <div className="flex items-center gap-3 text-slate-200">
            <Loader2 className="w-5 h-5 animate-spin text-pink-400 shrink-0" />
            <p className="text-sm font-medium">{message}</p>
          </div>
        )}

        {status === 'success' && (
          <div className="flex items-center gap-3 text-emerald-300">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <p className="text-sm font-medium">{message}</p>
          </div>
        )}

        {status === 'confirm_replace' && pendingCreds && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 text-amber-300">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-white">Replace connected Instagram account?</h2>
                <p className="text-sm text-slate-300">{message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onDone}
                className="px-3 py-1.5 text-sm rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => runComplete(pendingCreds.code, pendingCreds.state, true)}
                className="px-3 py-1.5 text-sm rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white font-semibold"
              >
                Replace &amp; Delete History
              </button>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 text-rose-300">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-white">Instagram connection failed</h2>
                <p className="text-sm text-slate-300">{message}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onDone}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white"
              >
                Back to Channel Integrations
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
