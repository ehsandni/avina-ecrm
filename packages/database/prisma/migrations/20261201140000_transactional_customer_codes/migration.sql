BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE customers IN ACCESS EXCLUSIVE MODE;

-- Renumber existing dossiers once, keeping the original chronological ordering.
ALTER TABLE customers DISABLE TRIGGER customer_code;
DROP INDEX "customers_customerCode_key";
WITH ranked AS (
  SELECT id, (4000000 + row_number() OVER (ORDER BY "createdAt", id))::text AS code
  FROM customers
)
UPDATE customers AS c SET "customerCode" = ranked.code
FROM ranked WHERE c.id = ranked.id AND c."customerCode" IS DISTINCT FROM ranked.code;
CREATE UNIQUE INDEX "customers_customerCode_key" ON customers ("customerCode");

CREATE TABLE customer_code_counter (
  id integer PRIMARY KEY CHECK (id = 1),
  last_number integer NOT NULL CHECK (last_number BETWEEN 4000000 AND 4999999)
);
INSERT INTO customer_code_counter (id, last_number)
SELECT 1, coalesce(max("customerCode")::integer, 4000000) FROM customers;

CREATE OR REPLACE FUNCTION assign_customer_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_assigned integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."customerCode" IS NOT NULL THEN RAISE EXCEPTION 'Customer code must be generated'; END IF;
    SELECT last_number INTO STRICT last_assigned FROM customer_code_counter WHERE id = 1 FOR UPDATE;
    -- Earlier rows in the same multi-row INSERT are visible before its AFTER triggers run.
    SELECT greatest(last_assigned, max("customerCode")::integer) INTO last_assigned FROM customers;
    IF last_assigned >= 4999999 THEN RAISE EXCEPTION 'Customer code range exhausted'; END IF;
    NEW."customerCode" := (last_assigned + 1)::text;
  ELSIF NEW."customerCode" IS DISTINCT FROM OLD."customerCode" THEN
    RAISE EXCEPTION 'Customer code is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION record_customer_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE customer_code_counter SET last_number = NEW."customerCode"::integer
  WHERE id = 1 AND last_number < NEW."customerCode"::integer;
  RETURN NULL;
END $$;
CREATE TRIGGER customer_code_inserted AFTER INSERT ON customers
FOR EACH ROW EXECUTE FUNCTION record_customer_code();
ALTER TABLE customers ENABLE TRIGGER customer_code;
DROP SEQUENCE customer_code_seq;
COMMIT;
