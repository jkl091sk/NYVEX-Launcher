import { useRef, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useTranslation } from "react-i18next";
import { api, desktop } from "./api";
import { useActions, useData } from "./data";
import { useFormat } from "./Library";
import { useStore } from "./state";

export default function Updates() {
  const { t } = useTranslation();
  const { bytes } = useFormat();
  const { settings } = useData();
  const { save } = useActions();
  const [update, setUpdate] = useState<Update | null>(null);
  const current = useRef<Update | null>(null);
  const mounted = useRef(false);
  const active = useQuery({
    queryKey: ["updater"],
    queryFn: api.updaterAvailable,
    enabled: desktop,
  });
  const [mode, setMode] = useState<
    "idle" | "checking" | "downloading" | "current"
  >("idle");
  const [progress, setProgress] = useState({ downloaded: 0, total: 0 });
  const { setDialog, notify } = useStore();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void current.current?.close().catch(() => {});
      current.current = null;
    };
  }, []);
  const checkNow = async () => {
    setMode("checking");
    await current.current?.close().catch(() => {});
    current.current = null;
    setUpdate(null);
    try {
      const result = await check({ timeout: 15_000 });
      if (!mounted.current) {
        await result?.close();
        return;
      }
      current.current = result;
      setUpdate(result);
      setMode(result ? "idle" : "current");
    } catch {
      if (mounted.current) setMode("idle");
      notify(t("updateFailed"), true);
    }
  };
  const install = async () => {
    if (!update) return;
    setMode("downloading");
    setProgress({ downloaded: 0, total: 0 });
    try {
      await update.downloadAndInstall(
        (event) => {
          if (event.event === "Started")
            setProgress({
              downloaded: 0,
              total: event.data.contentLength ?? 0,
            });
          else if (event.event === "Progress")
            setProgress((p) => ({
              ...p,
              downloaded: p.downloaded + event.data.chunkLength,
            }));
        },
        { restartAfterInstall: true },
      );
    } catch {
      notify(t("updateFailed"), true);
    }
    if (mounted.current) setMode("idle");
  };
  const busy = mode === "checking" || mode === "downloading";
  return (
    <>
      <h2>{t("version", { version: "1.4.0" })}</h2>
      {active.data ? (
        <>
          <label className="set">
            {t("updateAuto")}
            <input
              type="checkbox"
              checked={settings.auto_update_check}
              onChange={(e) =>
                void save({ auto_update_check: e.target.checked })
              }
            />
          </label>
          <div className="hero-actions">
            <button
              className="btn g"
              disabled={busy}
              onClick={() => void checkNow()}
            >
              {t(mode === "checking" ? "checkingUpdates" : "checkUpdates")}
            </button>
          </div>
          {mode === "current" && <p>{t("noUpdates")}</p>}
          {update && (
            <>
              <h2>{t("updateFound", { version: update.version })}</h2>
              {update.body && <p className="release-notes">{update.body}</p>}
              <div className="hero-actions">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    setDialog({
                      kind: "confirm",
                      text: t("updateConfirm"),
                      action: install,
                    })
                  }
                >
                  {t("installUpdate")}
                </button>
              </div>
            </>
          )}
          {mode === "downloading" && (
            <div role="status" className="stack">
              <span>
                {t("updateProgress", { amount: bytes(progress.downloaded) })}
              </span>
              <progress
                aria-label={t("installUpdate")}
                max={progress.total || 1}
                value={progress.total ? progress.downloaded : undefined}
              />
            </div>
          )}
        </>
      ) : (
        <p className="mut">{t("updateUnavailable")}</p>
      )}
    </>
  );
}
