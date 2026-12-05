CREATE TABLE games (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
 config TEXT NOT NULL, added INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0,
 hidden INTEGER NOT NULL DEFAULT 0, installed INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
 id INTEGER PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 started INTEGER NOT NULL, ended INTEGER, seen INTEGER NOT NULL
);
CREATE INDEX sessions_game ON sessions(game_id, started);
CREATE UNIQUE INDEX one_running_session ON sessions(game_id) WHERE ended IS NULL;
CREATE TABLE collections (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
CREATE TABLE collection_games (
 collection_id TEXT REFERENCES collections(id) ON DELETE CASCADE,
 game_id TEXT REFERENCES games(id) ON DELETE CASCADE, PRIMARY KEY(collection_id, game_id)
);
CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
PRAGMA user_version=1;
