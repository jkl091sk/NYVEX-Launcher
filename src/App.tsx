import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FolderClosed,
  Gamepad2,
  Heart,
  House,
  Minus,
  Plus,
  Search,
  Settings2,
  Square,
  X,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import {
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, desktop } from "./api";
import logo from "./assets/nyvex.svg";
import { useActions, useData } from "./data";
import Dialogs from "./Dialogs";
import { Collections, Details } from "./Details";
import { Home, Library } from "./Library";
import { useStore } from "./state";

const Settings = lazy(() => import("./Settings"));
const Statistics = lazy(() =>
  import("./Dashboards").then((module) => ({ default: module.Statistics })),
);
const Monitor = lazy(() => import("./Monitor"));

const navigation = [
  ["/", "home", House],
  ["/library", "library", Gamepad2],
  ["/favorites", "favorites", Heart],
  ["/collections", "collections", FolderClosed],
  ["/recent", "recent", Clock3],
  ["/statistics", "statistics", BarChart3],
  ["/monitor", "monitor", Activity],
  ["/settings", "settings", Settings2],
] as const;

export default function App() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const query = useQueryClient();
  const { settings, ready, loading, failed } = useData();
  const { save, fail } = useActions();
  const search = useStore((s) => s.search);
  const setSearch = useStore((s) => s.setSearch);
  const open = useStore((s) => s.setDialog);
  const notify = useStore((s) => s.notify);
  const toast = useStore((s) => s.toast);
  const notices = useStore((s) => s.notices);
  const initialized = useRef(false);
  const didUpdateCheck = useRef(false);
  const openDialog = useStore((s) => s.dialog);
  const [systemLight, setSystemLight] = useState(
    () => matchMedia("(prefers-color-scheme: light)").matches,
  );
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const scanning = useStore((s) => s.scanning);
  const scanProvider = useStore((s) => s.scanProvider);
  const setScan = useStore((s) => s.setScan);
  const content = useRef<HTMLElement>(null);
  const [unread, setUnread] = useState(0);
  const collapsed = desktop ? settings.collapsed : previewCollapsed;
  const theme =
    settings.theme === "system"
      ? systemLight
        ? "light"
        : "dark"
      : settings.theme;
  const page =
    navigation.find(([path]) => path === location.pathname) ??
    (location.pathname.startsWith("/collections/") ? navigation[3] : undefined);
  const pageTitle = page ? t(page[1]) : t("game");

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    const change = (event: MediaQueryListEvent) =>
      setSystemLight(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (!ready) return;
    void i18n.changeLanguage(settings.language);
    document.documentElement.lang = settings.language;
    if (initialized.current) return;
    initialized.current = true;
    if (!settings.onboarded) open({ kind: "onboarding" });
    if (location.pathname === "/")
      navigate(settings.startup, { replace: true });
  }, [
    i18n,
    location.pathname,
    navigate,
    open,
    ready,
    settings.language,
    settings.onboarded,
    settings.startup,
  ]);

  useEffect(() => {
    if (!ready || didUpdateCheck.current) return;
    didUpdateCheck.current = true;
    if (!settings.auto_update_check) return;
    void api
      .updaterAvailable()
      .then(async (available) => {
        if (!available) return;
        const { check } = await import("@tauri-apps/plugin-updater");
        const update = await check({ timeout: 15_000 });
        if (update) {
          notify(i18n.t("updateFound", { version: update.version }));
          await update.close();
        }
      })
      .catch(() => notify(i18n.t("updateFailed"), true));
  }, [i18n, notify, ready, settings.auto_update_check]);

  useEffect(() => {
    if (!desktop) return;
    const refresh = (...keys: string[]) =>
      keys.forEach((key) => void query.invalidateQueries({ queryKey: [key] }));
    const translate = (key: string, options?: { provider: string }) =>
      i18n.t(key, options ?? {});
    const registrations = [
      listen<string>("scan-progress", ({ payload }) =>
        setScan(true, payload),
      ),
      listen<string[]>("scan-completed", ({ payload }) => {
        setScan(false);
        refresh("games", "platforms", "steam-playtime");
        notify(
          payload.length
            ? translate("scanPartial", { provider: payload.join(", ") })
            : translate("scanDone"),
          Boolean(payload.length),
        );
      }),
      listen("scan-cancelled", () => {
        setScan(false);
        notify(translate("scanCancelled"));
      }),
      listen("scan-failed", () => setScan(false)),
      listen("launch-history-updated", () => refresh("launch-history")),
      listen("artwork-updated", () => refresh("games")),
      listen<string>("game-launch-started", ({ payload }) => {
        useStore.getState().setLaunching(payload, true);
        notify(translate("launching"));
      }),
      listen<string>("game-launch-finished", ({ payload }) => useStore.getState().setLaunching(payload, false)),
      listen<string>("game-running", ({ payload }) => {
        useStore.getState().setLaunching(payload, false);
        refresh("running", "games");
      }),
      listen("session-completed", () => {
        refresh("running", "games", "sessions", "steam-playtime");
        notify(translate("sessionDone"));
      }),
      listen<string>("action-failed", ({ payload }) => {
        notify(translate(payload), true);
      }),
      listen<string>("tray-navigate", ({ payload }) =>
        navigate(payload === "recent" ? "/recent" : "/settings"),
      ),
      getCurrentWindow().onDragDropEvent(({ payload }) => {
        if (payload.type !== "drop") return;
        const exe = payload.paths.find((path) => /\.(exe|lnk)$/i.test(path));
        if (exe && useStore.getState().dialog?.kind !== "onboarding")
          open({ kind: "game", path: exe });
      }),
    ];
    const listeners = Promise.allSettled(registrations);
    void listeners.then((results) => {
      if (results.some((result) => result.status === "rejected"))
        notify(translate("unknown"), true);
    });
    return () => {
      void listeners.then((results) =>
        results.forEach((result) => {
          if (result.status === "fulfilled") result.value();
        }),
      );
    };
  }, [i18n, navigate, notify, open, query, setScan]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !useStore.getState().dialog) {
        event.preventDefault();
        open({ kind: "quickLaunch" });
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);

  const windowAction = (action: "minimize" | "toggleMaximize" | "close") => {
    if (desktop) void getCurrentWindow()[action]().catch(fail);
  };
  const drag = (event: React.MouseEvent) => {
    if (!desktop || event.button !== 0) return;
    if (event.detail === 2) windowAction("toggleMaximize");
    else void getCurrentWindow().startDragging().catch(fail);
  };
  const changeSearch = (value: string) => {
    setSearch(value);
    if (
      value &&
      !["/library", "/favorites", "/recent"].includes(location.pathname) &&
      !location.pathname.startsWith("/collections/")
    )
      navigate("/library");
  };
  return (
    <MotionConfig reducedMotion={settings.animations ? "user" : "always"}>
      <div
        id="win"
        data-theme={theme}
        data-motion={settings.animations ? "on" : "off"}
        style={{ "--ac": settings.accent } as CSSProperties}
      >
        <button className="skip-content" onClick={() => content.current?.focus()}>{t("skipContent")}</button>
        <header id="tb">
          <div className="title-drag" onMouseDown={drag}>
            <img className="brand" src={logo} alt="" />
            <span>
              <b>NYVEX</b> &nbsp;Launcher
            </span>
          </div>
          <div className="wc">
            <button
              disabled={!desktop}
              title={t("minimize")}
              aria-label={t("minimize")}
              onClick={() => windowAction("minimize")}
            >
              <Minus />
            </button>
            <button
              disabled={!desktop}
              title={t("maximize")}
              aria-label={t("maximize")}
              onClick={() => windowAction("toggleMaximize")}
            >
              <Square />
            </button>
            <button
              disabled={!desktop}
              title={t("close")}
              aria-label={t("close")}
              onClick={() => windowAction("close")}
            >
              <X />
            </button>
          </div>
        </header>
        <div id="body">
          <nav
            id="sb"
            aria-label="NYVEX Launcher"
            className={collapsed ? "c" : undefined}
          >
            {([[t("library"), navigation.slice(0, 5)], [t("system"), navigation.slice(5)]] as const).map(([label, items]) => (
              <div className="sidebar-group" role="group" aria-label={label} key={label}>
                <p className="sidebar-heading" aria-hidden="true">{label}</p>
                {items.map(([path, title, Icon]) => (
                  <NavLink
                    end={path === "/"}
                    key={path}
                    to={path}
                    aria-label={t(title)}
                    title={t(title)}
                    className={({ isActive }) => "nav " + (isActive ? "on" : "")}
                  >
                    <Icon aria-hidden="true" />
                    <span>{t(title)}</span>
                  </NavLink>
                ))}
              </div>
            ))}
            <div className="usr">
              <span className="av">
                <img src={logo} alt="" />
              </span>
              <div>
                {t("local")}
                <small>v1.4.0</small>
              </div>
            </div>
            <button
              className="nav"
              title={t(collapsed ? "expand" : "collapse")}
              aria-label={t(collapsed ? "expand" : "collapse")}
              onClick={() =>
                desktop
                  ? void save({ collapsed: !collapsed })
                  : setPreviewCollapsed(!collapsed)
              }
            >
              {collapsed ? <ChevronRight /> : <ChevronLeft />}
              <span>{t("collapse")}</span>
            </button>
          </nav>
          <div id="main">
            <div id="top">
              <h1>{pageTitle}</h1>
              <label className="sr">
                <Search />
                <input
                  value={search}
                  type="search"
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && search) {
                      event.preventDefault();
                      setSearch("");
                    }
                  }}
                  aria-label={t("search")}
                  placeholder={t("search")}
                  onChange={(e) => changeSearch(e.target.value)}
                />
              </label>
              <button className="ib quick-trigger" title={t("quickLaunch")} aria-label={t("quickLaunch")}
                aria-keyshortcuts="Control+K Meta+K" onClick={() => open({ kind: "quickLaunch" })}>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                className="ib"
                title={t("notifications")}
                aria-label={t("notifications")}
                onClick={() => {
                  setUnread(notices[0]?.id ?? 0);
                  open({ kind: "notifications" });
                }}
              >
                <Bell />
                {(notices[0]?.id ?? 0) > unread && <span className="dot" />}
              </button>
              <button
                className="btn"
                disabled={!desktop || !ready}
                onClick={() => open({ kind: "game" })}
              >
                <Plus />
                {t("add")}
              </button>
            </div>
            <main id="pg" ref={content} tabIndex={-1} key={location.pathname} aria-busy={loading}>
              {!desktop && <div className="notice">{t("preview")}</div>}
              {scanning && (
                <div className="notice scan-notice">
                  <span role="status">
                    {scanProvider ? t("scanning", { provider: scanProvider }) : t("scanPreparing")}
                  </span>
                  <button className="btn g" onClick={() => void api.cancelScan().catch(fail)}>{t("cancelScan")}</button>
                </div>
              )}
              {failed && (
                <div className="alert" role="alert">
                  {t("storageError")}{" "}
                  <button
                    className="chip"
                    onClick={() =>
                      void query.refetchQueries({ type: "active" })
                    }
                  >
                    {t("retry")}
                  </button>
                </div>
              )}
              {loading && !failed ? (
                <div className="emp" role="status">
                  {t("loading")}
                </div>
              ) : (
                <Suspense
                  fallback={
                    <div className="emp" role="status">
                      {t("loading")}
                    </div>
                  }
                >
                  <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/library" element={<Library />} />
                    <Route
                      path="/favorites"
                      element={<Library mode="favorites" />}
                    />
                    <Route path="/recent" element={<Library mode="recent" />} />
                    <Route path="/collections/:id?" element={<Collections />} />
                    <Route path="/game/:id" element={<Details />} />
                    <Route path="/statistics" element={<Statistics />} />
                    <Route path="/monitor" element={<Monitor />} />
                    <Route path="/settings" element={<Settings />} />
                    <Route path="*" element={<Home />} />
                  </Routes>
                </Suspense>
              )}
            </main>
          </div>
        </div>
        <Dialogs />
        {toast && !openDialog && (
          <div id="toast" role={toast.error ? "alert" : "status"}>
            <div className={toast.error ? "error-toast" : undefined}>
              {toast.text}
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
