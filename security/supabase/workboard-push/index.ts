// Edge entrypoint for notices that arrive while the board is closed. The platform JWT
// check is replaced by Firebase ID-token verification inside the service.
// Shares secrets and the request budget with workboard-messaging.
import { cert, initializeApp, deleteApp } from 'npm:firebase-admin@14.5.0/app';
import { getAuth } from 'npm:firebase-admin@14.5.0/auth';
import { getDatabase } from 'npm:firebase-admin@14.5.0/database';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { createBoardPushRuntime } from '../../board-push-runtime.mjs';
import { createCachedTokenVerifier } from '../../messaging-token-cache.mjs';

Deno.serve(createBoardPushRuntime({
  getEnv: (name: string) => Deno.env.get(name),
  cert, initializeApp, deleteApp, getDatabase,
  getAuth: (app: Parameters<typeof getAuth>[0]) => createCachedTokenVerifier(getAuth(app)),
  createSupabase: (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
}));
