use crate::{App, Failure, Result};
use image::{ImageReader, Limits};
use nyvex_core::Launch;
use std::{
    io::{Cursor, Read},
    path::{Path, PathBuf},
    sync::atomic::Ordering,
    time::Duration,
};
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

pub(crate) const MAX_BYTES: usize = 16 * 1024 * 1024;

pub(crate) fn write_image(root: &Path, bytes: Vec<u8>) -> Result<PathBuf> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| Failure::Media)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(80 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(|_| Failure::Media)?;
    let path = root.join(format!("{}.part", uuid::Uuid::new_v4()));
    if image
        .resize(1920, 1920, image::imageops::FilterType::Triangle)
        .save_with_format(&path, image::ImageFormat::Png)
        .is_err()
    {
        let _ = std::fs::remove_file(&path);
        return Err(Failure::Media);
    }
    Ok(path)
}

fn persist(
    state: &App,
    id: &str,
    background: bool,
    bytes: Vec<u8>,
    online: bool,
    only_missing: bool,
) -> Result<bool> {
    let pending = write_image(&state.art, bytes)?;
    let image = pending.with_extension("png");
    let result = (|| {
        let db = state.db()?;
        if online && !db.settings()?.online_art {
            return Err(Failure::Offline);
        }
        let config = db.game(id)?.config;
        let old = if background {
            config.background
        } else {
            config.cover
        };
        if only_missing && old.as_deref().is_some_and(|path| Path::new(path).is_file()) {
            return Ok(false);
        }
        std::fs::rename(&pending, &image).map_err(|_| Failure::File)?;
        db.artwork(id, background, Some(image.to_string_lossy().into_owned()))?;
        if let Some(old) = old {
            if Path::new(&old).parent() == Some(&state.art) {
                let _ = std::fs::remove_file(old);
            }
        }
        Ok(true)
    })();
    if !matches!(&result, Ok(true)) {
        let _ = std::fs::remove_file(&pending);
        let _ = std::fs::remove_file(image);
    }
    result
}

#[tauri::command]
pub async fn import_game_artwork(
    app: tauri::AppHandle,
    id: String,
    background: bool,
) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(FilePath::Path(path)) = app
            .dialog()
            .file()
            .add_filter("PNG / JPEG / WebP", &["png", "jpg", "jpeg", "webp"])
            .blocking_pick_file()
        else {
            return Ok(());
        };
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .map_err(|_| Failure::File)?
            .take(MAX_BYTES as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Failure::File)?;
        if bytes.len() > MAX_BYTES {
            return Err(Failure::Media);
        }
        persist(&app.state::<App>(), &id, background, bytes, false, false).map(|_| ())
    })
    .await
    .map_err(|_| Failure::Media)?
}

#[tauri::command]
pub async fn fetch_game_metadata(
    app: tauri::AppHandle,
    id: String,
    background: bool,
) -> Result<()> {
    let state = app.state::<App>();
    let app_id = {
        let db = state.db()?;
        if !db.settings()?.online_art {
            return Err(Failure::Offline);
        }
        match db.game(&id)?.config.launch {
            Launch::Steam { app_id } => app_id,
            _ => return Err(Failure::Unsupported),
        }
    };
    let client = artwork_client()?;
    let bytes = download_steam_art(&client, app_id, background).await?;
    tauri::async_runtime::spawn_blocking(move || {
        persist(&app.state::<App>(), &id, background, bytes, true, false).map(|_| ())
    })
    .await
    .map_err(|_| Failure::Media)?
}

fn artwork_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| Failure::Media)
}

async fn download_steam_art(
    client: &reqwest::Client,
    app_id: u32,
    background: bool,
) -> Result<Vec<u8>> {
    let files: &[&str] = if background {
        &["library_hero.jpg", "header.jpg"]
    } else {
        &["library_600x900.jpg", "header.jpg"]
    };
    for file in files {
        let url = format!(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/{file}"
        );
        let response = client.get(url).send().await.map_err(|_| Failure::Media)?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            continue;
        }
        let mut response = response.error_for_status().map_err(|_| Failure::Media)?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Media)? {
            if bytes.len() + chunk.len() > MAX_BYTES {
                return Err(Failure::Media);
            }
            bytes.extend_from_slice(&chunk);
        }
        return Ok(bytes);
    }
    Err(Failure::Media)
}

fn cached_steam_background(cache: &Path, app_id: u32) -> Option<Vec<u8>> {
    let folder = cache.join(app_id.to_string());
    let names = ["library_hero.jpg", "header.jpg", "library_600x900.jpg"];
    for name in names {
        let nested = std::fs::read_dir(&folder)
            .into_iter()
            .flatten()
            .filter_map(std::result::Result::ok)
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .take(20)
            .map(|entry| entry.path().join(name));
        let candidates = [cache.join(format!("{app_id}_{name}")), folder.join(name)];
        for path in candidates.into_iter().chain(nested) {
            if let Ok(file) = std::fs::File::open(path) {
                let mut bytes = Vec::new();
                if file
                    .take(MAX_BYTES as u64 + 1)
                    .read_to_end(&mut bytes)
                    .is_ok()
                    && !bytes.is_empty()
                    && bytes.len() <= MAX_BYTES
                {
                    return Some(bytes);
                }
            }
        }
    }
    None
}

pub fn refresh_library_artwork(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<App>();
        let _refresh = state.artwork_refresh.lock().await;
        let Ok(games) = state.db().and_then(|db| Ok(db.games()?)) else {
            return;
        };
        let cache = nyvex_core::discovery::steam_root()
            .map(|root| root.join("appcache").join("librarycache"));
        let client = artwork_client().ok();

        for game in games {
            if state.stopping.load(Ordering::Relaxed) {
                break;
            }
            let Launch::Steam { app_id } = game.config.launch else {
                continue;
            };
            if game.hidden
                || game
                    .config
                    .background
                    .as_deref()
                    .is_some_and(|path| Path::new(path).is_file())
            {
                continue;
            }
            let cache_dir = cache.clone();
            let handle = app.clone();
            let id = game.id.clone();
            let local = tauri::async_runtime::spawn_blocking(move || {
                let Some(bytes) = cache_dir.and_then(|dir| cached_steam_background(&dir, app_id))
                else {
                    return Ok(None);
                };
                persist(&handle.state::<App>(), &id, true, bytes, false, true).map(Some)
            })
            .await;
            match local {
                Ok(Ok(Some(changed))) => {
                    if changed {
                        let _ = app.emit("artwork-updated", ());
                    }
                    continue;
                }
                Ok(Ok(None) | Err(Failure::Media)) => {}
                _ => continue,
            }
            let online_allowed = state
                .db()
                .is_ok_and(|db| db.settings().is_ok_and(|settings| settings.online_art));
            let Some(client) = client.as_ref().filter(|_| online_allowed) else {
                continue;
            };
            let Ok(bytes) = download_steam_art(client, app_id, true).await else {
                continue;
            };
            let handle = app.clone();
            let updated = tauri::async_runtime::spawn_blocking(move || {
                persist(&handle.state::<App>(), &game.id, true, bytes, true, true)
            })
            .await;
            if matches!(updated, Ok(Ok(true))) {
                let _ = app.emit("artwork-updated", ());
            }
        }
    });
}

#[tauri::command]
pub fn clear_artwork_cache(state: State<'_, App>) -> Result<()> {
    let mut db = state.db()?;
    let games = db.games()?;
    let tx = db.0.transaction().map_err(nyvex_core::Error::from)?;
    for game in games {
        let mut config = game.config;
        config.cover = None;
        config.background = None;
        let json = serde_json::to_string(&config).map_err(nyvex_core::Error::from)?;
        tx.execute(
            "UPDATE games SET config=?2 WHERE id=?1",
            rusqlite::params![game.id, json],
        )
        .map_err(nyvex_core::Error::from)?;
    }
    tx.commit().map_err(nyvex_core::Error::from)?;
    for entry in std::fs::read_dir(&state.art).map_err(|_| Failure::File)? {
        let path = entry.map_err(|_| Failure::File)?.path();
        if path.extension().is_some_and(|ext| ext == "png") {
            std::fs::remove_file(path).map_err(|_| Failure::File)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn save_export(app: tauri::AppHandle) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(FilePath::Path(path)) = app
            .dialog()
            .file()
            .set_file_name("nyvex-export.json")
            .add_filter("JSON", &["json"])
            .blocking_save_file()
        else {
            return Ok(());
        };
        let value = crate::export_user_data(app.state::<App>())?;
        let json = serde_json::to_vec_pretty(&value).map_err(nyvex_core::Error::from)?;
        std::fs::write(path, json).map_err(|_| Failure::File)
    })
    .await
    .map_err(|_| Failure::File)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_artwork_matches_only_the_exact_app_id() {
        let folder = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir_all(folder.join("730").join("cache-key")).unwrap();
        std::fs::write(
            folder
                .join("730")
                .join("cache-key")
                .join("library_hero.jpg"),
            b"background",
        )
        .unwrap();
        std::fs::write(folder.join("730_header.jpg"), b"header").unwrap();
        assert_eq!(
            cached_steam_background(&folder, 730),
            Some(b"background".to_vec())
        );
        assert_eq!(cached_steam_background(&folder, 73), None);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn invalid_image_data_is_rejected_before_caching() {
        let folder = std::env::temp_dir();
        assert!(matches!(
            write_image(&folder, Vec::from("not an image")),
            Err(Failure::Media)
        ));
    }

    #[test]
    fn validates_and_reencodes_image_before_publishing() {
        let folder = std::env::temp_dir();
        let mut buffer = Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(4, 3)
            .write_to(&mut buffer, image::ImageFormat::Png)
            .unwrap();
        let path = write_image(&folder, buffer.into_inner()).unwrap();
        let output = std::fs::read(&path).unwrap();
        std::fs::remove_file(path).unwrap();
        assert_eq!(image::load_from_memory(&output).unwrap().width(), 4);
    }
}
