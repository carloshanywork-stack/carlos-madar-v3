-- A confirmed rectangular cut can leave two disjoint reusable pieces.
ALTER TABLE offcut_cut_confirmations DROP CONSTRAINT IF EXISTS offcut_cut_confirmations_remainder_side_check;
ALTER TABLE offcut_cut_confirmations ADD CONSTRAINT offcut_cut_confirmations_remainder_side_check
  CHECK (remainder_side IS NULL OR remainder_side IN ('right','bottom','both'));
CREATE TABLE IF NOT EXISTS offcut_cut_remainders (
  confirmation_id UUID NOT NULL REFERENCES offcut_cut_confirmations(id),
  offcut_id UUID NOT NULL UNIQUE REFERENCES offcuts(id),
  position INTEGER NOT NULL CHECK (position>0),
  PRIMARY KEY (confirmation_id,position)
);
