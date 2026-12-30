-- Preserve the approved allocation separately from direct posted costs.
ALTER TABLE workshop_cost_approvals
  ADD COLUMN allocated_overhead_piasters BIGINT CHECK (allocated_overhead_piasters >= 0),
  ADD COLUMN shipping_cost_piasters BIGINT CHECK (shipping_cost_piasters >= 0);
