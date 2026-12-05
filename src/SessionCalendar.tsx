import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Game, Session } from "./api";
import { gamePath, useFormat } from "./Library";

export function SessionCalendar({ sessions, games, today }: {
  sessions: Session[];
  games: Map<string, Game>;
  today: Date;
}) {
  const { t, i18n } = useTranslation();
  const { duration } = useFormat();
  const current = today.getFullYear() * 12 + today.getMonth();
  const [month, setMonth] = useState(current);
  const [selected, setSelected] = useState(0);
  const year = Math.floor(month / 12);
  const index = month % 12;
  const first = new Date(year, index, 1);
  const offset = (first.getDay() + 6) % 7;
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "short" });
  const heading = new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric" });
  const dateLabel = new Intl.DateTimeFormat(i18n.language, { dateStyle: "full" });
  const clock = new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" });
  const cells = useMemo(() => {
    const length = new Date(year, index + 1, 0).getDate();
    return Array.from({ length }, (_, i) => {
      const day = new Date(year, index, i + 1);
      const start = day.getTime() / 1000;
      const end = new Date(year, index, i + 2).getTime() / 1000;
      const entries = sessions.flatMap((session) => {
        const from = Math.max(session.started, start);
        const to = Math.min(session.ended, end);
        return to > from ? [{ ...session, from, to }] : [];
      });
      return { day, entries, total: entries.reduce((total, session) => total + session.to - session.from, 0) };
    });
  }, [sessions, year, index]);
  const day = cells[selected - 1];
  const shift = (delta: number) => { setMonth(month + delta); setSelected(0); };
  return <section className="panel session-calendar">
    <h2>{t("sessionCalendar")}</h2>
    <div className="feature-heading calendar-controls">
      <button className="ib" aria-label={t("previousMonth")} onClick={() => shift(-1)}><ChevronLeft /></button>
      <strong aria-live="polite">{heading.format(first)}</strong>
      <button className="ib" aria-label={t("nextMonth")} disabled={month >= current} onClick={() => shift(1)}><ChevronRight /></button>
    </div>
    <div className="calendar-grid">
      {Array.from({ length: 7 }, (_, i) => <span className="calendar-weekday" key={i}>{weekday.format(new Date(2024, 0, i + 1))}</span>)}
      {Array.from({ length: offset }, (_, i) => <span key={i} />)}
      {cells.map(({ day, total }, i) => <button type="button" key={i} aria-pressed={selected === i + 1}
        aria-label={dateLabel.format(day) + " · " + duration(total)}
        className={total ? "calendar-day played" : "calendar-day"} onClick={() => setSelected(i + 1)}>
        <strong>{i + 1}</strong>{total > 0 && <small>{duration(total)}</small>}
      </button>)}
    </div>
    {day && <div className="calendar-detail" aria-live="polite">
      <h3>{dateLabel.format(day.day)} · {duration(day.total)}</h3>
      {day.entries.length === 0 && <p className="mut">{t("noSessions")}</p>}
      {day.entries.map((session, index) => <div key={index} className="feature-row">
        <Link to={gamePath(session.game_id)} state={{ from: "/statistics" }}>{games.get(session.game_id)?.name ?? session.game_id}</Link>
        <span className="mut">{clock.format(session.from * 1000)} – {clock.format(session.to * 1000)} · {duration(session.to - session.from)}</span>
      </div>)}
    </div>}
  </section>;
}
