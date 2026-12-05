// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "./i18n";
import { defaults, type Collection, type Game, type Settings } from "./api";
import App from "./App";
import { useStore } from "./state";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  isTauri: () => true,
  convertFileSrc: (path: string) => path,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onDragDropEvent: async () => () => {} }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: async () => "C:\\Games\\Test.exe",
}));

let settings: Settings;
let games: Game[];
let collections: Collection[];
beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  }
  settings = { ...defaults, onboarded: true };
  games = [
    {
      id: "steam:1",
      name: "Fixture",
      platform: "Steam",
      installed: true,
      favorite: false,
      hidden: false,
      seconds: 0,
      added: 1,
      last_played: null,
      config: {
        launch: { kind: "steam", app_id: 1 },
        directory: null,
        process: null,
        description: "",
        tags: [],
        cover: null,
        background: null,
        size: null,
      },
    },
  ];
  collections = [];
  useStore.setState({ search: "", dialog: null, notices: [], toast: null, libraryViews: {}, launching: {}, scanning: false, scanProvider: "" });
  await i18n.changeLanguage("en");
  invoke.mockReset();
  invoke.mockImplementation(
    async (command: string, args?: Record<string, unknown>) => {
      switch (command) {
        case "get_steam_playtime":
          return {};
        case "get_games":
          return games;
        case "get_settings":
          return settings;
        case "get_running_games":
          return [];
        case "get_collections":
          return collections;
        case "get_platforms":
          return [];
        case "get_launch_history":
        case "get_game_sessions":
          return [];
        case "update_settings":
          settings = args?.settings as Settings;
          return settings;
        case "set_game_flags":
          games = games.map((game) =>
            game.id === args?.id
              ? { ...game, favorite: Boolean(args.favorite) }
              : game,
          );
          return;
        case "personalize_game":
          games = games.map((game) => game.id === args?.id
            ? { ...game, config: { ...game.config, ...(typeof args.pinned === "boolean" ? { pinned: args.pinned } : {}), ...(typeof args.notes === "string" ? { notes: args.notes } : {}) } }
            : game);
          return;
        case "save_collection":
          collections = [
            ...collections,
            {
              id: "fixture-collection",
              name: String(args?.name),
              color: String(args?.color),
              games: [],
            },
          ];
          return;
        default:
          throw "unsupported";
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderApp(path: string) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, retryOnMount: false } },
        })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("updates favorites through IPC and reflects the result in Favorites", async () => {
  renderApp("/library");
  fireEvent.click(await screen.findByRole("button", { name: "Favorite" }));
  await screen.findByRole("button", { name: "Remove favorite" });
  fireEvent.click(screen.getByRole("link", { name: "Favorites" }));
  expect(await screen.findByRole("button", { name: "Fixture" })).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith("set_game_flags", {
    id: "steam:1",
    favorite: true,
  });
});

it("creates a collection through the native bridge", async () => {
  renderApp("/collections");
  fireEvent.click(
    await screen.findByRole("button", { name: "Create collection" }),
  );
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "Co-op" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("link", { name: /Co-op/ })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("applies a saved Ukrainian locale without a restart", async () => {
  renderApp("/settings");
  fireEvent.click(await screen.findByRole("button", { name: "Language" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
    target: { value: "uk" },
  });
  expect(await screen.findByRole("link", { name: "Бібліотека" })).toBeTruthy();
  expect(document.documentElement.lang).toBe("uk");
});

it("shows a native storage error and recovers when retried", async () => {
  const success = invoke.getMockImplementation()!;
  invoke.mockImplementation((command, args) =>
    command === "get_games"
      ? Promise.reject("storage")
      : success(command, args),
  );
  renderApp("/library");
  const retry = await screen.findByRole("button", { name: "Try again" });
  invoke.mockImplementation(success);
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(await screen.findByRole("button", { name: "Fixture" })).toBeTruthy();
});

it("uses game background artwork and recovers to the cover", async () => {
  games[0].config.background = "/fixture-background.png";
  games[0].config.cover = "/fixture-cover.png";
  renderApp("/library");
  const openGame = await screen.findByRole("button", { name: "Fixture" });
  const artwork = openGame.closest("article")?.querySelector("img.cover");
  expect(artwork?.getAttribute("src")).toBe("/fixture-background.png");
  if (!artwork) throw new Error("Expected artwork on the game card");
  fireEvent.error(artwork);
  expect(artwork.getAttribute("src")).toBe("/fixture-cover.png");
});

it("shows desktop telemetry and switches the history to memory", async () => {
  const base = invoke.getMockImplementation();
  invoke.mockImplementation((command, args) =>
    command === "get_system_metrics"
      ? Promise.resolve({
          cpu: 24, cores: [31, 17], cpu_name: "Fixture processor",
          gpu_name: "Fixture graphics", ram_used: 8 * 1024 ** 3, ram_total: 16 * 1024 ** 3,
          ram_available: 8 * 1024 ** 3, uptime: 3600, os: "Windows",
          disks: [{ name: "C:", used: 256 * 1024 ** 3, total: 512 * 1024 ** 3 }],
        })
      : base?.(command, args),
  );
  renderApp("/monitor");
  expect(await screen.findByText("Fixture processor")).toBeTruthy();
  expect(await screen.findByRole("progressbar", { name: "CPU 1" })).toBeTruthy();
  const memory = within(screen.getByRole("group", { name: "Utilization history" }))
    .getByRole("button", { name: "Memory" });
  fireEvent.click(memory);
  expect(memory.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("img", { name: "Memory usage" })).toBeTruthy();
});

it("keeps the library display mode when returning from game details", async () => {
  renderApp("/library");
  const layout = await screen.findByRole("combobox", { name: "Library layout" });
  fireEvent.change(layout, { target: { value: "list" } });
  fireEvent.click(await screen.findByRole("button", { name: /Fixture/ }));
  fireEvent.click(await screen.findByRole("link", { name: "Back" }));
  expect((await screen.findByRole("combobox", { name: "Library layout" }) as HTMLSelectElement).value).toBe("list");
});

it("keeps a scan cancellable after leaving the library", async () => {
  const base = invoke.getMockImplementation();
  let finish: () => void = () => {};
  invoke.mockImplementation((command, args) => {
    if (command === "scan_games") return new Promise<void>((resolve) => { finish = resolve; });
    if (command === "cancel_scan") {
      finish();
      return Promise.resolve();
    }
    return base?.(command, args);
  });
  renderApp("/library");
  fireEvent.click(await screen.findByRole("button", { name: "Scan library" }));
  fireEvent.click(screen.getByRole("link", { name: "Favorites" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel scan" }));
  expect(invoke).toHaveBeenCalledWith("cancel_scan", undefined);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel scan" })).toBeNull());
});

it("disables repeat launches while the game is starting", async () => {
  const base = invoke.getMockImplementation();
  let finish: () => void = () => {};
  invoke.mockImplementation((command, args) =>
    command === "launch_game" ? new Promise<void>((resolve) => { finish = resolve; }) : base?.(command, args),
  );
  renderApp("/library");
  const play = await screen.findByRole("button", { name: "Play" }) as HTMLButtonElement;
  fireEvent.click(play);
  expect(await screen.findByText("Starting…")).toBeTruthy();
  expect(play.disabled).toBe(true);
  fireEvent.click(play);
  expect(invoke.mock.calls.filter(([command]) => command === "launch_game")).toHaveLength(1);
  finish();
});

it("stores library preferences without transient launch state", async () => {
  renderApp("/library");
  const layout = await screen.findByRole("combobox", { name: "Library layout" });
  fireEvent.change(layout, { target: { value: "list" } });
  const saved = window.localStorage.getItem("nyvex-library-views");
  expect(saved).toBeTruthy();
  expect(JSON.parse(saved!).state.libraryViews.library.layout).toBe("list");
  expect(JSON.parse(saved!).state.launching).toBeUndefined();
});

it("shows Steam lifetime and NYVEX playtime separately", async () => {
  games[0].seconds = 180;
  const base = invoke.getMockImplementation();
  invoke.mockImplementation((command, args) =>
    command === "get_steam_playtime" ? Promise.resolve({ 1: 450_000 }) : base?.(command, args),
  );
  renderApp("/library");
  expect(await screen.findByText("Steam · 125 h")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Fixture" }));
  expect(await screen.findByText("Total Steam playtime")).toBeTruthy();
  expect(screen.getByText("125 h")).toBeTruthy();
  expect(screen.getByText("Recorded in NYVEX")).toBeTruthy();
  expect(screen.getByText("3 min")).toBeTruthy();
});

it("features the last played installed game and picks only eligible favorites", async () => {
  const fixture = games[0];
  fixture.last_played = 12345;
  games.push({ ...fixture, id: "steam:2", name: "Hidden game", hidden: true, favorite: true, last_played: 23456 });
  renderApp("/");
  expect(await screen.findByText("Continue Playing")).toBeTruthy();
  const pick = screen.getByRole("button", { name: "Pick a game" }) as HTMLButtonElement;
  const panel = pick.closest("section")!;
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Favorites" }));
  expect(pick.disabled).toBe(true);
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Favorites" }));
  fireEvent.click(pick);
  expect(within(panel).getByRole("button", { name: /^Fixture/ })).toBeTruthy();
});

it("sends the selected launch profile and displays launch failure history", async () => {
  const game = games[0];
  game.platform = "Standalone";
  game.config.launch = { kind: "executable", path: "C:\\Game.exe", directory: null, args: [] };
  game.config.profiles = [{ name: "Windowed", args: ["--windowed"] }];
  const base = invoke.getMockImplementation();
  invoke.mockImplementation(async (command, args) => {
    if (command === "launch_game") throw "executable_missing";
    if (command === "get_launch_history") return [
      { id: 1, started: 100, profile: "Windowed", status: "working_directory_missing" },
    ];
    return base?.(command, args);
  });
  renderApp("/game/steam%3A1");
  fireEvent.click(await screen.findByRole("button", { name: "Play with Windowed" }));
  expect(invoke).toHaveBeenCalledWith("launch_game", { id: "steam:1", profile: "Windowed" });
  expect(await screen.findByText("The working folder could not be found.")).toBeTruthy();
  expect(await screen.findByText("The game executable could not be found.")).toBeTruthy();
});

it("shows the correct daily share of an overnight session", async () => {
  const base = invoke.getMockImplementation();
  const month = new Date();
  const started = new Date(month.getFullYear(), month.getMonth(), 1, 23, 30).getTime() / 1000;
  const ended = new Date(month.getFullYear(), month.getMonth(), 2, 0, 15).getTime() / 1000;
  invoke.mockImplementation((command, args) => command === "get_game_sessions"
    ? Promise.resolve([{ game_id: "steam:1", started, ended, seconds: ended - started }])
    : base?.(command, args));
  renderApp("/statistics");
  const calendar = (await screen.findByRole("heading", { name: "Play session calendar" })).closest("section")!;
  const day = within(calendar).getByRole("button", { name: /2, \d{4} · 15 min/ });
  fireEvent.click(day);
  expect(within(calendar).getByRole("link", { name: "Fixture" })).toBeTruthy();
});


it("pins a game from the library and saves notes through game details", async () => {
  renderApp("/library");
  fireEvent.click(await screen.findByRole("button", { name: "Pin to Home" }));
  expect(await screen.findByRole("button", { name: "Unpin from Home" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Home" }));
  const pinned = (await screen.findByRole("heading", { name: "Pinned games" })).closest("section")!;
  fireEvent.click(within(pinned).getByRole("button", { name: "Fixture" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add note" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Game notes" }), { target: { value: "Co-op settings" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Co-op settings")).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith("personalize_game", { id: "steam:1", notes: "Co-op settings" });
});
