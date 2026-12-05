import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, defaults, desktop } from "./api";
import type { Settings } from "./api";
import { useStore } from "./state";

export function useData() {
  const games = useQuery({
    queryKey: ["games"],
    queryFn: api.games,
    enabled: desktop,
  });
  const running = useQuery({
    queryKey: ["running"],
    queryFn: api.running,
    enabled: desktop,
  });
  const collections = useQuery({
    queryKey: ["collections"],
    queryFn: api.collections,
    enabled: desktop,
  });
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings,
    enabled: desktop,
  });
  const platforms = useQuery({
    queryKey: ["platforms"],
    queryFn: api.platforms,
    enabled: desktop,
  });
  const steamPlaytime = useQuery({
    queryKey: ["steam-playtime"],
    queryFn: api.steamPlaytime,
    enabled: desktop,
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  return {
    steamPlaytime: steamPlaytime.data,
    games: games.data ?? [],
    running: running.data ?? [],
    collections: collections.data ?? [],
    settings: settings.data ?? defaults,
    platforms: platforms.data ?? [],
    ready: settings.isSuccess,
    loading: desktop && (games.isPending || settings.isPending),
    failed:
      games.isError ||
      settings.isError ||
      running.isError ||
      collections.isError ||
      platforms.isError,
  };
}

let settingsQueue: Promise<unknown> = Promise.resolve();

export function useActions() {
  const query = useQueryClient();
  const { t } = useTranslation();
  const notify = useStore((s) => s.notify);
  const fail = (error: unknown) => {
    const code = typeof error === "string" ? error : "unknown";
    const key = code === "storage" ? "storageError" : code;
    notify(t(key, { defaultValue: t("unknown") }), true);
  };
  const act = async (
    action: () => Promise<unknown>,
    keys: string[] = [],
    message?: string,
  ) => {
    try {
      await action();
      await Promise.all(
        keys.map((key) => query.invalidateQueries({ queryKey: [key] })),
      );
      if (message) notify(t(message));
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };
  const save = async (patch: Partial<Settings>, announce = false) => {
    try {
      const saving = settingsQueue.then(async () => {
        const current = query.getQueryData<Settings>(["settings"]) ?? defaults;
        query.setQueryData(
          ["settings"],
          await api.saveSettings({ ...current, ...patch }),
        );
      });
      settingsQueue = saving.catch(() => {});
      await saving;
      if (announce) notify(t("saved"));
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };
  const launch = async (id: string, profile?: string) => {
    const { launching, setLaunching } = useStore.getState();
    if (launching[id]) return;
    setLaunching(id, true);
    if (!(await act(() => api.launch(id, profile)))) setLaunching(id, false);
    void query.invalidateQueries({ queryKey: ["launch-history", id] });
  };
  return { act, save, fail, launch };
}
