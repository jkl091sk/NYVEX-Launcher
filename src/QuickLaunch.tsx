import { useRef, useState, type KeyboardEvent } from "react";
import { Play, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { desktop, type Game } from "./api";
import { useActions, useData } from "./data";
import { filterGames } from "./games";
import { useStore } from "./state";

export default function QuickLaunch() {
  const { t, i18n } = useTranslation();
  const { games, running } = useData();
  const { launch } = useActions();
  const close = useStore((s) => s.setDialog);
  const launching = useStore((s) => s.launching);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const results = filterGames(games, {
    search, platform: "", tag: "", hidden: false, status: "installed",
    sort: search.trim() ? "name" : "lastPlayed",
  }, i18n.language).slice(0, 12);
  const active = Math.min(selected, results.length - 1);
  const choose = (game: Game) => {
    if (!desktop || launching[game.id] || running.includes(game.id)) return;
    close(null);
    void launch(game.id);
  };
  const keyboard = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      choose(results[active]);
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
      event.preventDefault();
      const next = (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      setSelected(next);
      list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
    }
  };
  return <>
    <h2 id="dialog-title">{t("quickLaunch")}</h2>
    <label className="quick-search">
      <Search size={18} aria-hidden="true" />
      <input autoFocus role="combobox" aria-label={t("search")} placeholder={t("search")}
        aria-expanded={results.length > 0} aria-controls="quick-launch-results" aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `quick-game-${active}` : undefined}
        value={search} onChange={(event) => { setSearch(event.target.value); setSelected(0); }} onKeyDown={keyboard} />
    </label>
    <ul id="quick-launch-results" className="quick-results" role="listbox" aria-label={t("quickLaunch")} ref={list}>
      {results.map((game, index) => {
        const disabled = !desktop || Boolean(launching[game.id]) || running.includes(game.id);
        return <li key={game.id} id={`quick-game-${index}`} role="option" aria-selected={index === active}
          aria-disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(game)}>
          <div><strong>{game.name}</strong><span>{game.platform}</span></div>
          <Play size={16} aria-hidden="true" />
        </li>;
      })}
    </ul>
    {results.length === 0 && <p className="mut quick-empty">{t("quickNoGames")}</p>}
  </>;
}
