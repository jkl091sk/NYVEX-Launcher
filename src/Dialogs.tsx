import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FolderOpen } from "lucide-react";
import { api, type Collection, type Game } from "./api";
import { useActions, useData } from "./data";
import { ScanButton } from "./Library";
import { Appearance, Language, Platforms } from "./Preferences";
import QuickLaunch from "./QuickLaunch";
import { useStore } from "./state";

function GameForm({ game, dropped }: { game?: Game; dropped?: string }) {
  const { t, i18n } = useTranslation();
  const { act, fail } = useActions();
  const close = useStore((s) => s.setDialog);
  const launch =
    game?.config.launch.kind === "executable" ? game.config.launch : undefined;
  const [path, setPath] = useState(
    dropped && /\.exe$/i.test(dropped) ? dropped : (launch?.path ?? ""),
  );
  const [name, setName] = useState(
    game?.name ??
      dropped
        ?.split(/[\\/]/)
        .at(-1)
        ?.replace(/\.(exe|lnk)$/i, "") ??
      "",
  );
  const [directory, setDirectory] = useState(launch?.directory ?? "");
  const [args, setArgs] = useState(launch?.args.join("\n") ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dropped || !/\.lnk$/i.test(dropped)) return;
    let current = true;
    void api.resolveShortcut(dropped).then(
      (target) => {
        if (!current) return;
        setPath(target.path);
        setDirectory(target.directory ?? "");
        setArgs(target.args.join("\n"));
      },
      () => {
        if (current) useStore.getState().notify(i18n.t("file"), true);
      },
    );
    return () => {
      current = false;
    };
  }, [dropped, i18n]);
  const pick = async (exe: boolean) => {
    try {
      const result = await (exe ? api.pickExe() : api.pickDirectory());
      if (typeof result !== "string") return;
      if (exe) {
        const target = /\.lnk$/i.test(result)
          ? await api.resolveShortcut(result)
          : null;
        setPath(target?.path ?? result);
        if (target) {
          setDirectory(target.directory ?? "");
          setArgs(target.args.join("\n"));
        }
        if (!name)
          setName(
            result
              .split(/[\\/]/)
              .at(-1)
              ?.replace(/\.(exe|lnk)$/i, "") ?? "",
          );
      } else setDirectory(result);
    } catch (error) {
      fail(error);
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const f = new FormData(event.currentTarget);
    const text = (key: string) => String(f.get(key) ?? "");
    if (
      await act(
        () =>
          api.add(
            {
              name,
              path,
              directory: directory || null,
              description: text("description"),
              args: text("args").split(/\r?\n/).filter(Boolean),
              process: text("process").trim() || null,
              tags: text("tags")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            },
            game?.id,
          ),
        ["games"],
        "imported",
      )
    )
      close(null);
    else setBusy(false);
  };
  return (
    <form onSubmit={(e) => void submit(e)}>
      <h2 id="dialog-title">{t(game ? "edit" : "add")}</h2>
      <div className="dz">
        <p>{path || t("dropExe")}</p>
        <button type="button" className="btn g" onClick={() => void pick(true)}>
          <FolderOpen />
          {t("chooseExe")}
        </button>
      </div>
      <label className="field">
        {t("name")}
        <input
          required
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="field">
        {t("description")}
        <textarea
          name="description"
          maxLength={8192}
          defaultValue={game?.config.description}
        />
      </label>
      <label className="field">
        {t("directory")}
        <input
          value={directory}
          onChange={(e) => setDirectory(e.target.value)}
        />
      </label>
      <button type="button" className="chip" onClick={() => void pick(false)}>
        {t("chooseDirectory")}
      </button>
      <label className="field">
        {t("arguments")}
        <textarea
          name="args"
          value={args}
          onChange={(e) => setArgs(e.target.value)}
        />
      </label>
      <label className="field">
        {t("process")}
        <input name="process" defaultValue={game?.config.process ?? ""} />
      </label>
      <label className="field">
        {t("tags")}
        <input name="tags" defaultValue={game?.config.tags.join(", ")} />
      </label>
      <div className="toolbar toolbar-end">
        <button type="button" className="btn g" onClick={() => close(null)}>
          {t("cancel")}
        </button>
        <button className="btn" disabled={!path || busy}>
          {t("save")}
        </button>
      </div>
    </form>
  );
}

function CollectionForm({ collection }: { collection?: Collection }) {
  const { t } = useTranslation();
  const { act } = useActions();
  const close = useStore((s) => s.setDialog);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const f = new FormData(event.currentTarget);
    if (
      await act(
        () =>
          api.saveCollection(
            String(f.get("name")),
            String(f.get("color")),
            collection?.id,
          ),
        ["collections"],
      )
    )
      close(null);
    else setBusy(false);
  };
  return (
    <form onSubmit={(e) => void submit(e)}>
      <h2 id="dialog-title">
        {t(collection ? "editCollection" : "createCollection")}
      </h2>
      <label className="field">
        {t("name")}
        <input
          name="name"
          maxLength={80}
          defaultValue={collection?.name}
          required
        />
      </label>
      <label className="field">
        {t("color")}
        <input
          name="color"
          type="color"
          defaultValue={collection?.color ?? "#AF2BBF"}
        />
      </label>
      <div className="toolbar toolbar-end">
        <button type="button" className="btn g" onClick={() => close(null)}>
          {t("cancel")}
        </button>
        <button className="btn" disabled={busy}>
          {t("save")}
        </button>
      </div>
    </form>
  );
}

function Onboarding() {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const scanning = useStore((s) => s.scanning);
  const scanProvider = useStore((s) => s.scanProvider);
  const [finishing, setFinishing] = useState(false);
  const { games } = useData();
  const { save } = useActions();
  const close = useStore((s) => s.setDialog);
  const navigate = useNavigate();
  const finish = async (enter: boolean) => {
    if (finishing) return;
    setFinishing(true);
    if (await save({ onboarded: true })) {
      close(null);
      if (enter) navigate("/library");
    } else setFinishing(false);
  };
  return (
    <>
      <h2 id="dialog-title">
        {t(
          [
            "welcome",
            "onboardingLanguage",
            "platforms",
            "onboardingScan",
            "onboardingReview",
            "onboardingReady",
          ][step],
        )}
      </h2>
      <div className="onboarding-progress">
        <span>{t("onboardingStep", { current: step + 1, total: 6 })}</span>
        <progress max={6} value={step + 1} aria-label={t("onboardingStep", { current: step + 1, total: 6 })} />
      </div>
      {step === 0 && <p className="mut">{t("emptyLibrary")}</p>}
      {step === 1 && (
        <>
          <Language />
          <Appearance basic />
        </>
      )}
      {step === 2 && <Platforms />}
      {step === 3 && <div className="stack">
        {scanning && <p className="mut" role="status">{scanProvider ? t("scanning", { provider: scanProvider }) : t("scanPreparing")}</p>}
        <div><ScanButton /></div>
      </div>}
      {step === 4 &&
        (games.length ? (
          games.slice(0, 15).map((game) => (
            <p className="kv" key={game.id}>
              {game.name}
              <span>{game.platform}</span>
            </p>
          ))
        ) : (
          <p className="mut">{t("noResults")}</p>
        ))}
      <div className="toolbar toolbar-end">
        <button className="btn g" disabled={finishing} onClick={() => void finish(false)}>
          {t("skip")}
        </button>
        {step > 0 && (
          <button className="btn g" onClick={() => setStep(step - 1)}>
            {t("back")}
          </button>
        )}
        <button
          className="btn"
          disabled={finishing || (step === 3 && scanning)}
          onClick={() => (step === 5 ? void finish(true) : setStep(step + 1))}
        >
          {t(step === 5 ? "enter" : "next")}
        </button>
      </div>
    </>
  );
}

export default function Dialogs() {
  const { t } = useTranslation();
  const dialog = useStore((s) => s.dialog);
  const close = useStore((s) => s.setDialog);
  const notices = useStore((s) => s.notices);
  const clearNotices = useStore((s) => s.clearNotices);
  const toast = useStore((s) => s.toast);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const current = ref.current;
    if (dialog && current && !current.open) current.showModal();
  }, [dialog]);
  if (!dialog) return null;
  return (
    <dialog
      ref={ref}
      className={dialog.kind === "quickLaunch" ? "dialog quick-launch-dialog" : "dialog"}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (dialog.kind !== "onboarding") close(null);
      }}
    >
      {toast?.error && (
        <p className="alert" role="alert">
          {toast.text}
        </p>
      )}
      {dialog.kind === "quickLaunch" && <QuickLaunch />}
      {dialog.kind === "game" && (
        <GameForm
          key={dialog.game?.id ?? dialog.path ?? "new"}
          game={dialog.game}
          dropped={dialog.path}
        />
      )}
      {dialog.kind === "collection" && (
        <CollectionForm
          key={dialog.collection?.id ?? "new"}
          collection={dialog.collection}
        />
      )}
      {dialog.kind === "onboarding" && <Onboarding />}
      {dialog.kind === "notifications" && (
        <>
          <h2 id="dialog-title">{t("notifications")}</h2>
          {notices.length ? (
            notices.map((n) => (
              <div key={n.id} className={n.error ? "alert" : "notice"}>
                {n.text}
              </div>
            ))
          ) : (
            <p className="mut">{t("noNotifications")}</p>
          )}
          <div className="toolbar toolbar-end">
            {notices.length > 0 && <button className="btn g" onClick={clearNotices}>{t("clearNotices")}</button>}
            <button className="btn g" onClick={() => close(null)}>
              {t("close")}
            </button>
          </div>
        </>
      )}
      {dialog.kind === "confirm" && (
        <>
          <h2 id="dialog-title">{t("confirm")}</h2>
          <p>{dialog.text}</p>
          <div className="toolbar toolbar-end">
            <button className="btn g" onClick={() => close(null)}>
              {t("cancel")}
            </button>
            <button
              className="btn"
              onClick={() => {
                close(null);
                void dialog.action();
              }}
            >
              {t("confirm")}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
