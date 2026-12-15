-- Run once in the Supabase SQL editor before enabling agent connectors.
CREATE TABLE IF NOT EXISTS public.agent_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  can_read BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_connectors_user ON public.agent_connectors(user_id);
ALTER TABLE public.agent_connectors ENABLE ROW LEVEL SECURITY;
-- Keys are managed only by authenticated server routes, never the browser's
-- Supabase client. No public/anon/authenticated policies or grants are needed.
REVOKE ALL ON public.agent_connectors FROM anon, authenticated;
