// Edge entrypoint for the site-admin board: daily usage, month-end head counts, and
// removal of a company whose contract ended. The platform JWT check is replaced by
// Firebase ID-token verification plus the siteAdmins list inside the service.
// Shares secrets and the request budget with workboard-messaging.
import { cert, initializeApp, deleteApp } from 'npm:firebase-admin@14.5.0/app';
import { getAuth } from 'npm:firebase-admin@14.5.0/auth';
import { getDatabase } from 'npm:firebase-admin@14.5.0/database';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { createBoardSiteRuntime } from '../../board-site-runtime.mjs';
import { createCachedTokenVerifier } from '../../messaging-token-cache.mjs';

Deno.serve(createBoardSiteRuntime({
  getEnv: (name: string) => Deno.env.get(name),
  cert, initializeApp, deleteApp, getDatabase, getAuth,
  createVerifier: createCachedTokenVerifier,
  createSupabase: (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
}));
