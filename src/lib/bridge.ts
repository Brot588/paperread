import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function readPdfBytes(path: string): Promise<Uint8Array> {
  if (!inTauri) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`无法读取文件（${res.status}）`);
    return new Uint8Array(await res.arrayBuffer());
  }
  const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("read_pdf", { path });
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  return new Uint8Array(raw as number[]);
}

export async function pickPdfPath(): Promise<string | null> {
  if (!inTauri) return "sample.pdf";
  const picked = await open({
    multiple: false,
    directory: false,
    title: "选择 PDF 文件",
    filters: [{ name: "PDF 文档", extensions: ["pdf"] }],
  });
  if (typeof picked === "string") return picked;
  if (Array.isArray(picked) && typeof picked[0] === "string") return picked[0];
  return null;
}

export async function loadStateJson(): Promise<string> {
  if (inTauri) {
    try {
      return await invoke<string>("load_state");
    } catch {
      return "";
    }
  }
  return localStorage.getItem("paperread.state") ?? "";
}

export async function saveStateJson(json: string): Promise<void> {
  if (inTauri) {
    try {
      await invoke("save_state", { data: json });
    } catch {
      /* 忽略持久化失败 */
    }
    return;
  }
  localStorage.setItem("paperread.state", json);
}

export const winControls = {
  minimize() {
    if (inTauri) void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().minimize());
  },
  toggleMaximize() {
    if (inTauri) void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().toggleMaximize());
  },
  close() {
    if (inTauri) void import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().close());
  },
};

/** 桌面端拖拽：直接拿到绝对路径 */
export async function onDropFile(cb: (path: string) => void): Promise<void> {
  if (!inTauri) return;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().onDragDropEvent((event) => {
    const p = event.payload as { type: string; paths?: string[] };
    if (p.type === "drop" && p.paths && p.paths.length > 0 && p.paths[0].toLowerCase().endsWith(".pdf")) {
      cb(p.paths[0]);
    }
  });
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** 启动时系统传给本程序的 PDF 路径（双击关联文件） */
export async function initialFile(): Promise<string | null> {
  if (!inTauri) return null;
  try {
    return await invoke<string | null>("initial_file");
  } catch {
    return null;
  }
}

/** 把 .pdf 关联到本程序 */
export async function associatePdf(): Promise<string> {
  if (!inTauri) throw new Error("仅桌面版支持文件关联");
  return await invoke<string>("associate_pdf");
}
