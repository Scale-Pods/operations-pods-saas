// Server-only Supabase credentials. They come from .env and are never sent to the browser.
export function supabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw new Error(
      'The server is missing SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY. Add them to .env and restart the app.'
    );
  }
  return { url, key };
}
