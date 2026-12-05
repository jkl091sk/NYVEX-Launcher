import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, desktop, type Game, type LaunchProfile } from "./api";
import { useActions } from "./data";
import { moment } from "./Library";

export function LaunchProfiles({ game, busy }: { game: Game; busy: boolean }) {
  const { t } = useTranslation();
  const { act, launch } = useActions();
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const profiles = game.config.profiles ?? [];
  const save = async (next: LaunchProfile[]) => {
    setSaving(true);
    try {
      if (await act(() => api.launchProfiles(game.id, next), ["games"], "saved")) setEditing(null);
    } finally {
      setSaving(false);
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = String(values.get("name")).trim();
    const args = String(values.get("args")).split(/\r?\n/).filter(Boolean);
    const updated = profiles.map((profile) => profile.name === editing ? { name, args } : profile);
    void save(editing === "" ? [...updated, { name, args }] : updated);
  };
  const current = profiles.find((profile) => profile.name === editing);
  return <section className="panel">
    <div className="feature-heading">
      <h2>{t("launchProfiles")}</h2>
      <button className="btn g" disabled={!desktop || saving || profiles.length >= 12} onClick={() => setEditing("")}><Plus />{t("newProfile")}</button>
    </div>
    {profiles.length === 0 && <p className="mut">{t("noProfiles")}</p>}
    {profiles.map((profile) => <div className="feature-row" key={profile.name}>
      <strong>{profile.name}</strong>
      <div className="inline">
        <button className="btn g" disabled={!desktop || busy || !game.installed} aria-label={t("playProfile", { name: profile.name })} onClick={() => void launch(game.id, profile.name)}><Play />{t("play")}</button>
        <button className="btn g" disabled={saving} onClick={() => setEditing(profile.name)}>{t("edit")}</button>
        <button className="ib" disabled={saving} aria-label={t("removeProfile", { name: profile.name })} onClick={() => void save(profiles.filter((entry) => entry.name !== profile.name))}><Trash2 /></button>
      </div>
    </div>)}
    {editing !== null && <form className="profile-form" key={editing} onSubmit={submit}>
      <label>{t("profileName")}<input name="name" required maxLength={40} defaultValue={current?.name} /></label>
      <label>{t("profileArguments")}<textarea name="args" rows={3} defaultValue={current?.args.join("\n")} /></label>
      <div className="inline">
        <button className="btn" disabled={saving}>{t("save")}</button>
        <button className="btn g" type="button" disabled={saving} onClick={() => setEditing(null)}>{t("cancel")}</button>
      </div>
    </form>}
  </section>;
}

export function LaunchHistory({ gameId }: { gameId: string }) {
  const { t, i18n } = useTranslation();
  const query = useQuery({
    queryKey: ["launch-history", gameId],
    queryFn: () => api.launchHistory(gameId),
    enabled: desktop,
  });
  if (!desktop) return null;
  return <section className="panel">
    <h2>{t("launchHistory")}</h2>
    {query.isPending ? <p role="status" className="mut">{t("loading")}</p>
      : query.isError ? <div className="inline"><p role="alert">{t("storageError")}</p><button className="btn g" onClick={() => void query.refetch()}>{t("retry")}</button></div>
      : !query.data.length ? <p className="mut">{t("noLaunchHistory")}</p>
      : <div className="launch-history">{query.data.map((attempt) => <div className="feature-row" key={attempt.id}>
        <span><strong>{moment(attempt.started, i18n.language)}</strong>{attempt.profile && <small className="mut"> · {attempt.profile}</small>}</span>
        <span className={attempt.status === "launchDispatched" ? "mut" : "launch-error"}>{t(attempt.status, { defaultValue: t("unknown") })}</span>
      </div>)}</div>}
  </section>;
}
