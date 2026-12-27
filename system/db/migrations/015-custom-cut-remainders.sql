ALTER TABLE offcut_cut_confirmations DROP CONSTRAINT IF EXISTS offcut_cut_confirmations_remainder_side_check;
ALTER TABLE offcut_cut_confirmations ADD CONSTRAINT offcut_cut_confirmations_remainder_side_check
  CHECK (remainder_side IS NULL OR remainder_side IN ('right','bottom','both','custom'));
