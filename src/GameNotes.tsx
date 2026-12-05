import { useState } from "react";
import { NotebookPen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, desktop } from "./api";
import { useActions } from "./data";

export function GameNotes({ gameId, notes }: { gameId: string; notes: string }) {
  const { t } = useTranslation();
  const { act } = useActions();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = draft ?? notes;

  return <section className="panel notes-panel">
    <div className="feature-heading">
      <h2><NotebookPen aria-hidden="true" />{t("gameNotes")}</h2>
      {draft === null && <button className="btn g" disabled={!desktop} onClick={() => setDraft(notes)}>
        {t(notes ? "edit" : "addNote")}
      </button>}
    </div>
    {draft === null
      ? <p className={notes ? "game-note" : "mut"}>{notes || t("notesHint")}</p>
      : <form onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
          if (await act(() => api.personalize(gameId, { notes: value.trim() }), ["games"], "saved")) setDraft(null);
        } finally {
          setSaving(false);
        }
      }}>
        <textarea aria-label={t("gameNotes")} rows={5} maxLength={4000} value={value}
          onChange={(event) => setDraft(event.target.value)} disabled={saving} />
        <div className="feature-heading notes-actions">
          <span className="mut sm">{value.length} / 4000</span>
          <div className="inline">
            <button type="button" disabled={saving} className="btn g" onClick={() => setDraft(null)}>{t("cancel")}</button>
            <button disabled={saving || value.trim() === notes} className="btn">{t("save")}</button>
          </div>
        </div>
      </form>}
  </section>;
}
