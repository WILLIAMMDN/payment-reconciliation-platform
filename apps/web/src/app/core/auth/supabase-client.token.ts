import { InjectionToken, inject } from '@angular/core';
import { SupabaseClient, createClient } from '@supabase/supabase-js';

import { APP_CONFIG } from '../config/app-config.token';

/**
 * Sole boundary between the app and the `@supabase/supabase-js` client. Code
 * outside `core/auth/` must never import `@supabase/supabase-js` directly —
 * it goes through `AuthSessionService` instead.
 *
 * Resolves to `null` when Supabase is unconfigured (development), so the
 * rest of the auth boundary can treat "no project configured" as a normal,
 * non-throwing state rather than a crash.
 *
 * Only `supabaseUrl` + the publishable/anon key are ever used here. The
 * secret/service-role key must never reach the browser.
 */
export const SUPABASE_CLIENT = new InjectionToken<SupabaseClient | null>('SUPABASE_CLIENT', {
  providedIn: 'root',
  factory: (): SupabaseClient | null => {
    const config = inject(APP_CONFIG);
    if (!config.supabaseUrl || !config.supabasePublishableKey) {
      return null;
    }

    return createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Browser OAuth returns a grant in the URL. Let Supabase consume it
        // before protected-route guards decide whether the user is signed in.
        detectSessionInUrl: true,
      },
    });
  },
});
