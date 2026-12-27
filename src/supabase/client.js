import { createClient } from '@supabase/supabase-js';
import { auth } from '../firebase/client';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(url && publishableKey);
export const supabase = supabaseConfigured
  ? createClient(url, publishableKey, {
      accessToken: async () => {
        const user = auth?.currentUser;
        return user ? user.getIdToken() : null;
      },
    })
  : null;
