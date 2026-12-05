import type { Game, Session, SteamPlaytime } from "./api";

interface Filters {
  search: string;
  platform: string;
  status: string;
  sort: string;
  tag: string;
  members?: string[];
  hidden: boolean;
  favorites?: boolean;
  recent?: boolean;
  steamPlaytime?: SteamPlaytime;
}

export function steamSeconds(game: Game, playtime?: SteamPlaytime) {
  const launch = game.config.launch;
  return launch.kind === "steam" ? playtime?.[launch.app_id] : undefined;
}

export const smartCollections = ["smart-unplayed", "smart-forgotten", "smart-running"] as const;
export type SmartCollection = typeof smartCollections[number];

export function smartMembers(
  kind: SmartCollection, games: Game[], running: string[], steamPlaytime?: SteamPlaytime,
  now = Date.now() / 1000,
) {
  return games.filter((game) => {
    if (game.hidden || !game.installed) return false;
    if (kind === "smart-running") return running.includes(game.id);
    if (kind === "smart-forgotten") return game.last_played != null && game.last_played < now - 30 * 86400;
    return game.last_played == null && game.seconds === 0 && !(steamSeconds(game, steamPlaytime) ?? 0);
  }).map((game) => game.id);
}

export function filterGames(games: Game[], filters: Filters, locale: string) {
  const normalize = (value: string) => value.toLocaleLowerCase(locale)
    .normalize("NFKD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const query = normalize(filters.search);
  const terms = query.split(" ").filter(Boolean);
  const matches = (game: Game) => {
    if (!terms.length) return true;
    const words = [game.name, game.platform, ...game.config.tags].map(normalize).join(" ");
    return terms.every((term) => words.includes(term));
  };
  const compareName = (a: Game, b: Game) =>
    a.name.localeCompare(b.name, locale);
  return games
    .filter(
      (g) =>
        g.hidden === filters.hidden &&
        (!filters.favorites || g.favorite) &&
        (!filters.recent || g.last_played !== null) &&
        (!filters.platform || g.platform === filters.platform) &&
        (!filters.members || filters.members.includes(g.id)) &&
        (!filters.tag || g.config.tags.includes(filters.tag)) &&
        (!filters.status || g.installed === (filters.status === "installed")) &&
        matches(g),
    )
    .sort((a, b) => {
      switch (filters.sort) {
        case "steamPlaytime":
          return (steamSeconds(b, filters.steamPlaytime) ?? -1)
            - (steamSeconds(a, filters.steamPlaytime) ?? -1) || compareName(a, b);
        case "playtime":
          return b.seconds - a.seconds || compareName(a, b);
        case "lastPlayed":
          return (
            (b.last_played ?? 0) - (a.last_played ?? 0) || compareName(a, b)
          );
        case "recentAdded":
          return b.added - a.added || compareName(a, b);
        case "platform":
          return (
            a.platform.localeCompare(b.platform, locale) || compareName(a, b)
          );
        case "size":
          return (
            (b.config.size ?? -1) - (a.config.size ?? -1) || compareName(a, b)
          );
        default:
          return compareName(a, b);
      }
    });
}

export function sessionTotals(sessions: Session[]) {
  const games = new Map<string, number>();
  let total = 0;
  let longest = 0;
  for (const session of sessions) {
    total += session.seconds;
    longest = Math.max(longest, session.seconds);
    games.set(
      session.game_id,
      (games.get(session.game_id) ?? 0) + session.seconds,
    );
  }
  return {
    total,
    longest,
    games,
    average: sessions.length ? total / sessions.length : 0,
  };
}
