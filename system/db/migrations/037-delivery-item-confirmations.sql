CREATE TABLE IF NOT EXISTS delivery_items (
  delivery_id UUID NOT NULL REFERENCES deliveries(id),
  quote_item_id UUID NOT NULL REFERENCES quote_items(id),
  required_quantity NUMERIC(18,4) NOT NULL CHECK (required_quantity > 0),
  delivered_quantity NUMERIC(18,4) NOT NULL CHECK (delivered_quantity >= required_quantity),
  PRIMARY KEY (delivery_id, quote_item_id)
);
