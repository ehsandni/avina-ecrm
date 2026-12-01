-- Run against the disposable three-row customer-codes fixture after both migrations.
DO $$
DECLARE codes text[];
BEGIN
  SELECT array_agg("customerCode"::text ORDER BY "createdAt",id) INTO codes FROM customers;
  IF codes IS DISTINCT FROM ARRAY['4000001','4000002','4000003'] THEN RAISE EXCEPTION 'Unexpected renumbering'; END IF;
  BEGIN
    INSERT INTO customers(id,name) VALUES ('rollback','rollback');
    RAISE EXCEPTION 'rollback fixture' USING ERRCODE='Z0001';
  EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
  END;
  INSERT INTO customers(id,name) VALUES ('a','duplicate') ON CONFLICT(id) DO NOTHING;
  INSERT INTO customers(id,name) VALUES ('m1','new'),('m2','new');
  IF (SELECT "customerCode" FROM customers WHERE id='m1') <> '4000004'
     OR (SELECT "customerCode" FROM customers WHERE id='m2') <> '4000005' THEN
    RAISE EXCEPTION 'Rollback, ignored duplicate or batch consumed an extra code';
  END IF;
  DELETE FROM customers WHERE id='m2';
  INSERT INTO customers(id,name) VALUES ('m3','new');
  IF (SELECT "customerCode" FROM customers WHERE id='m3') <> '4000006' THEN
    RAISE EXCEPTION 'Reused a previously issued code';
  END IF;
END $$;
