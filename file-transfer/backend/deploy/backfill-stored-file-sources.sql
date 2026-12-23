BEGIN;

ALTER TABLE stored_files ADD COLUMN IF NOT EXISTS source_feature varchar(32);

-- Preview the same classification used by the UPDATE. NULL needs manual review.
CREATE TEMP TABLE stored_file_source_backfill ON COMMIT DROP AS
SELECT id, CASE
    WHEN object_key LIKE 'console/%' THEN 'MY_CONSOLE'
    WHEN retention_minutes = 0 AND file_name ~ '^hdn-console__(code|poll)__.*[.]txt$' THEN 'MY_CONSOLE'
    WHEN retention_minutes = 0 THEN NULL
    -- Older Console uploads could expire. A filename alone is ambiguous.
    WHEN kind = 'KEEP' AND file_name ~ '^hdn-console__(code|poll)__.*[.]txt$' THEN NULL
    WHEN kind = 'TEMP' THEN 'DEVICE_TRANSFER'
    WHEN kind = 'KEEP' THEN 'MY_FILE'
END AS source_feature
FROM stored_files
WHERE source_feature IS NULL;

SELECT source_feature, count(*) AS file_count
FROM stored_file_source_backfill
GROUP BY source_feature;

SELECT f.id, f.kind, f.retention_minutes
FROM stored_files AS f
JOIN stored_file_source_backfill AS classified ON classified.id = f.id
WHERE classified.source_feature IS NULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM stored_file_source_backfill WHERE source_feature IS NULL) THEN
        RAISE EXCEPTION 'Unclassified stored files found. Review untagged rows with zero retention or legacy Console filenames before enabling source filters.';
    END IF;
END $$;

UPDATE stored_files AS f
SET source_feature = classified.source_feature
FROM stored_file_source_backfill AS classified
WHERE f.id = classified.id AND f.source_feature IS NULL;

COMMIT;
