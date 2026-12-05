import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState, type CSSProperties } from "react";
import {
  Clock3, Download, Gamepad2, HardDrive, Heart, Layers3, Pin, PinOff, Play, Plus,
  type LucideIcon,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, desktop, imageUrl, type Game } from "./api";
import { useActions, useData } from "./data";
import { filterGames, steamSeconds } from "./games";
import { useStore, type LibraryView } from "./state";
import { PlayPicker } from "./PlayPicker";
import logo from "./assets/nyvex.svg";

export const gamePath = (id: string) => "/game/" + encodeURIComponent(id);
export const collectionPath = (id: string) =>
  "/collections/" + encodeURIComponent(id);
export const moment = (epoch: number, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(epoch * 1000);

export function useFormat() {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 1,
  });
  return {
    duration: (seconds: number) =>
      seconds >= 3600
        ? t("hours", { value: number.format(seconds / 3600) })
        : seconds >= 60
          ? t("minutes", { value: number.format(seconds / 60) })
          : t("seconds", { value: number.format(seconds) }),
    bytes: (bytes: number) =>
      new Intl.NumberFormat(i18n.language, {
        style: "unit",
        unit: bytes >= 1024 ** 3 ? "gigabyte" : "megabyte",
        maximumFractionDigits: 1,
      }).format(bytes / (bytes >= 1024 ** 3 ? 1024 ** 3 : 1024 ** 2)),
  };
}

export function Art({ path, fallback }: { path: string; fallback?: string }) {
  const [failedPaths, setFailedPaths] = useState<string[]>([]);
  const visiblePath = [path, fallback].find(
    (candidate): candidate is string => Boolean(candidate && !failedPaths.includes(candidate)),
  );
  return visiblePath ? (
    <img
      className="cover"
      src={imageUrl(visiblePath)}
      alt=""
      loading="lazy"
      onError={() => setFailedPaths((paths) => [...paths, visiblePath])}
    />
  ) : null;
}

export function Stat({
  value,
  label,
  icon: Icon,
}: {
  value: React.ReactNode;
  label: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="stat">
      <div className="stat-caption">
        {Icon && <Icon size={16} aria-hidden="true" />}
        <span className="mut">{label}</span>
      </div>
      <b>{value}</b>
    </div>
  );
}

export function GameTile({
  game,
  running,
  wide,
  list,
  steamTime,
}: {
  game: Game;
  running: boolean;
  wide?: boolean;
  list?: boolean;
  steamTime?: number;
}) {
  const { t } = useTranslation();
  const { duration } = useFormat();
  const playedTime = steamTime == null ? (game.seconds > 0 ? t("nyvexTimeShort", { time: duration(game.seconds) }) : "")
    : t("steamTimeShort", { time: duration(steamTime) });
  const navigate = useNavigate();
  const location = useLocation();
  const showDetails = () => navigate(gamePath(game.id), { state: { from: location.pathname } });
  const { act, launch } = useActions();
  const pending = useStore((s) => Boolean(s.launching[game.id]));
  const status = t(
    running ? "running" : pending ? "launchPending" : game.installed ? "installed" : "uninstalled",
  );
  const favorite = (
    <button
      className={"fv " + (game.favorite ? "on" : "")}
      aria-label={t(game.favorite ? "unfavorite" : "favorite")}
      title={t(game.favorite ? "unfavorite" : "favorite")}
      aria-pressed={game.favorite}
      onClick={() =>
        void act(
          () => api.flags(game.id, { favorite: !game.favorite }),
          ["games"],
        )
      }
    >
      <Heart />
    </button>
  );
  const [pinPending, setPinPending] = useState(false);
  const pinned = Boolean(game.config.pinned);
  const pin = (
    <button className="tile-pin" aria-label={t(pinned ? "unpinGame" : "pinGame")}
      title={t(pinned ? "unpinGame" : "pinGame")} aria-pressed={pinned} disabled={!desktop || pinPending}
      onClick={async () => {
        setPinPending(true);
        try {
          await act(() => api.personalize(game.id, { pinned: !pinned }), ["games"]);
        } finally {
          setPinPending(false);
        }
      }}>
      {pinned ? <PinOff /> : <Pin />}
    </button>
  );
  const playLabel = pending ? t("launchPending") : running ? t("running") : t("play");
  const play = (
    <button
      className={list ? "btn" : "card-play"}
      title={game.installed ? playLabel : t("uninstalled")}
      aria-label={playLabel}
      disabled={running || pending || !game.installed}
      onClick={() => void launch(game.id)}
    >
      <Play />
    </button>
  );
  const { background, cover } = game.config;
  const primaryArt = background ?? cover;
  const art = primaryArt ? (
    <Art key={JSON.stringify([primaryArt, cover])} path={primaryArt} fallback={cover ?? undefined} />
  ) : null;
  if (list) {
    return (
      <div className="lr">
        <div className="th">
          {game.name[0]}
          {art}
        </div>
        <button className="g1" onClick={showDetails}>
          {game.name}
          <div className="mut sm">
            {game.platform} · {status}
          </div>
        </button>
        {playedTime && <span className="mut sm">{playedTime}</span>}
        {pin}
        {favorite}
        {play}
      </div>
    );
  }
  return (
    <article className={"card " + (wide ? "wide" : "")} data-pinned={pinned}>
      <button
        className="card-open"
        aria-label={game.name}
        onClick={showDetails}
      />
      <div className="cv">
        <em aria-hidden>{game.name[0]}</em>
        {art}
        {pin}
        {favorite}
      </div>
      <div className="card-caption">
        <span className="ct" title={game.name}>
          {game.name}
        </span>
        <div className="card-meta">
          <span>{steamTime == null ? game.platform : playedTime}{steamTime == null && playedTime && <> · {playedTime}</>}</span>
          <span className="card-status" data-active={game.installed || running} data-running={running || pending}>{status}</span>
        </div>
      </div>
      {game.installed && play}
    </article>
  );
}

export function ScanButton() {
  const { t } = useTranslation();
  const { act } = useActions();
  const busy = useStore((s) => s.scanning);
  const setScan = useStore((s) => s.setScan);
  const scan = async () => {
    if (useStore.getState().scanning) return;
    setScan(true);
    try {
      await act(api.scan, ["games", "platforms"]);
    } finally {
      setScan(false);
    }
  };
  return (
    <button
      className="btn g"
      disabled={!desktop}
      onClick={() => void (busy ? act(api.cancelScan) : scan())}
    >
      <Download />
      {t(busy ? "cancelScan" : "scan")}
    </button>
  );
}

export function Home() {
  const { t, i18n } = useTranslation();
  const { duration } = useFormat();
  const { games, running, platforms, steamPlaytime } = useData();
  const { launch } = useActions();
  const launching = useStore((s) => s.launching);
  const navigate = useNavigate();
  const open = useStore((s) => s.setDialog);
  const visible = games.filter((g) => !g.hidden);
  const recent = visible
    .filter((g) => g.last_played)
    .sort((a, b) => (b.last_played ?? 0) - (a.last_played ?? 0));
  const pinned = visible.filter((game) => game.config.pinned);
  const added = [...visible].sort((a, b) => b.added - a.added);
  const continuing = recent.find((game) => game.installed);
  const featured = continuing ?? visible.find((game) => running.includes(game.id))
    ?? added.find((game) => game.installed)
    ?? recent[0] ?? added[0];
  const { data: sessions } = useQuery({ queryKey: ["sessions"], queryFn: api.sessions, enabled: desktop && Boolean(continuing) });
  const lastSession = sessions?.find((session) => session.game_id === continuing?.id);
  const featuredArt = featured?.config.background ?? featured?.config.cover;
  const featuredSteamTime = featured && steamSeconds(featured, steamPlaytime);
  return (
    <>
      <div className={featured ? "hero hero-featured" : "hero hero-empty"}>
        {!featured && <img className="hero-logo" src={logo} alt="" />}
        {featuredArt && <Art key={featuredArt} path={featuredArt} fallback={featured?.config.cover ?? undefined} />}
        <div className="hero-content">
          {featured && (
            <div className="eyebrow">
              {continuing && <span className="badge">{t("continue")}</span>}
              <span className="badge">{featured.platform}</span>
              <span className="mut sm">
                {featured.last_played != null && (
                  <>
                    {t("lastPlayed")}{" "}
                    {moment(featured.last_played, i18n.language)} ·{" "}
                  </>
                )}
                {featuredSteamTime != null
                  ? t("steamTimeShort", { time: duration(featuredSteamTime) })
                  : featured.seconds > 0 ? t("nyvexTimeShort", { time: duration(featured.seconds) }) : null}
              </span>
            </div>
          )}
          <h3>{featured?.name ?? t("welcome")}</h3>
          <p className="mut">
            {lastSession ? t("lastSessionDuration", { time: duration(lastSession.seconds) })
              : featured ? featured.config.description : t("emptyLibrary")}
          </p>
          <div className="hero-actions">
            {featured ? (
              <>
                <button
                  className="btn"
                  disabled={
                    !featured.installed || running.includes(featured.id) || Boolean(launching[featured.id])
                  }
                  onClick={() => void launch(featured.id)}
                >
                  <Play />
                  {t(launching[featured.id] ? "launchPending" : "play")}
                </button>
                <button
                  className="btn g"
                  onClick={() => navigate(gamePath(featured.id), { state: { from: "/" } })}
                >
                  {t("details")}
                </button>
              </>
            ) : (
              <>
                <ScanButton />
                <button
                  className="btn"
                  disabled={!desktop}
                  onClick={() => open({ kind: "game" })}
                >
                  <Plus />
                  {t("add")}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {pinned.length > 0 && <section className="home-section pinned-section">
        <h2><Pin aria-hidden="true" />{t("pinnedGames")}</h2>
        <div className="row">{pinned.map((game) => <GameTile key={game.id} game={game}
          running={running.includes(game.id)} steamTime={steamSeconds(game, steamPlaytime)} wide />)}</div>
      </section>}
      {visible.some((game) => game.installed) && <PlayPicker games={visible} running={running} steamPlaytime={steamPlaytime} />}
      {(
        [
          ["recent", recent],
          ["added", added],
          ["favorites", visible.filter((g) => g.favorite)],
        ] as const
      ).map(
        ([key, group]) =>
          group.length > 0 && (
            <section key={key} className="home-section">
              <h2>{t(key)}</h2>
              <div className="row">
                {group.slice(0, 6).map((game) => (
                  <GameTile
                    key={game.id}
                    game={game}
                    running={running.includes(game.id)}
                    steamTime={steamSeconds(game, steamPlaytime)}
                    wide
                  />
                ))}
              </div>
            </section>
          ),
      )}
      <section className="library-overview home-section">
        <h2>{t("overview")}</h2>
        <div className="stats">
          <Stat icon={Gamepad2} label={t("totalGames")} value={visible.length} />
          <Stat icon={HardDrive}
            label={t("installed")}
            value={visible.filter((g) => g.installed).length}
          />
          <Stat icon={Clock3}
            label={t("playtime")}
            value={duration(visible.reduce((sum, g) => sum + g.seconds, 0))}
          />
          <Stat icon={Layers3}
            label={t("detected")}
            value={platforms.filter((p) => p.detected).length}
          />
        </div>
      </section>
    </>
  );
}

export function Library({
  mode = "library",
  members,
  collectionId,
}: {
  mode?: "library" | "favorites" | "recent";
  members?: string[];
  collectionId?: string;
}) {
  const { t, i18n } = useTranslation();
  const { games, running, collections, settings, steamPlaytime } = useData();
  const search = useDeferredValue(useStore((s) => s.search));
  const viewKey = collectionId ? `collection:${collectionId}` : mode;
  const saved = useStore((s) => s.libraryViews[viewKey]);
  const saveView = useStore((s) => s.setLibraryView);
  const setSearch = useStore((s) => s.setSearch);
  const open = useStore((s) => s.setDialog);
  const initial: LibraryView = {
    platform: "", status: "", tag: "", collection: "", hidden: false,
    sort: mode === "recent" ? "lastPlayed" : "name",
    layout: mode === "recent" ? "list" : "grid", limit: 80,
  };
  const view = saved ?? initial;
  const platforms = Array.from(new Set(games.map((game) => game.platform))).sort();
  const tags = Array.from(new Set(games.flatMap((game) => game.config.tags))).sort();
  const { status, sort, hidden, layout, limit } = view;
  const platform = platforms.includes(view.platform) ? view.platform : "";
  const tag = tags.includes(view.tag) ? view.tag : "";
  const selectedCollection = collections.find((item) => item.id === view.collection);
  const collection = selectedCollection?.id ?? "";
  const update = (patch: Partial<LibraryView>) => saveView(viewKey, { ...view, limit: 80, ...patch });
  const filtered = Boolean(search.trim() || platform || status || tag || collection || hidden);
  const resetFilters = () => {
    saveView(viewKey, { ...initial, layout, sort });
    setSearch("");
  };
  const gameList = filterGames(
    games,
    {
      search,
      platform,
      status,
      running,
      sort,
      steamPlaytime,
      tag,
      hidden,
      members: members ?? selectedCollection?.games,
      favorites: mode === "favorites",
      recent: mode === "recent",
    },
    i18n.language,
  );
  return (
    <>
      <div className="chips library-controls">
        <button
          aria-pressed={!platform}
          className={"chip " + (!platform ? "on" : "")}
          onClick={() => update({ platform: "" })}
        >
          {t("all")}
        </button>
        {platforms.map((it) => (
          <button
            key={it}
            aria-pressed={it === platform}
            className={"chip " + (it === platform ? "on" : "")}
            onClick={() => update({ platform: it })}
          >
            {it}
          </button>
        ))}
        <select
          aria-label={t("status")}
          value={status}
          onChange={(e) => update({ status: e.target.value })}
        >
          <option value="">{t("status")}</option>
          <option value="installed">{t("installed")}</option>
          <option value="uninstalled">{t("uninstalled")}</option>
          <option value="running">{t("running")}</option>
          <option value="unplayed">{t("unplayedFilter")}</option>
          <option value="pinned">{t("pinnedGames")}</option>
        </select>
        <select
          aria-label={t("sort")}
          value={sort}
          onChange={(e) => update({ sort: e.target.value })}
        >
          {[
            "name",
            "lastPlayed",
            "recentAdded",
            "playtime",
            "steamPlaytime",
            "platform",
            "size",
          ].map((it) => (
            <option key={it} value={it}>
              {t(it)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("layout")}
          value={layout}
          onChange={(e) => update({ layout: e.target.value })}
        >
          {["grid", "compact", "list"].map((it) => (
            <option key={it} value={it}>
              {t(it)}
            </option>
          ))}
        </select>
        {tags.length > 0 && (
          <select
            aria-label={t("tag")}
            value={tag}
            onChange={(e) => update({ tag: e.target.value })}
          >
            <option value="">{t("tag")}</option>
            {tags.map((it) => (
              <option key={it}>{it}</option>
            ))}
          </select>
        )}
        {collections.length > 0 && !members && (
          <select
            aria-label={t("collection")}
            value={collection}
            onChange={(e) => update({ collection: e.target.value })}
          >
            <option value="">{t("collection")}</option>
            {collections.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </select>
        )}
        {mode === "library" && (
          <button
            className={"chip " + (hidden ? "on" : "")}
            aria-pressed={hidden}
            onClick={() => update({ hidden: !hidden })}
          >
            {t(hidden ? "hidden" : "visible")}
          </button>
        )}
        {mode === "library" && <ScanButton />}
      </div>
      <div className="library-results">
        <span role="status">{t("libraryCount", { count: gameList.length })}</span>
        {filtered && <button className="chip" onClick={resetFilters}>{t("clearFilters")}</button>}
      </div>
      {gameList.length === 0 ? (
        <div className="emp">
          <Gamepad2 className="empty-mark" />
          <h2>
            {t(
              mode === "favorites"
                ? "noFavorites"
                : mode === "recent"
                  ? "noRecent"
                  : "noResults",
            )}
          </h2>
          {!filtered && mode === "library" && !members && desktop && <div className="hero-actions empty-actions">
            <ScanButton />
            <button className="btn" onClick={() => open({ kind: "game" })}><Plus />{t("add")}</button>
          </div>}
        </div>
      ) : (
        <div
          className={layout === "list" ? "" : "grid"}
          style={
            {
              "--cs": (layout === "compact" ? 120 : settings.card_size) + "px",
            } as CSSProperties
          }
        >
          {gameList.slice(0, limit).map((game) => (
            <GameTile
              key={game.id}
              game={game}
              running={running.includes(game.id)}
              steamTime={steamSeconds(game, steamPlaytime)}
              list={layout === "list"}
            />
          ))}
        </div>
      )}
      {gameList.length > limit && (
        <button className="btn g" onClick={() => update({ limit: limit + 80 })}>
          {t("loadMore")}
        </button>
      )}
    </>
  );
}
