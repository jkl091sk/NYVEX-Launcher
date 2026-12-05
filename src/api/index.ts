import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export type Launch =
  | {
      kind: "executable";
      path: string;
      directory: string | null;
      args: string[];
    }
  | { kind: "steam"; app_id: number }
  | { kind: "epic"; app: string };

export type SteamPlaytime = Partial<Record<number, number>>;

export interface LaunchProfile { name: string; args: string[] }
export interface LaunchAttempt { id: number; started: number; profile: string | null; status: string }

export interface Game {
  id: string;
  name: string;
  platform: string;
  installed: boolean;
  favorite: boolean;
  hidden: boolean;
  added: number;
  seconds: number;
  last_played: number | null;
  config: {
    launch: Launch;
    profiles?: LaunchProfile[];
    pinned?: boolean;
    notes?: string;
    directory: string | null;
    process: string | null;
    description: string;
    tags: string[];
    cover: string | null;
    background: string | null;
    size: number | null;
  };
}
export interface Settings {
  language: "en" | "uk";
  theme: "dark" | "light" | "system";
  accent: string;
  collapsed: boolean;
  animations: boolean;
  close_to_tray: boolean;
  scan_on_start: boolean;
  steam: boolean;
  epic: boolean;
  online_art: boolean;
  auto_update_check: boolean;
  onboarded: boolean;
  card_size: number;
  startup: "/" | "/library";
  polling: number;
}
export const defaults: Settings = {
  language: "en",
  theme: "dark",
  accent: "#AF2BBF",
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
  startup: "/",
  polling: 3,
};
export interface Manual {
  name: string;
  path: string;
  directory: string | null;
  args: string[];
  process: string | null;
  description: string;
  tags: string[];
}
export interface Collection {
  id: string;
  name: string;
  color: string;
  games: string[];
}
export interface Session {
  game_id: string;
  started: number;
  ended: number;
  seconds: number;
}
export interface Provider {
  name: string;
  capability: "automatic" | "manual";
  detected: boolean;
}
export interface Metrics {
  cpu: number;
  cores: number[];
  cpu_name: string;
  gpu_name: string | null;
  ram_used: number;
  ram_total: number;
  ram_available: number;
  uptime: number;
  os: string;
  disks: Array<{ name: string; used: number; total: number }>;
}

export const desktop = isTauri();
const call = <T>(command: string, args?: Record<string, unknown>) =>
  desktop ? invoke<T>(command, args) : Promise.reject("unsupported");

export const imageUrl = (path: string) => convertFileSrc(path);
export const api = {
  steamPlaytime: () => call<SteamPlaytime>("get_steam_playtime"),
  updaterAvailable: () => call<boolean>("updater_available"),
  settings: () => call<Settings>("get_settings"),
  saveSettings: (settings: Settings) =>
    call<Settings>("update_settings", { settings }),
  games: () => call<Game[]>("get_games"),
  running: () => call<string[]>("get_running_games"),
  platforms: () => call<Provider[]>("get_platforms"),
  scan: () => call<void>("scan_games"),
  cancelScan: () => call<void>("cancel_scan"),
  add: (manual: Manual, id?: string) => call<Game>("add_game", { manual, id }),
  remove: (id: string) => call<void>("remove_game", { id }),
  flags: (id: string, flags: { favorite?: boolean; hidden?: boolean }) =>
    call<void>("set_game_flags", { id, ...flags }),
  personalize: (id: string, patch: { pinned?: boolean; notes?: string }) =>
    call<void>("personalize_game", { id, ...patch }),
  launch: (id: string, profile?: string) => call<void>("launch_game", profile ? { id, profile } : { id }),
  launchProfiles: (id: string, profiles: LaunchProfile[]) => call<void>("save_launch_profiles", { id, profiles }),
  launchHistory: (id: string) => call<LaunchAttempt[]>("get_launch_history", { id }),
  storePage: (id: string) => call<void>("open_store_page", { id }),
  backup: () => call<boolean>("save_library_backup"),
  restore: () => call<boolean>("restore_library_backup"),
  installation: (id: string) => call<void>("open_installation", { id }),
  sessions: () => call<Session[]>("get_game_sessions"),
  clearHistory: () => call<void>("clear_history"),
  collections: () => call<Collection[]>("get_collections"),
  saveCollection: (name: string, color: string, id?: string) =>
    call<void>("save_collection", { id, name, color }),
  deleteCollection: (id: string) => call<void>("delete_collection", { id }),
  collectionMember: (collection: string, game: string, include: boolean) =>
    call<void>("set_collection_member", { collection, game, include }),
  metrics: () => call<Metrics>("get_system_metrics"),
  importArt: (id: string, background: boolean) =>
    call<void>("import_game_artwork", { id, background }),
  fetchArt: (id: string, background: boolean) =>
    call<void>("fetch_game_metadata", { id, background }),
  clearArt: () => call<void>("clear_artwork_cache"),
  exportData: () => call<void>("save_export"),
  resolveShortcut: (path: string) =>
    call<{ path: string; directory: string | null; args: string[] }>(
      "resolve_shortcut",
      { path },
    ),
  pickExe: () =>
    desktop
      ? open({
          filters: [{ name: "Windows executable", extensions: ["exe", "lnk"] }],
        })
      : Promise.reject("unsupported"),
  pickDirectory: () =>
    desktop ? open({ directory: true }) : Promise.reject("unsupported"),
};
