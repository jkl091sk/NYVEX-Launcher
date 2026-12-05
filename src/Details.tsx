import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Clock3, FolderOpen, Heart, Play, Plus, Sparkles, Activity } from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, desktop, type Game } from "./api";
import { useActions, useData } from "./data";
import {
  Art,
  collectionPath,
  Library,
  moment,
  Stat,
  useFormat,
} from "./Library";
import { steamSeconds, smartCollections, smartMembers } from "./games";
import { GameNotes } from "./GameNotes";
import { LaunchHistory, LaunchProfiles } from "./LaunchTools";
import { useStore } from "./state";

export function Details() {
  const { id } = useParams();
  const { state } = useLocation();
  const from = typeof state?.from === "string" ? state.from : "";
  const back = /^(?:\/|\/(?:library|favorites|recent|statistics|collections(?:\/[^/]+)?))$/.test(from) ? from : "/library";
  const { t, i18n } = useTranslation();
  const { games, running, settings, collections, steamPlaytime } = useData();
  const { act, launch } = useActions();
  const pending = useStore((s) => id ? Boolean(s.launching[id]) : false);
  const { bytes, duration } = useFormat();
  const navigate = useNavigate();
  const dialog = useStore((s) => s.setDialog);
  const sessionQuery = useQuery({
    queryKey: ["sessions"],
    queryFn: api.sessions,
    enabled: desktop,
  });
  const game = games.find((g) => g.id === id);
  if (!game)
    return (
      <div className="emp">
        <h2>{t("noResults")}</h2>
        <Link className="btn g" to={back}>
          {t("back")}
        </Link>
      </div>
    );
  const active = running.includes(game.id);
  const steamTime = steamSeconds(game, steamPlaytime);
  const banner = game.config.background ?? game.config.cover;
  const sessions = (sessionQuery.data ?? []).filter(
    (s) => s.game_id === game.id,
  );
  const artwork = (background: boolean, download: boolean) =>
    void act(
      () => (download ? api.fetchArt : api.importArt)(game.id, background),
      ["games"],
    );
  return (
    <div className="stack">
      <div>
        <Link className="btn g" to={back}>
          <ArrowLeft />
          {t("back")}
        </Link>
      </div>
      <div className="hero game-detail-hero">
        {banner && <Art key={banner} path={banner} fallback={game.config.cover ?? undefined} />}
        <div className="detail-feature">
          {game.config.background && game.config.cover && (
            <div className="cv detail-cover">
              <Art key={game.config.cover} path={game.config.cover} />
            </div>
          )}
          <div className="hero-content">
            <div className="eyebrow">
              <span className="badge">{game.platform}</span>
              <span className="badge">
                {t(
                  active
                    ? "running"
                    : game.installed
                      ? "installed"
                      : "uninstalled",
                )}
              </span>
            </div>
            <h3>{game.name}</h3>
            {game.config.description && <p>{game.config.description}</p>}
            <div className="hero-actions">
              <button
                className="btn"
                disabled={!game.installed || active || pending}
                onClick={() => void launch(game.id)}
              >
                <Play />
                {t(pending ? "launchPending" : "play")}
              </button>
              {game.platform === "Standalone" && (
                <button className="btn g" onClick={() => dialog({ kind: "game", game })}>
                  {t("launchOptions")}
                </button>
              )}
              {game.config.launch.kind === "steam" && (
                <button className="btn g" onClick={() => void act(() => api.storePage(game.id))}>
                  <ArrowUpRight />{t("storePage")}
                </button>
              )}
              <button
                className="btn g"
                aria-pressed={game.favorite}
                onClick={() =>
                  void act(
                    () => api.flags(game.id, { favorite: !game.favorite }),
                    ["games"],
                  )
                }
              >
                <Heart fill={game.favorite ? "currentColor" : "none"} />
                {t(game.favorite ? "unfavorite" : "favorite")}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="stats">
        {game.config.launch.kind === "steam" && (
          <Stat value={steamTime == null ? t("na") : duration(steamTime)} label={t("steamPlaytime")} />
        )}
        <Stat value={duration(game.seconds)} label={t("nyvexPlaytime")} />
        <Stat
          value={
            game.last_played
              ? moment(game.last_played, i18n.language)
              : t("never")
          }
          label={t("lastPlayed")}
        />
        <Stat
          value={sessionQuery.isError ? t("na") : sessions.length}
          label={t("sessions")}
        />
        {game.config.size != null && (
          <Stat value={bytes(game.config.size)} label={t("size")} />
        )}
      </div>
      <section className="panel">
        <h2>{t("game")}</h2>
        {game.config.directory && (
          <p className="mut">{game.config.directory}</p>
        )}
        {game.config.tags.length > 0 && (
          <p className="mut">{game.config.tags.join(" · ")}</p>
        )}
        <div className="hero-actions">
          {game.installed && game.config.directory && (
            <button
              className="btn g"
              onClick={() => void act(() => api.installation(game.id))}
            >
              <FolderOpen />
              {t("openFolder")}
            </button>
          )}
          <button
            className="btn g"
            onClick={() =>
              void act(
                () => api.flags(game.id, { hidden: !game.hidden }),
                ["games"],
              )
            }
          >
            {t(game.hidden ? "unhide" : "hide")}
          </button>
          {game.platform === "Standalone" && (
            <>
              <button
                className="btn g"
                onClick={() => dialog({ kind: "game", game })}
              >
                {t("edit")}
              </button>
              <button
                className="btn g"
                onClick={() =>
                  dialog({
                    kind: "confirm",
                    text: t("removeConfirm"),
                    action: async () => {
                      if (
                        await act(
                          () => api.remove(game.id),
                          ["games", "collections", "sessions"],
                        )
                      )
                        navigate("/library");
                    },
                  })
                }
              >
                {t("remove")}
              </button>
            </>
          )}
        </div>
      </section>
      {game.config.launch.kind === "executable" && <LaunchProfiles key={game.id} game={game} busy={active || pending} />}
      <GameNotes key={game.id} gameId={game.id} notes={game.config.notes ?? ""} />
      <LaunchHistory gameId={game.id} />
      <div className="two">
        <section className="panel">
          <h2>{t("artwork")}</h2>
          <div className="inline">
            <button className="btn g" onClick={() => artwork(false, false)}>
              {t("importCover")}
            </button>
            <button className="btn g" onClick={() => artwork(true, false)}>
              {t("importBackground")}
            </button>
            {settings.online_art && game.platform === "Steam" && (
              <>
                <button className="btn g" onClick={() => artwork(false, true)}>
                  {t("downloadCover")}
                </button>
                <button className="btn g" onClick={() => artwork(true, true)}>
                  {t("downloadBackground")}
                </button>
              </>
            )}
          </div>
        </section>
        <section className="panel">
          <h2>
            {t("collections")}{" "}
            <button
              className="ib"
              title={t("createCollection")}
              onClick={() => dialog({ kind: "collection" })}
            >
              <Plus />
            </button>
          </h2>
          {!collections.length && <p className="mut">{t("noCollections")}</p>}
          {collections.map((c) => (
            <label key={c.id} className="set">
              {c.name}
              <input
                type="checkbox"
                checked={c.games.includes(game.id)}
                onChange={(e) =>
                  void act(
                    () => api.collectionMember(c.id, game.id, e.target.checked),
                    ["collections"],
                  )
                }
              />
            </label>
          ))}
        </section>
      </div>
      <section className="panel">
        <h2>{t("recentSessions")}</h2>
        {sessionQuery.isError ? (
          <p className="mut">{t("storageError")}</p>
        ) : sessions.length === 0 ? (
          <p className="mut">{t("noSessions")}</p>
        ) : (
          sessions.slice(0, 12).map((s) => (
            <div className="kv" key={s.started}>
              {moment(s.started, i18n.language)}
              <span>{duration(s.seconds)}</span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

export function Collections() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { collections, games, running, steamPlaytime } = useData();
  const dialog = useStore((s) => s.setDialog);
  const { act } = useActions();
  const navigate = useNavigate();
  const smart = smartCollections.find((kind) => kind === id);
  if (smart) {
    return (
      <>
        <div className="toolbar"><Link className="btn g" to="/collections"><ArrowLeft />{t("back")}</Link></div>
        <h2>{t(smart)}</h2>
        <Library key={smart} collectionId={smart} members={smartMembers(smart, games, running, steamPlaytime)} />
      </>
    );
  }
  const selected = collections.find((c) => c.id === id);
  if (selected) {
    return (
      <>
        <div className="toolbar">
          <Link className="btn g" to="/collections">
            <ArrowLeft />
            {t("back")}
          </Link>
          <button
            className="btn g"
            onClick={() => dialog({ kind: "collection", collection: selected })}
          >
            {t("editCollection")}
          </button>
          <button
            className="btn g"
            onClick={() =>
              dialog({
                kind: "confirm",
                text: t("deleteCollectionConfirm"),
                action: async () => {
                  if (
                    await act(
                      () => api.deleteCollection(selected.id),
                      ["collections"],
                    )
                  )
                    navigate("/collections");
                },
              })
            }
          >
            {t("deleteCollection")}
          </button>
        </div>
        <h2>{selected.name}</h2>
        <Library key={selected.id} collectionId={selected.id} members={selected.games} />
      </>
    );
  }
  return (
    <>
      <div className="toolbar">
        <button
          className="btn"
          disabled={!desktop}
          onClick={() => dialog({ kind: "collection" })}
        >
          <Plus />
          {t("createCollection")}
        </button>
      </div>
      <section className="smart-section">
        <h2>{t("smartCollections")}</h2>
        <div className="smart-grid">
          {smartCollections.map((kind, index) => {
            const Icon = [Sparkles, Clock3, Activity][index];
            return <Link className="smart-tile" to={collectionPath(kind)} key={kind}>
              <span className="smart-icon"><Icon size={19} aria-hidden="true" /></span>
              <div><strong>{t(kind)}</strong><p>{t(`${kind}-description`)}</p></div>
              <span className="smart-count">{smartMembers(kind, games, running, steamPlaytime).length}</span>
            </Link>;
          })}
        </div>
      </section>
      {collections.length === 0 && (
        <div className="emp">
          <h2>{t("noCollections")}</h2>
        </div>
      )}
      <div
        className="grid"
        style={{ gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))" }}
      >
        {collections.map((c) => (
          <Link
            className="coll"
            key={c.id}
            to={collectionPath(c.id)}
            style={{
              background:
                "linear-gradient(135deg,color-mix(in srgb," +
                c.color +
                " 35%,var(--sf)),var(--sf))",
            }}
          >
            <div className="st2" aria-hidden>
              {c.games
                .map((id) => games.find((g) => g.id === id))
                .filter((g): g is Game => Boolean(g))
                .slice(0, 3)
                .map((g) => (
                  <span className="th" key={g.id}>
                    {g.name[0]}
                    {g.config.cover && (
                      <Art key={g.config.cover} path={g.config.cover} />
                    )}
                  </span>
                ))}
            </div>
            <b>{c.name}</b>
            <span className="mut sm">
              {t("count", { count: c.games.length })}
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
