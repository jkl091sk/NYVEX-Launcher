import { useTranslation } from "react-i18next";
import type { Settings as SettingsModel } from "./api";
import { useActions, useData } from "./data";

export function Appearance({ basic = false }: { basic?: boolean }) {
  const { t } = useTranslation();
  const { settings } = useData();
  const { save } = useActions();
  const theme = (value: string) =>
    void save({ theme: value as SettingsModel["theme"] });
  return (
    <>
      <label className="set">
        {t("theme")}
        <select value={settings.theme} onChange={(e) => theme(e.target.value)}>
          {(["dark", "light", "system"] as const).map((it) => (
            <option key={it} value={it}>
              {t(it)}
            </option>
          ))}
        </select>
      </label>
      {!basic && (
        <>
          <label className="set">
            {t("accent")}
            <input
              type="color"
              value={settings.accent}
              onChange={(e) => void save({ accent: e.target.value })}
            />
          </label>
          <label className="set">
            {t("animations")}
            <input
              type="checkbox"
              checked={settings.animations}
              onChange={(e) => void save({ animations: e.target.checked })}
            />
          </label>
          <label className="set">
            {t("cardSize")}
            <select
              value={settings.card_size}
              onChange={(e) => void save({ card_size: Number(e.target.value) })}
            >
              {[120, 140, 160, 180, 200, 220, 240].map((v) => (
                <option key={v} value={v}>
                  {v} px
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  );
}

export function Language() {
  const { t } = useTranslation();
  const { settings } = useData();
  const { save } = useActions();
  return (
    <label className="set">
      {t("language")}
      <select
        lang={settings.language}
        value={settings.language}
        onChange={(e) =>
          void save({ language: e.target.value as SettingsModel["language"] })
        }
      >
        <option lang="en" value="en">
          English
        </option>
        <option lang="uk" value="uk">
          Українська
        </option>
      </select>
    </label>
  );
}

export function Platforms() {
  const { t } = useTranslation();
  const { platforms, settings } = useData();
  const { save } = useActions();
  return (
    <>
      {platforms.map((p) => {
        const provider =
          p.name === "Steam" ? "steam" : p.name === "Epic" ? "epic" : null;
        return (
          <div className="set" key={p.name}>
            <div>
              <b>{p.name}</b>
              <div className="mut sm">
                {t(p.capability)}
                {provider && " · " + t(p.detected ? "found" : "notFound")}
              </div>
            </div>
            {provider && (
              <input
                type="checkbox"
                aria-label={p.name}
                checked={settings[provider]}
                onChange={(e) => void save({ [provider]: e.target.checked })}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
