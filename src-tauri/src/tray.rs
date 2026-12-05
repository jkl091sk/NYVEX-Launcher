use crate::{launch_game, scan_games, show, App};
use tauri::{
    menu::{IsMenuItem, Menu, MenuItem, Submenu},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let state = app.state::<App>();
    let (uk, mut games) = state
        .db()
        .map(|db| {
            (
                db.settings()
                    .is_ok_and(|settings| settings.language == "uk"),
                db.games().unwrap_or_default(),
            )
        })
        .unwrap_or_default();
    let text = |en, ua| if uk { ua } else { en };
    let item = |id, title, enabled| MenuItem::with_id(app, id, title, enabled, None::<&str>);
    let open = item("open", "NYVEX Launcher", true)?;
    let recent = item("recent", text("Recently played", "Нещодавні ігри"), true)?;
    let scan = item("scan", text("Rescan library", "Сканувати бібліотеку"), true)?;
    let settings = item("settings", text("Settings", "Налаштування"), true)?;
    let exit = item("exit", text("Exit", "Вийти"), true)?;
    games.retain(|game| game.installed && !game.hidden && game.last_played.is_some());
    games.sort_by_key(|game| std::cmp::Reverse(game.last_played));
    let launches: Vec<_> = games
        .into_iter()
        .take(5)
        .map(|game| {
            MenuItem::with_id(
                app,
                format!("launch:{}", game.id),
                game.name.replace('&', "&&"),
                true,
                None::<&str>,
            )
        })
        .collect::<tauri::Result<_>>()?;
    let actions: Vec<&dyn IsMenuItem<tauri::Wry>> = launches.iter().map(|item| item as _).collect();
    let quick = Submenu::with_items(
        app,
        text("Quick launch", "Швидкий запуск"),
        !actions.is_empty(),
        &actions,
    )?;
    Menu::with_items(app, &[&open, &recent, &quick, &scan, &settings, &exit])
}

pub fn refresh(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id("nyvex") {
        if let Err(error) = menu(app).and_then(|menu| tray.set_menu(Some(menu))) {
            tracing::warn!(%error, "Could not refresh tray menu");
        }
    }
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id("nyvex")
        .menu(&menu(app)?)
        .tooltip("NYVEX Launcher")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: tauri::tray::MouseButton::Left,
                button_state: tauri::tray::MouseButtonState::Up,
                ..
            } = event
            {
                show(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show(app),
            "recent" | "settings" => {
                show(app);
                let _ = app.emit("tray-navigate", event.id.as_ref());
            }
            "scan" => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = scan_games(app.clone()).await {
                        let _ = app.emit("action-failed", error);
                    }
                });
            }
            "exit" => app.exit(0),
            id if id.starts_with("launch:") => {
                let app = app.clone();
                let id = id.trim_start_matches("launch:").to_owned();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = launch_game(app.clone(), id, None).await {
                        show(&app);
                        let _ = app.emit("action-failed", error);
                    }
                });
            }
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
