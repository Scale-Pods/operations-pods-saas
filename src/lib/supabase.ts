import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL_KEY = 'crr_supabase_url';
const SUPABASE_ANON_KEY = 'crr_supabase_anon_key';

export const getStoredSupabaseConfig = () => {
  return {
    url: localStorage.getItem(SUPABASE_URL_KEY) || import.meta.env.VITE_SUPABASE_URL || '',
    anonKey: localStorage.getItem(SUPABASE_ANON_KEY) || import.meta.env.VITE_SUPABASE_ANON_KEY || ''
  };
};

export const saveSupabaseConfig = (url: string, anonKey: string) => {
  if (url) localStorage.setItem(SUPABASE_URL_KEY, url);
  if (anonKey) localStorage.setItem(SUPABASE_ANON_KEY, anonKey);
};

let clientInstance: ReturnType<typeof createClient> | null = null;

export const getSupabaseClient = () => {
  const { url, anonKey } = getStoredSupabaseConfig();
  if (!url || !anonKey) return null;
  
  if (!clientInstance) {
    try {
      clientInstance = createClient(url, anonKey);
    } catch (e) {
      console.warn('Failed to initialize Supabase client:', e);
      return null;
    }
  }
  return clientInstance;
};
