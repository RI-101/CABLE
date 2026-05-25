-- Add equipment_recovered to tickets (for disconnection tickets where field employee logs recovered STB/equipment)
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS equipment_recovered TEXT[] DEFAULT NULL;
