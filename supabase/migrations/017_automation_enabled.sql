-- Toggle to enable/disable the automation worker per network.
-- When false, activation tickets route to pack manager instead of the job queue.
ALTER TABLE public.networks
  ADD COLUMN IF NOT EXISTS automation_enabled BOOLEAN NOT NULL DEFAULT true;
