DO $migration$
BEGIN
    IF to_regclass('jp_attempt') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = to_regclass('jp_attempt') AND conname = 'uq_attempt_user_ex'
    ) THEN
        LOCK TABLE jp_attempt IN ACCESS EXCLUSIVE MODE;
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = to_regclass('jp_attempt') AND conname = 'uq_attempt_user_ex'
        ) THEN
            DELETE FROM jp_attempt
            WHERE id IN (
                SELECT id FROM (
                    SELECT id, row_number() OVER (
                        PARTITION BY user_id, course, lesson, section ORDER BY created_at DESC, id DESC
                    ) AS position FROM jp_attempt
                ) AS ranked WHERE position > 1
            );

            ALTER TABLE jp_attempt ADD CONSTRAINT uq_attempt_user_ex UNIQUE (user_id, course, lesson, section);
        END IF;
    END IF;

    IF to_regclass('jp_key') IS NOT NULL THEN
        UPDATE jp_key
        SET items = replace(items, '{込む|ごむ}', '{込む|こむ}')
        WHERE course = 'honsatsu' AND lesson = '32' AND section = 26 AND items LIKE '%{込む|ごむ}%';
    END IF;
END
$migration$@@
