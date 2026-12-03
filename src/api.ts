import type { CultivateResponse, GltfpackParams } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("서버에 연결할 수 없습니다. npm run dev가 켜져 있는지 확인해 주세요.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error ?? "서버가 응답하지 않습니다. npm run dev가 켜져 있는지 확인해 주세요.");
  }
  return data as T;
}

function post<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

interface Source {
  workspaceId: string;
  cultivarId: string;
  cultivarName: string;
}

export function cultivate(file: File): Promise<CultivateResponse> {
  const form = new FormData();
  form.append("file", file);
  return request("/api/cultivate", { method: "POST", body: form });
}

export const recultivate = (source: Source) =>
  post<CultivateResponse>("/api/recultivate", source);

export const shrinkTextures = (source: Source) =>
  post<CultivateResponse>("/api/texture", source);

export const finetune = (
  source: Source,
  baseParams: GltfpackParams,
  mode: "variants" | "exact",
) => post<CultivateResponse>("/api/finetune", { ...source, baseParams, mode });

export function deleteWorkspace(workspaceId: string): void {
  void fetch(`/api/workspaces/${workspaceId}`, {
    method: "DELETE",
    keepalive: true,
  }).catch(() => undefined);
}

export interface BatchItem {
  output: string | null;
  originalFile: string;
  status: "ok" | "fallback_original" | "failed";
  originalTriangles: number;
  finalTriangles: number | null;
  finalFileSizeBytes: number | null;
  pass3: {
    selectedPresetId: string | null;
    candidates: { presetId: string; maxDiff: number | null }[];
  };
  error?: string;
}

export interface BatchJob {
  status: "running" | "done" | "error";
  progress: {
    current: number;
    total: number;
    currentFile: string | null;
    runId: string;
    items: BatchItem[];
  };
  error: string | null;
}

export async function startBatch(files: File[]): Promise<string> {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  const data = await request<{ jobId: string }>("/api/batch/upload", {
    method: "POST",
    body: form,
  });
  return data.jobId;
}

export const fetchBatch = (jobId: string) =>
  request<BatchJob>(`/api/batch/jobs/${jobId}`);
