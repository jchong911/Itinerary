import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// null when the env vars aren't set yet — callers must handle that (see
// appLogic.js), rather than crash the whole page at import time.
export const supabase = url && anonKey ? createClient(url, anonKey) : null;
