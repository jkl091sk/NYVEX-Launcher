use crate::{Db, Game, Launch, Result};
use rusqlite::params;
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};
use sysinfo::System;

fn normalized(path: &Path) -> String {
    path.to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_ascii_lowercase()
}

fn inside(path: &Path, directory: &Path) -> bool {
    let directory = normalized(directory);
    normalized(path)
        .strip_prefix(directory.trim_end_matches(['\\', '/']))
        .is_some_and(|tail| tail.starts_with(['\\', '/']))
}

pub fn running(db: &Db, system: &System) -> Result<HashSet<String>> {
    let processes: Vec<_> = system
        .processes()
        .values()
        .filter_map(|p| {
            let path = p.exe()?;
            let name = path.file_name()?.to_str()?.to_ascii_lowercase();
            Some((path.to_owned(), name))
        })
        .collect();
    let games = db.games()?;
    Ok(games
        .iter()
        .filter(|g| processes.iter().any(|(path, name)| matches(g, path, name)))
        .map(|g| g.id.clone())
        .collect())
}

fn matches(game: &Game, path: &Path, name: &str) -> bool {
    if [
        "steam.exe",
        "epicgameslauncher.exe",
        "launcher.exe",
        "crashreportclient.exe",
        "unitycrashhandler64.exe",
        "easyanticheat_eos.exe",
        "unins000.exe",
    ]
    .contains(&name)
    {
        return false;
    }
    if let Some(process) = &game.config.process {
        return process.eq_ignore_ascii_case(name);
    }
    match &game.config.launch {
        Launch::Executable {
            path: executable, ..
        } => normalized(path) == normalized(&PathBuf::from(executable)),
        _ => {
            game.installed
                && game
                    .config
                    .directory
                    .as_deref()
                    .is_some_and(|dir| inside(path, Path::new(dir)))
        }
    }
}

pub fn reconcile(
    db: &mut Db,
    running: &HashSet<String>,
    timestamp: i64,
) -> Result<(Vec<String>, Vec<String>)> {
    let tx = db.0.transaction()?;
    let active: HashSet<String> = {
        let mut stmt = tx.prepare("SELECT game_id FROM sessions WHERE ended IS NULL")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let started: Vec<_> = running.difference(&active).cloned().collect();
    let stopped: Vec<_> = active.difference(running).cloned().collect();
    for id in running.intersection(&active) {
        tx.execute(
            "UPDATE sessions SET seen=MAX(seen,?2) WHERE game_id=?1 AND ended IS NULL",
            params![id, timestamp],
        )?;
    }
    for id in &started {
        tx.execute(
            "INSERT INTO sessions(game_id,started,seen) VALUES(?1,?2,?2)",
            params![id, timestamp],
        )?;
    }
    for id in &stopped {
        tx.execute(
            "UPDATE sessions SET ended=MAX(started,?2) WHERE game_id=?1 AND ended IS NULL",
            params![id, timestamp],
        )?;
    }
    tx.commit()?;
    Ok((started, stopped))
}
