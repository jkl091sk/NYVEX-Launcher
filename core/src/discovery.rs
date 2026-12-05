use crate::{now, Config, Game, Launch};
use keyvalues_parser::{Obj, Vdf};
use serde::Deserialize;
use std::{
    collections::HashMap,
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

pub const PLATFORMS: [&str; 10] = [
    "Steam",
    "Epic",
    "GOG",
    "Ubisoft Connect",
    "EA App",
    "Battle.net",
    "Xbox / Microsoft Store",
    "Riot Games",
    "Rockstar Games Launcher",
    "Standalone",
];

#[derive(serde::Serialize)]
pub struct ProviderStatus {
    pub name: &'static str,
    pub capability: &'static str,
    pub detected: bool,
}

pub fn platforms() -> Vec<ProviderStatus> {
    PLATFORMS
        .into_iter()
        .map(|name| ProviderStatus {
            name,
            capability: if matches!(name, "Steam" | "Epic") {
                "automatic"
            } else {
                "manual"
            },
            detected: match name {
                "Steam" => steam_root().is_some(),
                "Epic" => epic_root().is_some(),
                _ => false,
            },
        })
        .collect()
}

pub struct Scan {
    pub games: Vec<Game>,
    pub completed: Vec<&'static str>,
    pub failures: Vec<&'static str>,
}

pub fn scan(steam: bool, epic: bool, cancelled: &AtomicBool, progress: impl Fn(&str)) -> Scan {
    let mut scan = Scan {
        games: vec![],
        completed: vec![],
        failures: vec![],
    };
    let providers = [
        (
            "Steam",
            if steam { steam_root() } else { None },
            steam_games as fn(&Path, &AtomicBool) -> io::Result<Vec<Game>>,
        ),
        ("Epic", if epic { epic_root() } else { None }, epic_games),
    ];
    for (name, root, discover) in providers {
        let Some(root) = root else { continue };
        if cancelled.load(Ordering::Relaxed) {
            break;
        }
        progress(name);
        match discover(&root, cancelled) {
            Ok(games) => {
                scan.games.extend(games);
                scan.completed.push(name);
            }
            Err(_) => scan.failures.push(name),
        }
    }
    scan
}

#[cfg(windows)]
pub fn steam_root() -> Option<PathBuf> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .ok()
        .and_then(|key| key.get_value::<String, _>("SteamPath").ok())
        .map(PathBuf::from)
        .filter(|p| p.join("steamapps").is_dir())
        .or_else(|| {
            std::env::var_os("ProgramFiles(x86)")
                .map(|p| PathBuf::from(p).join("Steam"))
                .filter(|p| p.join("steamapps").is_dir())
        })
}

#[cfg(not(windows))]
pub fn steam_root() -> Option<PathBuf> {
    None
}

#[cfg(windows)]
fn epic_root() -> Option<PathBuf> {
    std::env::var_os("ProgramData")
        .map(|path| PathBuf::from(path).join(r"Epic\EpicGamesLauncher\Data\Manifests"))
        .filter(|path| path.is_dir())
}

#[cfg(not(windows))]
fn epic_root() -> Option<PathBuf> {
    None
}

fn bounded_text(path: &Path) -> io::Result<String> {
    let mut data = String::new();
    fs::File::open(path)?
        .take(8 * 1024 * 1024 + 1)
        .read_to_string(&mut data)?;
    if data.len() > 8 * 1024 * 1024 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "manifest exceeds size limit",
        ));
    }
    Ok(data)
}

fn manifests(path: &Path, extension: &str) -> io::Result<Vec<PathBuf>> {
    fs::read_dir(path)?
        .filter_map(|entry| match entry {
            Ok(entry) if entry.path().extension().and_then(|x| x.to_str()) == Some(extension) => {
                Some(Ok(entry.path()))
            }
            Err(error) => Some(Err(error)),
            _ => None,
        })
        .collect()
}

fn steam_games(root: &Path, cancelled: &AtomicBool) -> io::Result<Vec<Game>> {
    let mut libraries = vec![root.join("steamapps")];
    match bounded_text(&libraries[0].join("libraryfolders.vdf")) {
        Ok(content) => {
            let parsed = keyvalues_parser::parse(&content)
                .map(Vdf::from)
                .map_err(io::Error::other)?;
            if let Some(obj) = parsed.value.get_obj() {
                for (key, values) in obj.iter() {
                    if key.parse::<u32>().is_err() {
                        continue;
                    }
                    for value in values {
                        let path = value
                            .get_obj()
                            .and_then(|obj| field(obj, "path"))
                            .or_else(|| value.get_str().map(AsRef::as_ref));
                        if let Some(path) = path {
                            let folder = PathBuf::from(path).join("steamapps");
                            if folder.is_dir() && !libraries.contains(&folder) {
                                libraries.push(folder);
                            }
                        }
                    }
                }
            }
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => (),
        Err(error) => return Err(error),
    }
    let mut games = Vec::new();
    for library in libraries {
        for path in manifests(&library, "acf")? {
            if cancelled.load(Ordering::Relaxed) {
                return Ok(vec![]);
            }
            if let Some(game) = parse_steam(&bounded_text(&path)?, &library) {
                games.push(game);
            }
        }
    }
    Ok(games)
}

fn field<'a>(obj: &'a Obj<'_>, key: &str) -> Option<&'a str> {
    obj.iter()
        .find(|(name, _)| name.eq_ignore_ascii_case(key))?
        .1
        .first()?
        .get_str()
        .map(AsRef::as_ref)
}

fn object<'a>(parent: &'a Obj<'_>, key: &str) -> Option<&'a Obj<'a>> {
    parent
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case(key))?
        .1
        .first()?
        .get_obj()
}

fn recent_steam_account(login_users: &str) -> Option<u32> {
    const STEAM_ID_BASE: u64 = 76_561_197_960_265_728;
    let users = keyvalues_parser::parse(login_users).map(Vdf::from).ok()?;
    if !users.key.eq_ignore_ascii_case("users") {
        return None;
    }
    users.value.get_obj()?.iter().find_map(|(id, values)| {
        let account = values.first()?.get_obj()?;
        if field(account, "MostRecent")? != "1" {
            return None;
        }
        let offset = id.parse::<u64>().ok()?.checked_sub(STEAM_ID_BASE)?;
        u32::try_from(offset).ok().filter(|&id| id != 0)
    })
}

fn parse_steam_playtime(raw: &str) -> Option<HashMap<u32, u64>> {
    let parsed = keyvalues_parser::parse(raw).map(Vdf::from).ok()?;
    if !parsed.key.eq_ignore_ascii_case("UserLocalConfigStore") {
        return None;
    }
    let software = object(parsed.value.get_obj()?, "Software")?;
    let apps = object(object(object(software, "Valve")?, "Steam")?, "apps")?;
    Some(
        apps.iter()
            .filter_map(|(id, values)| {
                let app_id = id.parse::<u32>().ok()?;
                let minutes = field(values.first()?.get_obj()?, "Playtime")?
                    .parse::<u64>()
                    .ok()?;
                Some((app_id, minutes.checked_mul(60)?))
            })
            .collect(),
    )
}

fn steam_playtime_from(root: &Path, active_account: Option<u32>) -> Option<HashMap<u32, u64>> {
    let account = active_account.or_else(|| {
        recent_steam_account(&bounded_text(&root.join("config/loginusers.vdf")).ok()?)
    })?;
    let local = root
        .join("userdata")
        .join(account.to_string())
        .join("config/localconfig.vdf");
    parse_steam_playtime(&bounded_text(&local).ok()?)
}

#[cfg(windows)]
fn active_steam_account() -> Option<u32> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam\ActiveProcess")
        .ok()?
        .get_value::<u32, _>("ActiveUser")
        .ok()
        .filter(|&id| id != 0)
}

#[cfg(not(windows))]
fn active_steam_account() -> Option<u32> {
    None
}

/// Lifetime playtime from the active Steam account's local cache, in seconds.
pub fn steam_playtime() -> HashMap<u32, u64> {
    steam_root()
        .and_then(|root| steam_playtime_from(&root, active_steam_account()))
        .unwrap_or_default()
}

fn parse_steam(text: &str, library: &Path) -> Option<Game> {
    let manifest = keyvalues_parser::parse(text).map(Vdf::from).ok()?;
    if !manifest.key.eq_ignore_ascii_case("AppState") {
        return None;
    }
    let obj = manifest.value.get_obj()?;
    let id: u32 = field(obj, "appid")?.parse().ok()?;
    let dir = field(obj, "installdir")?;
    if dir.is_empty() || dir == "." || dir == ".." || dir.contains(['/', '\\', ':']) {
        return None;
    }
    let folder = library.join("common").join(dir);
    let size = field(obj, "SizeOnDisk").and_then(|v| v.parse().ok());
    let mut game = imported(
        format!("steam:{id}"),
        field(obj, "name")?,
        "Steam",
        Launch::Steam { app_id: id },
        &folder,
    );
    game.config.size = size;
    game.installed &= field(obj, "StateFlags")
        .and_then(|v| v.parse::<u32>().ok())
        .is_some_and(|flags| flags & 4 != 0);
    Some(game)
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct EpicManifest {
    app_name: String,
    display_name: String,
    install_location: String,
    launch_executable: String,
    catalog_namespace: Option<String>,
    catalog_item_id: Option<String>,
    install_size: Option<u64>,
    #[serde(
        default,
        rename = "bIsIncompleteInstall",
        alias = "BIsIncompleteInstall"
    )]
    b_is_incomplete_install: bool,
    #[serde(default, rename = "bIsDlc", alias = "bIsDLC")]
    b_is_dlc: bool,
}

fn parse_epic(text: &str) -> Option<Game> {
    let item: EpicManifest = serde_json::from_str(text).ok()?;
    if item.b_is_dlc || item.b_is_incomplete_install || item.launch_executable.is_empty() {
        return None;
    }
    let safe = |s: &str| {
        !s.is_empty()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    };
    if !safe(&item.app_name) {
        return None;
    }
    let route = match (item.catalog_namespace, item.catalog_item_id) {
        (Some(namespace), Some(id)) if safe(&namespace) && safe(&id) => {
            format!("{namespace}%3A{id}%3A{}", item.app_name)
        }
        _ => item.app_name.clone(),
    };
    let folder = Path::new(&item.install_location);
    if !folder.is_absolute() {
        return None;
    }
    let mut game = imported(
        format!("epic:{}", item.app_name),
        &item.display_name,
        "Epic",
        Launch::Epic { app: route },
        folder,
    );
    game.config.size = item.install_size;
    Some(game)
}

fn epic_games(root: &Path, cancelled: &AtomicBool) -> io::Result<Vec<Game>> {
    let mut games = Vec::new();
    for path in manifests(root, "item")? {
        if cancelled.load(Ordering::Relaxed) {
            return Ok(vec![]);
        }
        if let Some(game) = parse_epic(&bounded_text(&path)?) {
            games.push(game);
        }
    }
    Ok(games)
}

fn imported(id: String, name: &str, platform: &str, launch: Launch, folder: &Path) -> Game {
    Game {
        id,
        name: name.into(),
        platform: platform.into(),
        installed: folder.is_dir(),
        added: now(),
        favorite: false,
        hidden: false,
        seconds: 0,
        last_played: None,
        config: Config {
            profiles: Vec::new(),
            pinned: false,
            notes: String::new(),
            launch,
            directory: Some(folder.to_string_lossy().into_owned()),
            process: None,
            description: String::new(),
            tags: vec![],
            cover: None,
            background: None,
            size: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_playtime_reads_only_the_active_or_most_recent_account() {
        let root = std::env::temp_dir().join(format!("nyvex-steam-time-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("config")).unwrap();
        fs::write(
            root.join("config/loginusers.vdf"),
            r#"
            "users" {
              "76561197960265729" { "MostRecent" "0" }
              "76561197960265730" { "MostRecent" "1" }
            }
        "#,
        )
        .unwrap();
        for (account, minutes) in [(1, 30), (2, 7500)] {
            let config = root
                .join("userdata")
                .join(account.to_string())
                .join("config");
            fs::create_dir_all(&config).unwrap();
            fs::write(
                config.join("localconfig.vdf"),
                format!(
                    r#"
                "UserLocalConfigStore" {{ "Software" {{ "Valve" {{ "steam" {{ "apps" {{
                    "730" {{ "Playtime" "{minutes}" "Playtime2w" "5" }}
                    "570" {{ "Playtime" "0" }}
                    "440" {{ "Playtime2w" "2" }}
                    "270" {{ "Playtime" "-2" }}
                }} }} }} }} }}
            "#
                ),
            )
            .unwrap();
        }
        assert_eq!(
            steam_playtime_from(&root, None),
            Some(HashMap::from([(730, 450_000), (570, 0)]))
        );
        assert_eq!(
            steam_playtime_from(&root, Some(1)),
            Some(HashMap::from([(730, 1800), (570, 0)]))
        );
        assert_eq!(steam_playtime_from(&root, Some(3)), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn steam_manifest_has_stable_id_and_install_size() {
        let game = parse_steam(r#""AppState" { "appid" "123" "name" "Example" "installdir" "Game" "SizeOnDisk" "100" "StateFlags" "4" }"#, Path::new("steamapps")).unwrap();
        assert_eq!(game.id, "steam:123");
        assert_eq!(game.config.size, Some(100));
        assert_eq!(
            game.config.launch.uri().as_deref(),
            Some("steam://rungameid/123")
        );
    }

    #[test]
    fn epic_manifest_validates_protocol_fields() {
        let text = r#"{"AppName":"Example","DisplayName":"One","InstallLocation":"/library/game","LaunchExecutable":"Game.exe","CatalogNamespace":"abc","CatalogItemId":"def"}"#;
        let absolute = std::env::temp_dir().join("nyvex-epic-test");
        let text = text.replace(
            "\"/library/game\"",
            &serde_json::to_string(&absolute).unwrap(),
        );
        let game = parse_epic(&text).unwrap();
        assert!(game
            .config
            .launch
            .uri()
            .unwrap()
            .contains("abc%3Adef%3AExample?action=launch"));
        assert!(parse_epic(&text.replace("\"Example\"", "\"bad?path\"")).is_none());
        let incomplete = text.replacen('{', r#"{"bIsIncompleteInstall":true,"#, 1);
        assert!(parse_epic(&incomplete).is_none());
    }
}
