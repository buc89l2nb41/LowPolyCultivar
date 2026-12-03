export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) {
    const kb = bytes / 1000;
    return `${kb < 100 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}
