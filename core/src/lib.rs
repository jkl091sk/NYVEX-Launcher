pub mod backup;
pub mod discovery;
pub mod launch_history;
pub mod tracking;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Invalid input: {0}")]
    Invalid(&'static str),
    #[error("Database operation failed")]
    Database(#[from] rusqlite::Error),
    #[error("File operation failed")]
    Io(#[from] std::io::Error),
    #[error("Data serialization failed")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Launch {
    Executable {
        path: String,
        directory: Option<String>,
        args: Vec<String>,
    },
    Steam {
        app_id: u32,
    },
    Epic {
        app: String,
    },
}

impl Launch {
    pub fn uri(&self) -> Option<String> {
        match self {
            Self::Steam { app_id } => Some(format!("steam://rungameid/{app_id}")),
            Self::Epic { app } => Some(format!(
                "com.epicgames.launcher://apps/{app}?action=launch&silent=true"
            )),
            Self::Executable { .. } => None,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Config {
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub profiles: Vec<launch_history::LaunchProfile>,
    pub launch: Launch,
    pub directory: Option<String>,
    pub process: Option<String>,
    pub description: String,
    pub tags: Vec<String>,
    pub cover: Option<String>,
    pub background: Option<String>,
    pub size: Option<u64>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Game {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub config: Config,
    pub installed: bool,
    pub favorite: bool,
    pub hidden: bool,
    pub added: i64,
    pub seconds: i64,
    pub last_played: Option<i64>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Manual {
    pub name: String,
    pub path: String,
    pub directory: Option<String>,
    pub args: Vec<String>,
    pub process: Option<String>,
    pub description: String,
    pub tags: Vec<String>,
}

impl Manual {
    pub fn game(self) -> Result<Game> {
        let exe = std::fs::canonicalize(&self.path)?;
        if !exe.is_file()
            || !exe
                .extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.eq_ignore_ascii_case("exe"))
        {
            return Err(Error::Invalid("executable"));
        }
        if self.name.trim().is_empty()
            || self.name.chars().count() > 160
            || self.args.len() > 64
            || self
                .args
                .iter()
                .any(|value| value.len() > 8192 || value.contains('\0'))
            || self.description.len() > 16_384
            || self.tags.len() > 32
            || self.tags.iter().any(|value| value.len() > 128)
        {
            return Err(Error::Invalid("game fields"));
        }
        if let Some(process) = &self.process {
            if process.len() > 255
                || !process.to_ascii_lowercase().ends_with(".exe")
                || process.contains(['/', '\\', ':', '\0'])
            {
                return Err(Error::Invalid("process name"));
            }
        }
        let directory = self
            .directory
            .as_ref()
            .map(std::fs::canonicalize)
            .transpose()?;
        if directory.as_ref().is_some_and(|value| !value.is_dir()) {
            return Err(Error::Invalid("working directory"));
        }
        let fallback = exe.parent().map(|p| p.to_string_lossy().into_owned());
        Ok(Game {
            id: uuid::Uuid::new_v4().to_string(),
            name: self.name.trim().into(),
            platform: "Standalone".into(),
            installed: true,
            favorite: false,
            hidden: false,
            added: now(),
            seconds: 0,
            last_played: None,
            config: Config {
                profiles: Vec::new(),
                pinned: false,
                notes: String::new(),
                launch: Launch::Executable {
                    path: exe.to_string_lossy().into_owned(),
                    directory: directory
                        .map(|p| p.to_string_lossy().into_owned())
                        .or_else(|| fallback.clone()),
                    args: self.args,
                },
                directory: fallback,
                process: self.process,
                description: self.description,
                tags: self.tags,
                cover: None,
                background: None,
                size: None,
            },
        })
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub language: String,
    pub theme: String,
    pub accent: String,
    pub collapsed: bool,
    pub animations: bool,
    pub close_to_tray: bool,
    pub scan_on_start: bool,
    pub steam: bool,
    pub epic: bool,
    pub online_art: bool,
    pub auto_update_check: bool,
    pub onboarded: bool,
    pub card_size: u16,
    pub startup: String,
    pub polling: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "en".into(),
            theme: "dark".into(),
            accent: "#AF2BBF".into(),
            collapsed: false,
            animations: true,
            close_to_tray: true,
            scan_on_start: false,
            steam: true,
            epic: true,
            online_art: false,
            auto_update_check: false,
            onboarded: false,
            card_size: 160,
            startup: "/".into(),
            polling: 3,
        }
    }
}

pub fn valid_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Session {
    pub game_id: String,
    pub started: i64,
    pub ended: i64,
    pub seconds: i64,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub color: String,
    pub games: Vec<String>,
}

pub struct Db(pub Connection);

impl Db {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;")?;
        let tx = conn.transaction()?;
        let version: u32 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        match version {
            0 => tx.execute_batch(include_str!("../migrations/001.sql"))?,
            1 | 2 => (),
            _ => return Err(Error::Invalid("database version")),
        }
        if version < 2 {
            tx.execute_batch(include_str!("../migrations/002.sql"))?;
        }
        tx.commit()?;
        conn.execute("UPDATE sessions SET ended=seen WHERE ended IS NULL", [])?;
        Ok(Self(conn))
    }

    pub fn games(&self) -> Result<Vec<Game>> {
        let mut stmt = self.0.prepare("SELECT g.id,g.name,g.platform,g.config,g.added,g.favorite,g.hidden,g.installed,
            COALESCE(SUM(s.ended-s.started),0),MAX(s.started) FROM games g LEFT JOIN sessions s ON s.game_id=g.id GROUP BY g.id")?;
        let mut rows = stmt.query([])?;
        let mut games = Vec::new();
        while let Some(row) = rows.next()? {
            games.push(Game {
                id: row.get(0)?,
                name: row.get(1)?,
                platform: row.get(2)?,
                config: serde_json::from_str(&row.get::<_, String>(3)?)?,
                added: row.get(4)?,
                favorite: row.get(5)?,
                hidden: row.get(6)?,
                installed: row.get(7)?,
                seconds: row.get(8)?,
                last_played: row.get(9)?,
            });
        }
        Ok(games)
    }

    pub fn game(&self, id: &str) -> Result<Game> {
        self.games()?
            .into_iter()
            .find(|g| g.id == id)
            .ok_or(Error::Invalid("unknown game"))
    }

    pub fn add_manual(&self, manual: Manual, id: Option<&str>) -> Result<Game> {
        let mut game = manual.game()?;
        if let Some(id) = id {
            let old = self.game(id)?;
            if old.platform != "Standalone" {
                return Err(Error::Invalid("manual games only"));
            }
            game.id = old.id;
            game.config.profiles = old.config.profiles;
            game.config.pinned = old.config.pinned;
            game.config.notes = old.config.notes;
            game.config.cover = old.config.cover;
            game.config.background = old.config.background;
        }
        let Launch::Executable { path, .. } = &game.config.launch else {
            unreachable!()
        };
        if self.games()?.iter().any(|g| g.id != game.id && matches!(&g.config.launch, Launch::Executable { path: other, .. } if other.eq_ignore_ascii_case(path))) {
            return Err(Error::Invalid("duplicate game"));
        }
        Self::upsert(&self.0, &game)?;
        self.game(&game.id)
    }

    pub fn scan(&mut self, discovered: &[Game], completed: &[&str]) -> Result<()> {
        let tx = self.0.transaction()?;
        for platform in completed {
            tx.execute("UPDATE games SET installed=0 WHERE platform=?1", [platform])?;
        }
        for game in discovered {
            if let Some(raw) = tx
                .query_row("SELECT config FROM games WHERE id=?1", [&game.id], |r| {
                    r.get::<_, String>(0)
                })
                .optional()?
            {
                let old: Config = serde_json::from_str(&raw)?;
                let mut updated = game.clone();
                updated.config.pinned = old.pinned;
                updated.config.notes = old.notes;
                updated.config.cover = old.cover;
                updated.config.background = old.background;
                updated.config.process = old.process.or(updated.config.process);
                Self::upsert(&tx, &updated)?;
            } else {
                Self::upsert(&tx, game)?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    fn upsert(conn: &Connection, game: &Game) -> Result<()> {
        conn.execute("INSERT INTO games(id,name,platform,config,added,installed) VALUES(?1,?2,?3,?4,?5,?6)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,config=excluded.config,installed=excluded.installed",
            params![game.id,game.name,game.platform,serde_json::to_string(&game.config)?,game.added,game.installed])?;
        Ok(())
    }

    pub fn flags(&self, id: &str, favorite: Option<bool>, hidden: Option<bool>) -> Result<()> {
        self.0.execute("UPDATE games SET favorite=COALESCE(?2,favorite),hidden=COALESCE(?3,hidden) WHERE id=?1", params![id,favorite,hidden])?;
        Ok(())
    }

    pub fn remove(&self, id: &str) -> Result<()> {
        self.0.execute(
            "DELETE FROM games WHERE id=?1 AND platform='Standalone'",
            [id],
        )?;
        Ok(())
    }

    pub fn personalize(&self, id: &str, pinned: Option<bool>, notes: Option<String>) -> Result<()> {
        let mut config = self.game(id)?.config;
        if let Some(pinned) = pinned {
            config.pinned = pinned;
        }
        if let Some(notes) = notes {
            if !valid_notes(&notes) {
                return Err(Error::Invalid("game notes"));
            }
            config.notes = notes;
        }
        self.0.execute(
            "UPDATE games SET config=?2 WHERE id=?1",
            params![id, serde_json::to_string(&config)?],
        )?;
        Ok(())
    }

    pub fn artwork(&self, id: &str, background: bool, file: Option<String>) -> Result<()> {
        let mut config = self.game(id)?.config;
        if background {
            config.background = file;
        } else {
            config.cover = file;
        }
        self.0.execute(
            "UPDATE games SET config=?2 WHERE id=?1",
            params![id, serde_json::to_string(&config)?],
        )?;
        Ok(())
    }

    pub fn settings(&self) -> Result<Settings> {
        self.0
            .query_row("SELECT value FROM settings WHERE id=1", [], |row| {
                row.get::<_, String>(0)
            })
            .optional()?
            .map(|value| serde_json::from_str(&value).map_err(Error::from))
            .unwrap_or_else(|| Ok(Settings::default()))
    }

    pub fn save_settings(&self, settings: Settings) -> Result<Settings> {
        if !matches!(settings.language.as_str(), "en" | "uk")
            || !matches!(settings.theme.as_str(), "dark" | "light" | "system")
            || !matches!(settings.startup.as_str(), "/" | "/library")
            || !(120..=240).contains(&settings.card_size)
            || !(2..=30).contains(&settings.polling)
            || !valid_color(&settings.accent)
        {
            return Err(Error::Invalid("settings"));
        }
        self.0.execute(
            "REPLACE INTO settings VALUES(1,?1)",
            [serde_json::to_string(&settings)?],
        )?;
        Ok(settings)
    }

    pub fn collections(&self) -> Result<Vec<Collection>> {
        let mut stmt = self
            .0
            .prepare("SELECT id,name,color FROM collections ORDER BY rowid")?;
        let mut members = self
            .0
            .prepare("SELECT game_id FROM collection_games WHERE collection_id=?1")?;
        let mut collections = Vec::new();
        for row in stmt.query_map([], |row| {
            Ok(Collection {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                games: vec![],
            })
        })? {
            let mut collection = row?;
            collection.games = members
                .query_map([&collection.id], |row| row.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            collections.push(collection);
        }
        Ok(collections)
    }

    pub fn save_collection(&self, id: Option<String>, name: &str, color: &str) -> Result<()> {
        if name.trim().is_empty() || name.chars().count() > 80 || !valid_color(color) {
            return Err(Error::Invalid("collection fields"));
        }
        if let Some(id) = id {
            self.0.execute(
                "UPDATE collections SET name=?2,color=?3 WHERE id=?1",
                params![id, name.trim(), color],
            )?;
        } else {
            self.0.execute(
                "INSERT INTO collections VALUES(?1,?2,?3)",
                params![uuid::Uuid::new_v4().to_string(), name.trim(), color],
            )?;
        }
        Ok(())
    }

    pub fn collection_member(&self, collection: &str, game: &str, include: bool) -> Result<()> {
        let sql = if include {
            "INSERT OR IGNORE INTO collection_games VALUES(?1,?2)"
        } else {
            "DELETE FROM collection_games WHERE collection_id=?1 AND game_id=?2"
        };
        self.0.execute(sql, params![collection, game])?;
        Ok(())
    }

    pub fn sessions(&self, since: i64) -> Result<Vec<Session>> {
        let mut stmt = self.0.prepare("SELECT game_id,started,ended,ended-started FROM sessions WHERE ended IS NOT NULL AND ended>=?1 ORDER BY started DESC")?;
        let sessions = stmt.query_map([since], |r| {
            Ok(Session {
                game_id: r.get(0)?,
                started: r.get(1)?,
                ended: r.get(2)?,
                seconds: r.get(3)?,
            })
        })?;
        Ok(sessions.collect::<rusqlite::Result<_>>()?)
    }
}

fn valid_notes(notes: &str) -> bool {
    notes.encode_utf16().count() <= 4000 && !notes.contains('\0')
}
