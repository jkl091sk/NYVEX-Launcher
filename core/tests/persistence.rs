use nyvex_core::{tracking, Db, Manual, Settings};
use std::{collections::HashSet, fs, path::PathBuf};

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let folder = std::env::temp_dir().join(format!("nyvex-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("Fixture.exe"), []).unwrap();
        Self(folder)
    }

    fn manual(&self) -> Manual {
        Manual {
            path: self.0.join("Fixture.exe").to_string_lossy().into_owned(),
            name: "Fixture".into(),
            directory: None,
            args: vec!["--test".into()],
            description: String::new(),
            tags: vec!["Fixture".into()],
            process: None,
        }
    }

    fn db(&self) -> Db {
        Db::open(self.0.join("library.sqlite3")).unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn reopening_preserves_user_library_and_preferences() {
    let fixture = Fixture::new();
    let db = fixture.db();
    let game = db.add_manual(fixture.manual(), None).unwrap();
    assert!(db.add_manual(fixture.manual(), None).is_err());
    db.flags(&game.id, Some(true), None).unwrap();
    db.save_collection(None, "Test", "#AF2BBF").unwrap();
    let id = db.collections().unwrap()[0].id.clone();
    db.collection_member(&id, &game.id, true).unwrap();
    db.save_settings(Settings {
        language: "uk".into(),
        ..Settings::default()
    })
    .unwrap();
    drop(db);
    let db = fixture.db();
    assert!(db.game(&game.id).unwrap().favorite);
    assert_eq!(db.settings().unwrap().language, "uk");
    assert_eq!(db.collections().unwrap()[0].games, vec![game.id.clone()]);
    db.remove(&game.id).unwrap();
    assert!(fixture.0.join("Fixture.exe").exists());
    assert!(db.collections().unwrap()[0].games.is_empty());
}

#[test]
fn active_sessions_do_not_duplicate_and_recover_from_last_observation() {
    let fixture = Fixture::new();
    let mut db = fixture.db();
    let game = db.add_manual(fixture.manual(), None).unwrap();
    let running = HashSet::from([game.id.clone()]);
    assert_eq!(
        tracking::reconcile(&mut db, &running, 10).unwrap().0.len(),
        1
    );
    assert!(tracking::reconcile(&mut db, &running, 13)
        .unwrap()
        .0
        .is_empty());
    assert!(db.sessions(0).unwrap().is_empty());
    drop(db);
    let mut db = fixture.db();
    assert_eq!(db.sessions(0).unwrap()[0].seconds, 3);
    tracking::reconcile(&mut db, &running, 20).unwrap();
    assert_eq!(
        tracking::reconcile(&mut db, &HashSet::new(), 25).unwrap().1,
        vec![game.id.clone()]
    );
    assert_eq!(db.game(&game.id).unwrap().seconds, 8);
}

#[test]
fn validates_arguments_process_names_and_preference_bounds() {
    let fixture = Fixture::new();
    let db = fixture.db();
    let mut entry = fixture.manual();
    entry.args.push("invalid\0argument".into());
    assert!(db.add_manual(entry, None).is_err());
    let mut entry = fixture.manual();
    entry.process = Some("../Other.exe".into());
    assert!(db.add_manual(entry, None).is_err());
    assert!(db
        .save_settings(Settings {
            polling: 0,
            ..Settings::default()
        })
        .is_err());
    assert!(db
        .save_settings(Settings {
            accent: "url(123)".into(),
            ..Settings::default()
        })
        .is_err());
}

#[test]
fn restoring_a_library_twice_preserves_collections_and_session_totals() {
    let source = Fixture::new();
    let mut db = source.db();
    let game = db.add_manual(source.manual(), None).unwrap();
    db.flags(&game.id, Some(true), None).unwrap();
    db.save_collection(None, "Favorites", "#AF2BBF").unwrap();
    let collection = db.collections().unwrap().remove(0);
    db.collection_member(&collection.id, &game.id, true)
        .unwrap();
    tracking::reconcile(&mut db, &HashSet::from([game.id.clone()]), 10).unwrap();
    tracking::reconcile(&mut db, &HashSet::new(), 25).unwrap();

    let destination = Fixture::new();
    let mut restored = destination.db();
    for _ in 0..2 {
        let backup = serde_json::to_vec(&db.library_backup().unwrap()).unwrap();
        restored
            .merge_library_backup(serde_json::from_slice(&backup).unwrap())
            .unwrap();
    }
    assert!(restored.game(&game.id).unwrap().favorite);
    assert_eq!(restored.game(&game.id).unwrap().seconds, 15);
    assert_eq!(restored.collections().unwrap()[0].games, vec![game.id]);
    assert_eq!(restored.sessions(0).unwrap().len(), 1);
}

#[test]
fn launch_profiles_survive_edits_and_backup_and_history_is_bounded() {
    use nyvex_core::launch_history::LaunchProfile;

    let source = Fixture::new();
    let mut db = source.db();
    let game = db.add_manual(source.manual(), None).unwrap();
    db.save_launch_profiles(
        &game.id,
        vec![LaunchProfile {
            name: "Windowed".into(),
            args: vec!["--windowed".into()],
        }],
    )
    .unwrap();
    let edited = db.add_manual(source.manual(), Some(&game.id)).unwrap();
    assert_eq!(edited.config.profiles[0].args, ["--windowed"]);
    for timestamp in 1..=55 {
        db.record_launch(&game.id, timestamp, Some("Windowed"), "launchDispatched")
            .unwrap();
    }
    let history = db.launch_history(&game.id).unwrap();
    assert_eq!(history.len(), 50);
    assert_eq!(history[0].started, 55);
    assert_eq!(history[49].started, 6);

    let target = Fixture::new();
    let mut restored = target.db();
    restored
        .merge_library_backup(db.library_backup().unwrap())
        .unwrap();
    assert_eq!(
        restored.game(&game.id).unwrap().config.profiles[0].name,
        "Windowed"
    );
    db.remove(&game.id).unwrap();
    assert!(db.launch_history(&game.id).unwrap().is_empty());
}

#[test]
fn opening_a_v1_database_preserves_existing_games() {
    let fixture = Fixture::new();
    let path = fixture.0.join("library.sqlite3");
    let legacy = rusqlite::Connection::open(&path).unwrap();
    legacy
        .execute_batch(include_str!("../migrations/001.sql"))
        .unwrap();
    let game = fixture.manual().game().unwrap();
    let mut config = serde_json::to_value(&game.config).unwrap();
    config.as_object_mut().unwrap().remove("profiles");
    legacy
        .execute(
            "INSERT INTO games(id,name,platform,config,added) VALUES (?1,?2,?3,?4,?5)",
            rusqlite::params![
                game.id,
                game.name,
                game.platform,
                config.to_string(),
                game.added
            ],
        )
        .unwrap();
    drop(legacy);

    let db = fixture.db();
    assert!(db.game(&game.id).unwrap().config.profiles.is_empty());
    assert!(db.launch_history(&game.id).unwrap().is_empty());
}

#[test]
fn personalization_survives_game_edits_and_merges_without_overwriting_notes() {
    let fixture = Fixture::new();
    let mut db = fixture.db();
    let game = db.add_manual(fixture.manual(), None).unwrap();
    db.personalize(&game.id, Some(true), Some("Settings for co-op".into()))
        .unwrap();
    assert!(db
        .personalize(&game.id, None, Some("x".repeat(4001)))
        .is_err());
    let edited = db.add_manual(fixture.manual(), Some(&game.id)).unwrap();
    assert!(edited.config.pinned);
    assert_eq!(edited.config.notes, "Settings for co-op");
    let backup = db.library_backup().unwrap();
    db.personalize(&game.id, Some(false), Some("Current note".into()))
        .unwrap();
    db.merge_library_backup(backup).unwrap();
    let restored = db.game(&game.id).unwrap();
    assert!(restored.config.pinned);
    assert_eq!(restored.config.notes, "Current note");
}
