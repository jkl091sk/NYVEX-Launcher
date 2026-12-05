import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Clock3, Gamepad2, History, Timer } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslation } from "react-i18next";
import { api, desktop } from "./api";
import { useData } from "./data";
import { SessionCalendar } from "./SessionCalendar";
import { sessionTotals, steamSeconds } from "./games";
import { gamePath, moment, Stat, useFormat } from "./Library";

export function Statistics() {
  const { t, i18n } = useTranslation();
  const { games, settings, steamPlaytime } = useData();
  const { duration } = useFormat();
  const [days, setDays] = useState(30);
  const [today] = useState(() => new Date());
  const query = useQuery({
    queryKey: ["sessions"],
    queryFn: api.sessions,
    enabled: desktop,
  });
  const data = useMemo(() => {
    const dates = Array.from({ length: days }, (_, i) => {
      const day = new Date(today);
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (days - 1 - i));
      const next = new Date(day);
      next.setDate(next.getDate() + 1);
      return {
        day,
        start: day.getTime() / 1000,
        end: next.getTime() / 1000,
        seconds: 0,
      };
    });
    const cutoff = dates[0].start;
    const sessions = (query.data ?? [])
      .filter((s) => s.ended > cutoff)
      .map((s) => ({
        ...s,
        seconds: s.ended - Math.max(s.started, cutoff),
      }));
    for (const session of sessions) {
      for (const day of dates) {
        day.seconds += Math.max(
          0,
          Math.min(day.end, session.ended) -
            Math.max(day.start, session.started),
        );
      }
    }
    return { dates, sessions, ...sessionTotals(sessions) };
  }, [days, query.data, today]);
  const label = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
  });
  const platforms = new Map<string, number>();
  const gamesById = new Map(games.map((g) => [g.id, g]));
  for (const [id, time] of data.games) {
    const game = gamesById.get(id);
    if (game)
      platforms.set(game.platform, (platforms.get(game.platform) ?? 0) + time);
  }
  const max = Math.max(1, ...data.dates.map((d) => d.seconds));
  const steamGames = games.flatMap((game) => {
    const seconds = steamSeconds(game, steamPlaytime);
    return seconds != null && !game.hidden ? [{ game, seconds }] : [];
  }).sort((a, b) => b.seconds - a.seconds);
  const steamTotal = steamGames.reduce((total, item) => total + item.seconds, 0);

  return (
    <div className="stack stats-page">
      <section className="panel steam-stats">
        <div><h2>{t("steamPlaytime")}</h2><p className="mut">{t("steamSummaryScope")}</p></div>
        <strong>{steamGames.length ? duration(steamTotal) : t("na")}</strong>
        {steamGames.slice(0, 3).map(({game, seconds}) => (
          <Link className="steam-stat-game" to={gamePath(game.id)} state={{ from: "/statistics" }} key={game.id}>
            <span>{game.name}</span><b>{duration(seconds)}</b>
          </Link>
        ))}
      </section>
      <div className="stats-range">
        <strong>{t("nyvexPlaytime")}</strong>
        <label htmlFor="range">{t("range")}</label>
        <select
          id="range"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              {t("days" + n)}
            </option>
          ))}
        </select>
      </div>
      {desktop && query.isPending ? <div className="notice" role="status">{t("loadingSessions")}</div> : query.isError ? (
        <div className="alert" role="alert">
          {t("storageError")}
          <button className="btn g" onClick={() => void query.refetch()}>{t("retry")}</button>
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat icon={Clock3} label={t("playtime")} value={duration(data.total)} />
            <Stat icon={History} label={t("sessions")} value={data.sessions.length} />
            <Stat icon={Gamepad2} label={t("gamesPlayed")} value={data.games.size} />
            <Stat icon={Activity} label={t("average")} value={duration(data.average)} />
            <Stat icon={Timer} label={t("longest")} value={duration(data.longest)} />
          </div>
          <SessionCalendar sessions={query.data ?? []} games={gamesById} today={today} />
          {!data.sessions.length ? (
            <div className="emp">
              <h2>{t("noSessions")}</h2>
            </div>
          ) : (
            <>
              <section className="panel">
                <h2>{t("activity")}</h2>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart
                    data={data.dates.map((d) => ({
                      day: label.format(d.day),
                      seconds: d.seconds,
                    }))}
                  >
                    <CartesianGrid stroke="var(--bd)" vertical={false} />
                    <XAxis dataKey="day" stroke="var(--tx2)" minTickGap={25} />
                    <YAxis stroke="var(--tx2)" tickFormatter={duration} />
                    <Tooltip
                      contentStyle={{
                        background: "var(--el)",
                        border: "1px solid var(--bd)",
                      }}
                      formatter={(v) => [duration(Number(v)), t("playtime")]}
                    />
                    <Bar
                      dataKey="seconds"
                      fill="var(--ac)"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={settings.animations}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </section>
              <div className="two">
                <section className="panel">
                  <h2>{t("mostPlayed")}</h2>
                  {[...data.games]
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 8)
                    .map(([id, value]) => (
                      <div key={id} className="kv">
                        {gamesById.has(id) ? <Link className="stat-game-link" to={gamePath(id)} state={{ from: "/statistics" }}>{gamesById.get(id)?.name}</Link> : t("na")}
                        <span>{duration(value)}</span>
                      </div>
                    ))}
                </section>
                <section className="panel">
                  <h2>{t("distribution")}</h2>
                  {[...platforms]
                    .sort((a, b) => b[1] - a[1])
                    .map(([platform, value]) => (
                      <div key={platform} className="kv">
                        {platform}
                        <span>{duration(value)}</span>
                      </div>
                    ))}
                </section>
              </div>
              <section className="panel">
                <h2>{t("heatmap")}</h2>
                <div className="hm">
                  {data.dates.map((d) => (
                    <i
                      key={d.start}
                      title={label.format(d.day) + " · " + duration(d.seconds)}
                      style={{ opacity: 0.12 + (0.88 * d.seconds) / max }}
                    />
                  ))}
                </div>
              </section>
              <section className="panel">
                <h2>{t("history")}</h2>
                {data.sessions.slice(0, 50).map((s, i) => (
                  <div key={i} className="kv">
                    {gamesById.get(s.game_id)?.name} ·{" "}
                    {moment(s.started, i18n.language)}
                    <span>{duration(s.seconds)}</span>
                  </div>
                ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
