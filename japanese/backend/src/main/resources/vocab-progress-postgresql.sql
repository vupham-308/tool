CREATE TABLE IF NOT EXISTS jp_vocab_progress (
    user_id uuid NOT NULL,
    lesson_id integer NOT NULL,
    revision bigint NOT NULL,
    schema_version integer NOT NULL,
    state jsonb NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    PRIMARY KEY (user_id, lesson_id)
)@@
