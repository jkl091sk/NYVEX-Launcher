import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Collection, Game } from "./api";

export type DialogState =
  | { kind: "quickLaunch" }
  | { kind: "game"; game?: Game; path?: string }
  | { kind: "collection"; collection?: Collection }
  | { kind: "notifications" }
  | { kind: "onboarding" }
  | { kind: "confirm"; text: string; action: () => Promise<unknown> };

type Notice = { id: number; text: string; error: boolean };
export type LibraryView = {
  platform: string; status: string; sort: string; tag: string;
  collection: string; hidden: boolean; layout: string; limit: number;
};

interface State {
  libraryViews: Record<string, LibraryView | undefined>;
  setLibraryView: (key: string, view: LibraryView) => void;
  launching: Record<string, true | undefined>;
  setLaunching: (id: string, active: boolean) => void;
  scanning: boolean;
  scanProvider: string;
  setScan: (scanning: boolean, provider?: string) => void;
  clearNotices: () => void;
  search: string;
  dialog: DialogState | null;
  notices: Notice[];
  toast: Notice | null;
  setSearch: (search: string) => void;
  setDialog: (dialog: DialogState | null) => void;
  notify: (text: string, error?: boolean) => void;
}
let nextNotice = 0;
export const useStore = create<State>()(persist((set) => ({
  libraryViews: {},
  setLibraryView: (key, view) => set(({ libraryViews }) => ({
    libraryViews: { ...libraryViews, [key]: view },
  })),
  launching: {},
  setLaunching: (id, active) => set(({ launching }) => {
    if (active === Boolean(launching[id])) return {};
    const next = { ...launching };
    if (active) next[id] = true;
    else delete next[id];
    return { launching: next };
  }),
  scanning: false,
  scanProvider: "",
  setScan: (scanning, scanProvider = "") => set({ scanning, scanProvider }),
  clearNotices: () => set({ notices: [], toast: null }),
  search: "",
  dialog: null,
  notices: [],
  toast: null,
  setSearch: (search) => set({ search }),
  setDialog: (dialog) => set({ dialog }),
  notify: (text, error = false) => {
    const notice = { id: ++nextNotice, text, error };
    set(({ notices }) => ({
      notices: [notice, ...notices].slice(0, 40),
      toast: notice,
    }));
    window.setTimeout(
      () =>
        set(({ toast }) => (toast?.id === notice.id ? { toast: null } : {})),
      4200,
    );
  },
}), {
  name: "nyvex-library-views",
  partialize: ({ libraryViews }) => ({
    libraryViews: Object.fromEntries(
      Object.entries(libraryViews).map(([key, view]) => [
        key, view ? { ...view, limit: 80 } : undefined,
      ]),
    ),
  }),
}));
