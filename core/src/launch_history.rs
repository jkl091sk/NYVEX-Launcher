use super::{Db, Error, Launch, Result};
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct LaunchProfile {
    pub name: String,
    pub args: Vec<String>,
}

pub(crate) fn valid_profiles(profiles: &[LaunchProfile], launch: &Launch) -> bool {
    profiles.len() <= 12
        && (profiles.is_empty() || matches!(launch, Launch::Executable { .. }))
        && profiles.iter().enumerate().all(|(index, profile)| {
            !profile.name.trim().is_empty()
                && profile.name.len() <= 120
                && !profile.name.chars().any(char::is_control)
                && !profiles[..index]
                    .iter()
                    .any(|other| other.name == profile.name)
                && profile.args.len() <= 64
                && profile
                    .args
                    .iter()
                    .all(|arg| arg.len() <= 8192 && !arg.contains('\0'))
        })
}

#[derive(Serialize)]
pub struct LaunchAttempt {
    pub id: i64,
    pub started: i64,
    pub profile: Option<String>,
    pub status: String,
}

impl Db {
    pub fn save_launch_profiles(&self, id: &str, profiles: Vec<LaunchProfile>) -> Result<()> {
        let mut config = self.game(id)?.config;
        if !valid_profiles(&profiles, &config.launch) {
            return Err(Error::Invalid("launch profiles"));
        }
        config.profiles = profiles;
        self.0.execute(
            "UPDATE games SET config=?2 WHERE id=?1",
            params![id, serde_json::to_string(&config)?],
        )?;
        Ok(())
    }

    pub fn record_launch(
        &mut self,
        game: &str,
        started: i64,
        profile: Option<&str>,
        status: &str,
    ) -> Result<()> {
        let tx = self.0.transaction()?;
        tx.execute("INSERT INTO launch_attempts(game_id,started,profile,status) SELECT id,?2,?3,?4 FROM games WHERE id=?1",
            params![game, started, profile, status])?;
        tx.execute(
            "DELETE FROM launch_attempts WHERE game_id=?1 AND id NOT IN (
            SELECT id FROM launch_attempts WHERE game_id=?1 ORDER BY id DESC LIMIT 50
        )",
            [game],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn launch_history(&self, game: &str) -> Result<Vec<LaunchAttempt>> {
        let mut query = self.0.prepare("SELECT id,started,profile,status FROM launch_attempts WHERE game_id=?1 ORDER BY id DESC")?;
        let rows = query.query_map([game], |row| {
            Ok(LaunchAttempt {
                id: row.get(0)?,
                started: row.get(1)?,
                profile: row.get(2)?,
                status: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}
