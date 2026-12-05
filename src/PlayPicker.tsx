import { useState } from "react";
import { Shuffle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Game, type SteamPlaytime } from "./api";
import { GameTile } from "./Library";
import { steamSeconds } from "./games";

export function PlayPicker({ games, running, steamPlaytime }: {
  games: Game[];
  running: string[];
  steamPlaytime?: SteamPlaytime;
}) {
  const { t } = useTranslation();
  const [platform, setPlatform] = useState("");
  const [tag, setTag] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [picked, setPicked] = useState("");
  const installed = games.filter((game) => game.installed);
  const platforms = [...new Set(installed.map((game) => game.platform))].sort();
  const tags = [...new Set(installed.flatMap((game) => game.config.tags))].sort();
  const candidates = installed.filter((game) =>
    !running.includes(game.id) && (!platform || game.platform === platform)
    && (!tag || game.config.tags.includes(tag)) && (!favorites || game.favorite));
  const selected = candidates.find((game) => game.id === picked);
  const roll = () => {
    const choices = candidates.length > 1 ? candidates.filter((game) => game.id !== picked) : candidates;
    const next = choices[Math.floor(Math.random() * choices.length)];
    if (next) setPicked(next.id);
  };
  return <section className="panel picker-panel">
    <h2>{t("playPicker")}</h2>
    <div className="picker-controls">
      <label>{t("platform")}<select value={platform} onChange={(event) => { setPlatform(event.target.value); setPicked(""); }}>
        <option value="">{t("allPlatforms")}</option>
        {platforms.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label>{t("filterTag")}<select value={tag} onChange={(event) => { setTag(event.target.value); setPicked(""); }}>
        <option value="">{t("allTags")}</option>
        {tags.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label className="picker-check"><input type="checkbox" checked={favorites} onChange={(event) => { setFavorites(event.target.checked); setPicked(""); }} />{t("favorites")}</label>
      <button className="btn" disabled={!candidates.length} onClick={roll}><Shuffle />{t("pickGame")}</button>
    </div>
    {!candidates.length && <p className="mut" role="status">{t("noResults")}</p>}
    {selected && <div className="picker-result" aria-live="polite">
      <GameTile game={selected} running={false} steamTime={steamSeconds(selected, steamPlaytime)} list />
    </div>}
  </section>;
}
