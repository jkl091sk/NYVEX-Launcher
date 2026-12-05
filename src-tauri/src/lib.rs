mod backup;
mod media;
mod monitor;
mod shortcuts;
mod tray;

use nyvex_core::{
    discovery,
    launch_history::{LaunchAttempt, LaunchProfile},
    now, tracking, Collection, Db, Error, Game, Launch, Manual, Session, Settings,
};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::Duration,
};
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
enum Failure {
    InvalidInput,
    Storage,
    File,
    Busy,
    Launch,
    ExecutableMissing,
    WorkingDirectoryMissing,
    SpawnFailed,
    NotInstalled,
    Media,
    Offline,
    Unsupported,
}

impl From<Error> for Failure {
    fn from(error: Error) -> Self {
        tracing::warn!(%error, "Launcher operation failed");
        match error {
            Error::Invalid(_) => Self::InvalidInput,
            Error::Io(_) => Self::File,
            _ => Self::Storage,
        }
    }
}

type Result<T> = std::result::Result<T, Failure>;

struct App {
    db: Mutex<Db>,
    scan: Mutex<Option<Arc<AtomicBool>>>,
    running: Mutex<HashSet<String>>,
    pending: Mutex<HashMap<String, uuid::Uuid>>,
    monitor: Mutex<monitor::Monitor>,
    stopping: AtomicBool,
    art: PathBuf,
    artwork_refresh: tokio::sync::Mutex<()>,
}

impl App {
    fn db(&self) -> Result<MutexGuard<'_, Db>> {
        self.db.lock().map_err(|_| Failure::Storage)
    }
}

#[tauri::command]
fn get_games(state: State<'_, App>) -> Result<Vec<Game>> {
    Ok(state.db()?.games()?)
}

#[tauri::command]
async fn get_steam_playtime() -> Result<HashMap<u32, u64>> {
    tauri::async_runtime::spawn_blocking(discovery::steam_playtime)
        .await
        .map_err(|_| Failure::File)
}

#[tauri::command]
fn get_settings(state: State<'_, App>) -> Result<Settings> {
    Ok(state.db()?.settings()?)
}

#[tauri::command]
fn update_settings(app: tauri::AppHandle, settings: Settings) -> Result<Settings> {
    let state = app.state::<App>();
    let db = state.db()?;
    let previous = db.settings()?;
    let language_changed = previous.language != settings.language;
    let download_enabled = !previous.online_art && settings.online_art;
    let saved = db.save_settings(settings)?;
    drop(db);
    if language_changed {
        tray::refresh(&app);
    }
    if download_enabled {
        media::refresh_library_artwork(app);
    }
    Ok(saved)
}

#[tauri::command]
fn updater_available(app: tauri::AppHandle) -> bool {
    app.config().plugins.0.get("updater").is_some_and(|config| {
        config["pubkey"]
            .as_str()
            .is_some_and(|value| !value.trim().is_empty())
            && config["endpoints"].as_array().is_some_and(|entries| {
                !entries.is_empty()
                    && entries.iter().all(|value| {
                        value
                            .as_str()
                            .is_some_and(|url| url.starts_with("https://"))
                    })
            })
    })
}

#[tauri::command]
fn get_platforms() -> Vec<discovery::ProviderStatus> {
    discovery::platforms()
}

#[tauri::command]
async fn scan_games(app: tauri::AppHandle) -> Result<()> {
    let state = app.state::<App>();
    let settings = state.db()?.settings()?;
    let cancelled = {
        let mut current = state.scan.lock().map_err(|_| Failure::Busy)?;
        if current.is_some() {
            return Err(Failure::Busy);
        }
        let flag = Arc::new(AtomicBool::new(false));
        *current = Some(flag.clone());
        flag
    };
    let emitter = app.clone();
    let flag = cancelled.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        discovery::scan(settings.steam, settings.epic, &flag, |provider| {
            let _ = emitter.emit("scan-progress", provider);
        })
    })
    .await;
    let mut current = state.scan.lock().map_err(|_| Failure::Busy)?;
    *current = None;
    if cancelled.load(Ordering::Relaxed) {
        let _ = app.emit("scan-cancelled", ());
        return Ok(());
    }
    let save = || -> Result<_> {
        let scan = outcome.map_err(|_| Failure::Storage)?;
        state.db()?.scan(&scan.games, &scan.completed)?;
        Ok(scan)
    };
    let scan = save().inspect_err(|_| {
        let _ = app.emit("scan-failed", ());
    })?;
    let _ = app.emit("scan-completed", scan.failures);
    drop(current);
    media::refresh_library_artwork(app);
    Ok(())
}

#[tauri::command]
fn cancel_scan(state: State<'_, App>) -> Result<()> {
    if let Some(flag) = state.scan.lock().map_err(|_| Failure::Busy)?.as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
fn add_game(state: State<'_, App>, manual: Manual, id: Option<String>) -> Result<Game> {
    Ok(state.db()?.add_manual(manual, id.as_deref())?)
}

#[tauri::command]
fn remove_game(state: State<'_, App>, id: String) -> Result<()> {
    Ok(state.db()?.remove(&id)?)
}

#[tauri::command]
fn set_game_flags(
    state: State<'_, App>,
    id: String,
    favorite: Option<bool>,
    hidden: Option<bool>,
) -> Result<()> {
    Ok(state.db()?.flags(&id, favorite, hidden)?)
}

#[tauri::command]
fn personalize_game(
    state: State<'_, App>,
    id: String,
    pinned: Option<bool>,
    notes: Option<String>,
) -> Result<()> {
    Ok(state.db()?.personalize(&id, pinned, notes)?)
}

#[tauri::command]
async fn launch_game(app: tauri::AppHandle, id: String, profile: Option<String>) -> Result<()> {
    let state = app.state::<App>();
    let mut game = state.db()?.game(&id)?;
    if let Some(name) = &profile {
        let preset = game
            .config
            .profiles
            .iter()
            .find(|preset| &preset.name == name)
            .ok_or(Failure::InvalidInput)?;
        let Launch::Executable { args, .. } = &mut game.config.launch else {
            return Err(Failure::InvalidInput);
        };
        args.clone_from(&preset.args);
    }
    if state
        .running
        .lock()
        .map_err(|_| Failure::Busy)?
        .contains(&id)
    {
        return Err(Failure::Busy);
    }
    let ticket = uuid::Uuid::new_v4();
    {
        let mut pending = state.pending.lock().map_err(|_| Failure::Busy)?;
        if pending.contains_key(&id) {
            return Err(Failure::Busy);
        }
        pending.insert(id.clone(), ticket);
    }
    let _ = app.emit("game-launch-started", &id);
    let handle = app.clone();
    let started = now();
    let result = tauri::async_runtime::spawn_blocking(move || launch(&handle, game))
        .await
        .unwrap_or(Err(Failure::Launch));
    let status = match &result {
        Ok(()) => "launchDispatched",
        Err(Failure::ExecutableMissing) => "executable_missing",
        Err(Failure::WorkingDirectoryMissing) => "working_directory_missing",
        Err(Failure::SpawnFailed) => "spawn_failed",
        Err(Failure::NotInstalled) => "not_installed",
        Err(Failure::Unsupported) => "unsupported",
        Err(_) => "launch",
    };
    let saved = state
        .db()
        .and_then(|mut db| Ok(db.record_launch(&id, started, profile.as_deref(), status)?));
    if saved.is_ok() {
        let _ = app.emit("launch-history-updated", &id);
    } else {
        tracing::warn!("Could not save launch history");
    }
    if result.is_err() {
        finish_launch(&app, &id, ticket);
        return result;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(30)).await;
        finish_launch(&app, &id, ticket);
    });
    Ok(())
}

fn finish_launch(app: &tauri::AppHandle, id: &str, ticket: uuid::Uuid) {
    let state = app.state::<App>();
    let removed = state.pending.lock().is_ok_and(|mut pending| {
        if pending.get(id) != Some(&ticket) {
            return false;
        }
        pending.remove(id);
        true
    });
    if removed {
        let _ = app.emit("game-launch-finished", id);
    }
}

fn launch(app: &tauri::AppHandle, game: Game) -> Result<()> {
    if !game.installed {
        return Err(Failure::NotInstalled);
    }
    match game.config.launch {
        Launch::Executable {
            path,
            directory,
            args,
        } => {
            if !cfg!(windows) {
                return Err(Failure::Unsupported);
            }
            let path = std::fs::canonicalize(path).map_err(|_| Failure::ExecutableMissing)?;
            if !path.is_file()
                || !path
                    .extension()
                    .and_then(|x| x.to_str())
                    .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
            {
                return Err(Failure::ExecutableMissing);
            }
            let mut command = Command::new(path);
            command.args(args);
            if let Some(dir) = directory {
                let directory =
                    std::fs::canonicalize(dir).map_err(|_| Failure::WorkingDirectoryMissing)?;
                if !directory.is_dir() {
                    return Err(Failure::WorkingDirectoryMissing);
                }
                command.current_dir(directory);
            }
            let mut child = command.spawn().map_err(|_| Failure::SpawnFailed)?;
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
        platform => {
            app.opener()
                .open_url(platform.uri().ok_or(Failure::Launch)?, None::<&str>)
                .map_err(|_| Failure::Launch)?;
        }
    }
    Ok(())
}

#[tauri::command]
fn open_installation(app: tauri::AppHandle, id: String) -> Result<()> {
    let game = app.state::<App>().db()?.game(&id)?;
    let path = game
        .config
        .directory
        .filter(|dir| Path::new(dir).is_dir())
        .ok_or(Failure::File)?;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|_| Failure::File)
}

#[tauri::command]
fn open_store_page(app: tauri::AppHandle, id: String) -> Result<()> {
    let game = app.state::<App>().db()?.game(&id)?;
    let Launch::Steam { app_id } = game.config.launch else {
        return Err(Failure::Unsupported);
    };
    app.opener()
        .open_url(
            format!("https://store.steampowered.com/app/{app_id}/"),
            None::<&str>,
        )
        .map_err(|_| Failure::File)
}

#[tauri::command]
fn get_running_games(state: State<'_, App>) -> Result<HashSet<String>> {
    Ok(state.running.lock().map_err(|_| Failure::Busy)?.clone())
}

#[tauri::command]
fn get_game_sessions(state: State<'_, App>, since: Option<i64>) -> Result<Vec<Session>> {
    Ok(state.db()?.sessions(since.unwrap_or(0))?)
}

#[tauri::command]
fn save_launch_profiles(
    state: State<'_, App>,
    id: String,
    profiles: Vec<LaunchProfile>,
) -> Result<()> {
    Ok(state.db()?.save_launch_profiles(&id, profiles)?)
}

#[tauri::command]
fn get_launch_history(state: State<'_, App>, id: String) -> Result<Vec<LaunchAttempt>> {
    Ok(state.db()?.launch_history(&id)?)
}

#[tauri::command]
fn clear_history(state: State<'_, App>) -> Result<()> {
    state
        .db()?
        .0
        .execute_batch("BEGIN; DELETE FROM sessions WHERE ended IS NOT NULL; DELETE FROM launch_attempts; COMMIT;")
        .map_err(Error::from)?;
    Ok(())
}

#[tauri::command]
fn get_collections(state: State<'_, App>) -> Result<Vec<Collection>> {
    Ok(state.db()?.collections()?)
}

#[tauri::command]
fn save_collection(
    state: State<'_, App>,
    id: Option<String>,
    name: String,
    color: String,
) -> Result<()> {
    Ok(state.db()?.save_collection(id, &name, &color)?)
}

#[tauri::command]
fn delete_collection(state: State<'_, App>, id: String) -> Result<()> {
    state
        .db()?
        .0
        .execute("DELETE FROM collections WHERE id=?1", [&id])
        .map_err(Error::from)?;
    Ok(())
}

#[tauri::command]
fn set_collection_member(
    state: State<'_, App>,
    collection: String,
    game: String,
    include: bool,
) -> Result<()> {
    Ok(state.db()?.collection_member(&collection, &game, include)?)
}

#[tauri::command]
async fn get_system_metrics(app: tauri::AppHandle) -> Result<monitor::Metrics> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(app
            .state::<App>()
            .monitor
            .lock()
            .map_err(|_| Failure::Busy)?
            .sample())
    })
    .await
    .map_err(|_| Failure::Busy)?
}

#[tauri::command]
fn export_user_data(state: State<'_, App>) -> Result<serde_json::Value> {
    let db = state.db()?;
    Ok(serde_json::json!({
        "version": 1, "games": db.games()?, "sessions": db.sessions(0)?,
        "settings": db.settings()?, "collections": db.collections()?,
    }))
}

fn show(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn start_tracking(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut system = sysinfo::System::new();
        let state = app.state::<App>();
        while !state.stopping.load(Ordering::Acquire) {
            let mut cycle = || -> Result<u64> {
                system.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
                let mut db = state.db()?;
                if state.stopping.load(Ordering::Acquire) {
                    return Ok(0);
                }
                let running = tracking::running(&db, &system)?;
                let (started, stopped) = tracking::reconcile(&mut db, &running, now())?;
                let interval = db.settings()?.polling;
                drop(db);
                *state.running.lock().map_err(|_| Failure::Busy)? = running;
                for id in started {
                    if let Ok(mut pending) = state.pending.lock() {
                        pending.remove(&id);
                    }
                    let _ = app.emit("game-running", id);
                }
                if !stopped.is_empty() {
                    tray::refresh(&app);
                }
                for id in stopped {
                    let _ = app.emit("session-completed", id);
                }
                Ok(interval)
            };
            let interval = cycle().unwrap_or_else(|error| {
                tracing::warn!(?error, "Process tracking cycle failed");
                5
            });
            std::thread::sleep(Duration::from_secs(interval));
        }
    });
}

pub fn run() {
    tracing_subscriber::fmt().with_target(false).init();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let directory = app.path().app_local_data_dir()?;
            let art = directory.join("artwork");
            std::fs::create_dir_all(&art)?;
            let db = Db::open(directory.join("library.sqlite3"))?;
            let startup_scan = db.settings()?.scan_on_start;
            app.manage(App {
                db: Mutex::new(db),
                art,
                artwork_refresh: tokio::sync::Mutex::new(()),
                scan: Mutex::new(None),
                running: Mutex::new(HashSet::new()),
                pending: Mutex::new(HashMap::new()),
                monitor: Mutex::new(monitor::Monitor::new()),
                stopping: AtomicBool::new(false),
            });
            tray::install(app.handle())?;
            start_tracking(app.handle().clone());
            if startup_scan {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let _ = scan_games(handle).await;
                });
            } else {
                media::refresh_library_artwork(app.handle().clone());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window
                    .state::<App>()
                    .db()
                    .and_then(|db| Ok(db.settings()?.close_to_tray))
                    .unwrap_or(false)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_games,
            get_steam_playtime,
            get_settings,
            update_settings,
            get_platforms,
            updater_available,
            scan_games,
            cancel_scan,
            add_game,
            remove_game,
            set_game_flags,
            personalize_game,
            launch_game,
            open_installation,
            open_store_page,
            backup::save_library_backup,
            backup::restore_library_backup,
            get_running_games,
            get_game_sessions,
            clear_history,
            save_launch_profiles,
            get_launch_history,
            get_collections,
            save_collection,
            delete_collection,
            set_collection_member,
            get_system_metrics,
            export_user_data,
            media::import_game_artwork,
            media::fetch_game_metadata,
            media::clear_artwork_cache,
            shortcuts::resolve_shortcut,
            media::save_export
        ])
        .build(tauri::generate_context!())
        .expect("NYVEX Launcher failed to start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let state = app.state::<App>();
                state.stopping.store(true, Ordering::Release);
                if let Ok(db) = state.db() {
                    if let Err(error) =
                        db.0.execute("UPDATE sessions SET ended=seen WHERE ended IS NULL", [])
                    {
                        tracing::warn!(%error, "Could not close recorded sessions");
                    }
                };
            }
        });
}
