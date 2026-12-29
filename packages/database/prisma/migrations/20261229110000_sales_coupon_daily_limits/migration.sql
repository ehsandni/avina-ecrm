CREATE TABLE sales_coupon_daily_limits (
  seller uuid NOT NULL REFERENCES iam_users(id),
  business_day date NOT NULL,
  daily_limit bigint NOT NULL CHECK (daily_limit BETWEEN 300000001 AND 9000000000000000),
  editor uuid NOT NULL REFERENCES iam_users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller, business_day),
  CHECK (editor <> seller)
);
