CREATE TABLE reservation_hotel_rate_import_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "branchId" uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
 "cityId" uuid NOT NULL REFERENCES master_cities(id) ON DELETE RESTRICT,
 "actorId" uuid NOT NULL REFERENCES iam_users(id) ON DELETE RESTRICT,
 "fileName" varchar(255) NOT NULL,
 sha256 char(64) NOT NULL,
 content bytea NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT hotel_rate_import_file_size CHECK (octet_length(content) BETWEEN 1 AND 5242880)
);
CREATE INDEX hotel_rate_import_file_latest ON reservation_hotel_rate_import_files ("branchId", "cityId", "createdAt" DESC);
