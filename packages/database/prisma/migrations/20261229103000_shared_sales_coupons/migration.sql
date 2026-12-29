CREATE TABLE sales_coupon_limits (
  seller uuid PRIMARY KEY REFERENCES iam_users(id),
  monthly bigint NOT NULL CHECK (monthly >= 0),
  automatic bigint NOT NULL CHECK (automatic BETWEEN 0 AND monthly),
  editor uuid NOT NULL REFERENCES iam_users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sales_coupons (
  code varchar(32) PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{4,32}$'),
  seller uuid NOT NULL REFERENCES iam_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('AMOUNT','PERCENT')),
  value bigint NOT NULL CHECK (value > 0),
  ceiling bigint NOT NULL CHECK (ceiling > 0),
  minimum bigint NOT NULL CHECK (minimum >= 0),
  service text NOT NULL CHECK (service IN ('ALL','TOUR','FLIGHT','HOTEL')),
  uses integer NOT NULL CHECK (uses > 0),
  per_customer integer NOT NULL CHECK (per_customer BETWEEN 1 AND uses),
  approved_by uuid REFERENCES iam_users(id),
  disabled_by uuid REFERENCES iam_users(id),
  disabled_at timestamptz
);
CREATE INDEX sales_coupons_seller ON sales_coupons(seller, created_at);
CREATE TABLE sales_coupon_orders (
  site text NOT NULL CHECK (site IN ('nss','ghestiroo','jahan-bastan')),
  branch uuid NOT NULL REFERENCES branches(id),
  external_id text NOT NULL,
  code varchar(32) NOT NULL REFERENCES sales_coupons(code),
  customer text NOT NULL,
  gross bigint NOT NULL,
  discount bigint NOT NULL CHECK (discount > 0 AND discount < gross),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  contract_id uuid UNIQUE REFERENCES sales_contracts(id),
  paid_at timestamptz,
  released_at timestamptz,
  PRIMARY KEY (site,branch,external_id)
);
CREATE INDEX sales_coupon_orders_code ON sales_coupon_orders(code, customer);

CREATE VIEW sales_coupon_activity AS
SELECT o.site,o.branch,o.external_id,o.code,o.customer,o.gross,o.discount,o.reserved_at,o.contract_id,
       coalesce(o.paid_at,receipt.confirmed) paid_at,c.contract_number,c.customer_name_snapshot
FROM sales_coupon_orders o
LEFT JOIN sales_contracts c ON c.id=o.contract_id
LEFT JOIN LATERAL (
 SELECT min(p.finance_confirmed_at) confirmed FROM sales_contract_payment_entries p
 WHERE p.contract_id=o.contract_id AND p.status='FINANCE_CONFIRMED' AND p.amount>0 AND p.currency_code='IRR'
) receipt ON true
WHERE o.released_at IS NULL AND (c.status IS DISTINCT FROM 'CANCELLED' OR o.paid_at IS NOT NULL OR receipt.confirmed IS NOT NULL);
