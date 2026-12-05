import { describe, expect, it } from "vitest";
import type { Game } from "./api";
import { filterGames, sessionTotals } from "./games";
import en from "./i18n/en.json";
import uk from "./i18n/uk.json";

const game = (name: string, options: Partial<Game> = {}): Game => ({
  id: name,
  name,
  platform: "Steam",
  installed: true,
  favorite: false,
  hidden: false,
  seconds: 0,
  added: 0,
  last_played: null,
  config: {
    launch: { kind: "steam", app_id: 42 },
    directory: null,
    process: null,
    cover: null,
    background: null,
    description: "",
    size: null,
    tags: ["Strategy"],
  },
  ...options,
});
const filters = {
  search: "",
  platform: "",
  status: "",
  sort: "name",
  tag: "",
  hidden: false,
};

describe("library presentation", () => {
  it("combines search, collection, favorite and installation filters", () => {
    const games = [
      game("Alpha", { favorite: true }),
      game("Alpine"),
      game("Alpha 2", { favorite: true, installed: false }),
    ];
    expect(
      filterGames(
        games,
        {
          ...filters,
          search: "  aLP ",
          tag: "Strategy",
          status: "installed",
          favorites: true,
          members: ["Alpha", "Alpha 2"],
        },
        "en",
      ).map((g) => g.name),
    ).toEqual(["Alpha"]);
  });

  it("searches multiple words across names and tags with punctuation and accents", () => {
    const titles = [game("Pokémon Café: Remix"), game("Half-Life 2")];
    expect(filterGames(titles, { ...filters, search: "cafe pokemon strategy" }, "en")).toEqual([titles[0]]);
    expect(filterGames(titles, { ...filters, search: "half life" }, "en")).toEqual([titles[1]]);
  });

  it("sorts recorded time and excludes hidden games", () => {
    const games = [
      game("First"),
      game("Recent", { seconds: 10 }),
      game("Hidden", { seconds: 50, hidden: true }),
    ];
    expect(
      filterGames(games, { ...filters, sort: "playtime" }, "en").map(
        (g) => g.name,
      ),
    ).toEqual(["Recent", "First"]);
  });

  it("calculates totals, average and per-game time from completed sessions", () => {
    const summary = sessionTotals([
      { game_id: "a", started: 10, ended: 30, seconds: 20 },
      { game_id: "a", started: 40, ended: 80, seconds: 40 },
    ]);
    expect(summary).toEqual({
      games: new Map([["a", 60]]),
      total: 60,
      longest: 40,
      average: 30,
    });
    expect(sessionTotals([]).average).toBe(0);
  });

  it("provides matching English and Ukrainian translation keys", () => {
    const keyFamilies = (catalog: Record<string, string>) =>
      [...new Set(Object.keys(catalog).map((key) => key.replace(/_(one|few|many|other)$/, "")))].sort();
    expect(keyFamilies(uk)).toEqual(keyFamilies(en));
    expect(uk.library).not.toEqual(en.library);
  });
});
