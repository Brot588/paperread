import { loadStateJson, saveStateJson } from "./bridge";

export type RecentItem = {
  path: string;
  title: string;
  pages: number;
  page: number;
  at: number;
};

export type Bookmark = { page: number; label: string; at: number };

export type AppState = {
  recents: RecentItem[];
  progress: Record<string, number>;
  bookmarks: Record<string, Bookmark[]>;
  theme: "light" | "dark";
  sidebarHidden: boolean;
};

const DEFAULTS: AppState = {
  recents: [],
  progress: {},
  bookmarks: {},
  theme: "light",
  sidebarHidden: false,
};

export class Store {
  state: AppState = {
    recents: [],
    progress: {},
    bookmarks: {},
    theme: "light",
    sidebarHidden: false,
  };
  private timer: number | null = null;

  async load(): Promise<void> {
    try {
      const raw = await loadStateJson();
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AppState>;
      this.state = {
        recents: Array.isArray(parsed.recents) ? parsed.recents : [],
        progress: parsed.progress ?? {},
        bookmarks: parsed.bookmarks ?? {},
        theme: parsed.theme === "dark" ? "dark" : "light",
        sidebarHidden: Boolean(parsed.sidebarHidden),
      };
    } catch {
      this.state = JSON.parse(JSON.stringify(DEFAULTS)) as AppState;
    }
  }

  save(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void saveStateJson(JSON.stringify(this.state));
    }, 350);
  }

  touchRecent(path: string, title: string, pages: number, page: number): void {
    const rest = this.state.recents.filter((r) => r.path !== path);
    rest.unshift({ path, title, pages, page, at: Date.now() });
    this.state.recents = rest.slice(0, 12);
    this.save();
  }

  setProgress(path: string, page: number): void {
    this.state.progress[path] = page;
    const rec = this.state.recents.find((r) => r.path === path);
    if (rec) {
      rec.page = page;
      rec.at = Date.now();
    }
    this.save();
  }

  bookmarksFor(path: string): Bookmark[] {
    return this.state.bookmarks[path] ?? [];
  }

  toggleBookmark(path: string, page: number, label: string): Bookmark[] {
    const list = this.bookmarksFor(path).slice();
    const idx = list.findIndex((b) => b.page === page);
    if (idx >= 0) list.splice(idx, 1);
    else list.push({ page, label, at: Date.now() });
    list.sort((a, b) => a.page - b.page);
    this.state.bookmarks[path] = list;
    this.save();
    return list;
  }
}
