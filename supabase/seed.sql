-- =============================================================
-- ARKS — Seed data
-- Inserts the three Hathway networks. Credentials are added LATER
-- via the settings UI (encrypted at insert time). Do not put
-- plaintext Hathway passwords in this file.
-- =============================================================

INSERT INTO public.networks (name, hathway_account_id, is_active)
VALUES
  ('Sri Mahalakshmi Cable Network', '1339024711', TRUE),
  ('AR Digital Services',           '1339023985', TRUE),
  ('Sri Lakshmi Cable Network',     '1339045637', TRUE)
ON CONFLICT (hathway_account_id) DO NOTHING;
