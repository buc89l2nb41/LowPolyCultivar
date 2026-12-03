const MODEL = /\.(glb|gltf|obj)$/i;

async function walk(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise((resolve, reject) =>
      (entry as FileSystemFileEntry).file((f) => resolve([f]), reject),
    );
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: File[] = [];
  // readEntries는 한 번에 최대 100개만 돌려줍니다.
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (part.length === 0) return out;
    out.push(...(await Promise.all(part.map(walk))).flat());
  }
}

export async function filesFromDrop(data: DataTransfer): Promise<File[]> {
  const loose = [...data.files];
  const entries = [...data.items].flatMap((item) => item.webkitGetAsEntry() ?? []);
  return entries.length > 0 ? (await Promise.all(entries.map(walk))).flat() : loose;
}

/** 모델 파일만 남기고, 여러 개일 때 이름이 겹치면 번호를 붙입니다. */
export function usableModels(files: File[]): File[] {
  const models = files.filter((f) => MODEL.test(f.name));
  if (models.length < 2) return models;
  const used = new Set<string>();
  return models
    .filter((f) => /\.glb$/i.test(f.name)) // 여러 개 처리는 .glb만 받습니다
    .map((file) => {
      let name = file.name;
      for (let n = 2; used.has(name.toLowerCase()); n++) {
        name = file.name.replace(/(\.glb)$/i, ` (${n})$1`);
      }
      used.add(name.toLowerCase());
      return name === file.name ? file : new File([file], name, { type: file.type });
    });
}
