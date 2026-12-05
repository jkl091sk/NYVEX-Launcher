import { Download, Gamepad2, Info, Languages, Palette, Settings2, Shield } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, defaults, desktop, type Settings as SettingsModel } from "./api";
import { useActions, useData } from "./data";
import { ScanButton } from "./Library";
import { Appearance, Language, Platforms } from "./Preferences";
import { useStore } from "./state";
import Updates from "./Updates";

const sections = [
  ["general", Settings2], ["appearance", Palette], ["library", Gamepad2],
  ["language", Languages], ["privacy", Shield], ["updates", Download], ["about", Info],
] as const;

export default function Settings() {
  const { t } = useTranslation();
  const { settings } = useData();
  const { act, save } = useActions();
  const notify = useStore((s) => s.notify);
  const backup = () => act(async () => { if (await api.backup()) notify(t("backupSaved")); });
  const restore = () => act(async () => { if (await api.restore()) notify(t("backupRestored")); },
    ["games", "collections", "sessions", "running"]);
  const dialog = useStore((s) => s.setDialog);
  const [params, setParams] = useSearchParams();
  const tab = sections.find(([key]) => key === params.get("section"))?.[0] ?? "general";
  const confirm = (key: string, action: () => Promise<unknown>) =>
    dialog({ kind: "confirm", text: t(key), action });
  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label={t("settings")}>
        {sections.map(([it, Icon]) => (
          <button
            className={"chip " + (it === tab ? "on" : "")}
            aria-pressed={it === tab}
            key={it}
            onClick={() => setParams({ section: it })}
          >
            <Icon size={17} aria-hidden="true" />{t(it)}
          </button>
        ))}
      </nav>
      <section className="panel settings-panel">
        <h2 className="settings-section-title">{t(tab)}</h2>
        {tab === "general" && (
          <>
            <label className="set">
              {t("closeTray")}
              <input
                type="checkbox"
                checked={settings.close_to_tray}
                disabled={!desktop}
                onChange={(e) => void save({ close_to_tray: e.target.checked })}
              />
            </label>
            <label className="set">
              {t("startupPage")}
              <select
                value={settings.startup}
                disabled={!desktop}
                onChange={(e) =>
                  void save({
                    startup: e.target.value as SettingsModel["startup"],
                  })
                }
              >
                <option value="/">{t("home")}</option>
                <option value="/library">{t("library")}</option>
              </select>
            </label>
            <label className="set">
              {t("polling")}
              <select
                value={settings.polling}
                disabled={!desktop}
                onChange={(e) => void save({ polling: Number(e.target.value) })}
              >
                {[2, 3, 5, 10, 15, 30].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {tab === "appearance" && (
          <fieldset disabled={!desktop}>
            <Appearance />
          </fieldset>
        )}
        {tab === "language" && (
          <fieldset disabled={!desktop}>
            <Language />
          </fieldset>
        )}
        {tab === "library" && (
          <>
            <h2>{t("platforms")}</h2>
            <Platforms />
            <label className="set">
              {t("startupScan")}
              <input
                type="checkbox"
                disabled={!desktop}
                checked={settings.scan_on_start}
                onChange={(e) => void save({ scan_on_start: e.target.checked })}
              />
            </label>
            <div className="hero-actions">
              <ScanButton />
            </div>
          </>
        )}
        {tab === "privacy" && (
          <>
            <label className="set">
              <span>{t("onlineArt")}<small className="setting-description">{t("onlineArtHelp")}</small></span>
              <input
                type="checkbox"
                disabled={!desktop}
                checked={settings.online_art}
                onChange={(e) => void save({ online_art: e.target.checked })}
              />
            </label>
            <div className="backup-controls">
              <h3>{t("backupHeading")}</h3>
              <p className="mut">{t("backupDescription")}</p>
              <div className="hero-actions">
                <button className="btn" disabled={!desktop} onClick={() => void backup()}>{t("saveBackup")}</button>
                <button className="btn g" disabled={!desktop} onClick={() => confirm("restoreConfirm", restore)}>{t("restoreBackup")}</button>
              </div>
            </div>
            <div className="hero-actions">
              <button
                className="btn g"
                disabled={!desktop}
                onClick={() =>
                  confirm("clearArtConfirm", () =>
                    act(api.clearArt, ["games"], "done"),
                  )
                }
              >
                {t("clearArt")}
              </button>
              <button
                className="btn g"
                disabled={!desktop}
                onClick={() =>
                  confirm("clearHistoryConfirm", () =>
                    act(api.clearHistory, ["games", "sessions", "launch-history"], "done"),
                  )
                }
              >
                {t("clearHistory")}
              </button>
              <button
                className="btn g"
                disabled={!desktop}
                onClick={() => void act(api.exportData)}
              >
                {t("export")}
              </button>
              <button
                className="btn g"
                disabled={!desktop}
                onClick={() =>
                  confirm("resetConfirm", () =>
                    save({ ...defaults, onboarded: true }, true),
                  )
                }
              >
                {t("reset")}
              </button>
            </div>
          </>
        )}
        {tab === "updates" && <Updates />}
        {tab === "about" && (
          <>
            <h2>NYVEX Launcher</h2>
            <p>{t("version", { version: "1.4.0" })}</p>
            <p className="mut">{t("welcome")}</p>
          </>
        )}
      </section>
    </div>
  );
}
