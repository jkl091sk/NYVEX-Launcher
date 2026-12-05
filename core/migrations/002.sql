CREATE TABLE launch_attempts (
 id INTEGER PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 started INTEGER NOT NULL, profile TEXT, status TEXT NOT NULL
);
CREATE INDEX launch_attempts_game ON launch_attempts(game_id, id);
PRAGMA user_version=2;
