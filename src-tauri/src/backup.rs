use crate::{media, App, Failure, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use nyvex_core::backup::{BackupArtwork, LibraryBackup};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::Path,
};
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, FilePath};

const BACKUP_LIMIT: u64 = 160 * 1024 * 1024;
const ARTWORK_BUDGET: usize = 96 * 1024 * 1024;

fn read_limited(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|_| Failure::File)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Failure::File)?;
    if bytes.len() as u64 > limit {
        return Err(Failure::InvalidInput);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn save_library_backup(app: tauri::AppHandle) -> Result<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(FilePath::Path(destination)) = app
            .dialog()
            .file()
            .set_file_name("nyvex-library-backup.json")
            .add_filter("NYVEX backup", &["json"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let state = app.state::<App>();
        let mut backup = state.db()?.library_backup()?;
        let mut total = 0;
        for game in &mut backup.games {
            for (background, slot) in [
                (false, &mut game.config.cover),
                (true, &mut game.config.background),
            ] {
                let Some(source) = slot.take() else { continue };
                let path = Path::new(&source);
                if path.parent() != Some(state.art.as_path()) || !path.is_file() {
                    continue;
                }
                let bytes = read_limited(path, media::MAX_BYTES as u64)?;
                total += bytes.len();
                if total > ARTWORK_BUDGET {
                    return Err(Failure::InvalidInput);
                }
                backup.artwork.push(BackupArtwork {
                    game_id: game.id.clone(),
                    background,
                    data: STANDARD.encode(bytes),
                });
            }
        }
        let data = serde_json::to_vec(&backup).map_err(|_| Failure::Storage)?;
        if data.len() as u64 > BACKUP_LIMIT {
            return Err(Failure::InvalidInput);
        }
        fs::write(destination, data).map_err(|_| Failure::File)?;
        Ok(true)
    })
    .await
    .map_err(|_| Failure::Storage)?
}

#[tauri::command]
pub async fn restore_library_backup(app: tauri::AppHandle) -> Result<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(FilePath::Path(source)) = app
            .dialog()
            .file()
            .add_filter("NYVEX backup", &["json"])
            .blocking_pick_file()
        else {
            return Ok(false);
        };
        let data = read_limited(&source, BACKUP_LIMIT)?;
        let mut backup: LibraryBackup =
            serde_json::from_slice(&data).map_err(|_| Failure::InvalidInput)?;
        if backup.version != 1 {
            return Err(Failure::InvalidInput);
        }
        let state = app.state::<App>();
        let mut created = Vec::new();
        let restored = (|| -> Result<HashSet<String>> {
            let mut slots: HashMap<_, _> = backup
                .games
                .iter_mut()
                .map(|game| {
                    game.config.cover = None;
                    game.config.background = None;
                    (game.id.clone(), &mut game.config)
                })
                .collect();
            let mut total = 0;
            for art in std::mem::take(&mut backup.artwork) {
                let config = slots.get_mut(&art.game_id).ok_or(Failure::InvalidInput)?;
                let slot = if art.background {
                    &mut config.background
                } else {
                    &mut config.cover
                };
                if slot.is_some() {
                    return Err(Failure::InvalidInput);
                }
                let bytes = STANDARD
                    .decode(art.data)
                    .map_err(|_| Failure::InvalidInput)?;
                total += bytes.len();
                if bytes.len() > media::MAX_BYTES || total > ARTWORK_BUDGET {
                    return Err(Failure::InvalidInput);
                }
                let pending = media::write_image(&state.art, bytes)?;
                let image = pending.with_extension("png");
                if fs::rename(&pending, &image).is_err() {
                    let _ = fs::remove_file(pending);
                    return Err(Failure::File);
                }
                let value = image.to_string_lossy().into_owned();
                created.push(value.clone());
                *slot = Some(value);
            }
            drop(slots);
            Ok(state
                .db()?
                .merge_library_backup(backup)?
                .into_iter()
                .collect())
        })();
        for path in created {
            if !restored.as_ref().is_ok_and(|used| used.contains(&path)) {
                let _ = fs::remove_file(path);
            }
        }
        restored?;
        Ok(true)
    })
    .await
    .map_err(|_| Failure::Storage)?
}
