-- A content-addressed file can be uploaded under different names.
-- Keep the requested name on the transfer for idempotent retries.
ALTER TABLE file_transfers ADD COLUMN requested_display_name TEXT;
UPDATE file_transfers t SET requested_display_name=f.display_name
FROM files f WHERE f.id=t.file_id AND t.direction='upload';
