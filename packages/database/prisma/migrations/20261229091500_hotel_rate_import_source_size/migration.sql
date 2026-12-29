ALTER TABLE reservation_hotel_rate_import_files DROP CONSTRAINT hotel_rate_import_file_size;
ALTER TABLE reservation_hotel_rate_import_files ADD CONSTRAINT hotel_rate_import_file_size CHECK (octet_length(content) BETWEEN 1 AND 15728640);
