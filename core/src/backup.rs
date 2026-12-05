use super::{valid_color, Collection, Db, Error, Game, Launch, Result, Session};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Deserialize)]
pub struct LibraryBackup {
    pub version: u8,
    pub games: Vec<Game>,
    pub collections: Vec<Collection>,
    pub sessions: Vec<Session>,
    #[serde(default)]
    pub artwork: Vec<BackupArtwork>,
}

#[derive(Serialize, Deserialize)]
pub struct BackupArtwork {
    pub game_id: String,
    pub background: bool,
    pub data: String,
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 200
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.:".contains(&byte))
}

fn valid_launch(game: &Game) -> bool {
    match &game.config.launch {
        Launch::Steam { app_id } => {
            game.platform == "Steam" && game.id == format!("steam:{app_id}")
        }
        Launch::Epic { app } => {
            game.platform == "Epic"
                && game.id.starts_with("epic:")
                && !app.is_empty()
                && app.len() <= 350
                && app
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_.%".contains(&byte))
        }
        Launch::Executable {
            path,
            directory,
            args,
        } => {
            let path = Path::new(path);
            game.platform == "Standalone"
                && uuid::Uuid::parse_str(&game.id).is_ok()
                && path.is_absolute()
                && path
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
                && directory
                    .as_ref()
                    .is_none_or(|dir| Path::new(dir).is_absolute())
                && args.len() <= 64
                && args
                    .iter()
                    .all(|arg| arg.len() <= 8192 && !arg.contains('\0'))
        }
    }
}

impl Db {
    pub fn library_backup(&self) -> Result<LibraryBackup> {
        Ok(LibraryBackup {
            version: 1,
            games: self.games()?,
            collections: self.collections()?,
            sessions: self.sessions(0)?,
            artwork: Vec::new(),
        })
    }

    /// Merge a backup without overwriting current launch settings or artwork.
    /// Returns the paths of restored images referenced by the merged library.
    pub fn merge_library_backup(&mut self, mut backup: LibraryBackup) -> Result<Vec<String>> {
        if backup.version != 1 {
            return Err(Error::Invalid("backup version"));
        }
        let transaction = self.0.transaction()?;
        let mut referenced = Vec::new();
        for mut game in backup.games.drain(..) {
            if !valid_id(&game.id)
                || game.name.trim().is_empty()
                || !valid_launch(&game)
                || !super::launch_history::valid_profiles(
                    &game.config.profiles,
                    &game.config.launch,
                )
                || !super::valid_notes(&game.config.notes)
                || game.added < 0
            {
                return Err(Error::Invalid("backup game"));
            }
            let current = transaction
                .query_row("SELECT config FROM games WHERE id=?1", [&game.id], |row| {
                    row.get::<_, String>(0)
                })
                .optional()?;
            if let Some(current) = current {
                let mut config: super::Config = serde_json::from_str(&current)?;
                config.pinned |= game.config.pinned;
                if config.notes.is_empty() {
                    config.notes = std::mem::take(&mut game.config.notes);
                }
                if config.profiles.is_empty() {
                    config.profiles = std::mem::take(&mut game.config.profiles);
                }
                if config.cover.is_none() {
                    config.cover = game.config.cover.take();
                    referenced.extend(config.cover.clone());
                }
                if config.background.is_none() {
                    config.background = game.config.background.take();
                    referenced.extend(config.background.clone());
                }
                transaction.execute(
                    "UPDATE games SET config=?2, favorite=MAX(favorite,?3) WHERE id=?1",
                    params![game.id, serde_json::to_string(&config)?, game.favorite],
                )?;
            } else {
                referenced.extend(game.config.cover.clone());
                referenced.extend(game.config.background.clone());
                let installed = matches!(&game.config.launch, Launch::Executable { path, .. } if Path::new(path).is_file());
                transaction.execute("INSERT INTO games(id,name,platform,config,added,favorite,hidden,installed) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
                    params![game.id, game.name, game.platform, serde_json::to_string(&game.config)?, game.added, game.favorite, game.hidden, installed])?;
            }
        }
        for collection in backup.collections {
            if !valid_id(&collection.id)
                || collection.name.trim().is_empty()
                || !valid_color(&collection.color)
            {
                return Err(Error::Invalid("backup collection"));
            }
            transaction.execute(
                "INSERT OR IGNORE INTO collections(id,name,color) VALUES(?1,?2,?3)",
                params![collection.id, collection.name, collection.color],
            )?;
            for game_id in collection.games {
                transaction.execute(
                    "INSERT OR IGNORE INTO collection_games(collection_id,game_id) VALUES(?1,?2)",
                    params![collection.id, game_id],
                )?;
            }
        }
        for session in backup.sessions {
            if session.started < 0 || session.ended < session.started {
                return Err(Error::Invalid("backup session"));
            }
            transaction.execute("INSERT INTO sessions(game_id,started,ended,seen)
                SELECT ?1,?2,?3,?3 WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE game_id=?1 AND started=?2 AND (ended=?3 OR ended IS NULL))",
                params![session.game_id, session.started, session.ended])?;
        }
        transaction.commit()?;
        Ok(referenced)
    }
}
