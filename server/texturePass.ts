import { mkdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { runGltfpack } from "./gltfpack.js";
import {
  getTextureOptimizationPresets,
  paramsToArgs,
} from "./presets.js";
import { compareSpritePair } from "./spriteCompare.js";
import { getAbsoluteSpriteVerdict, isAutoSelectVerdict } from "./spriteStatus.js";

export interface TextureCandidate {
  presetId: string;
  fileSizeBytes: number;
  maxDiff: number | null;
  meanDiff: number | null;
}

export interface TexturePassResult {
  outputPath: string;
  selectedPresetId: string;
  fileSizeBytes: number;
  candidates: TextureCandidate[];
}

interface ScoredCandidate extends TextureCandidate {
  outputPath: string;
}

/** 기준은 항상 처음 올린 원본입니다. 면을 줄인 모델과 비교하면 차이가 두 번 쌓입니다. */
export async function runTexturePassPickSmallest(
  originalPath: string,
  sourcePath: string,
  workDir: string,
): Promise<TexturePassResult> {
  await mkdir(workDir, { recursive: true });
  const presets = getTextureOptimizationPresets();
  const scored: ScoredCandidate[] = [];

  const sourceStat = await stat(sourcePath);
  const sourceDiff =
    sourcePath === originalPath
      ? { maxDiff: 0, meanDiff: 0 }
      : await compareSpritePair(originalPath, sourcePath);
  scored.push({
    presetId: "source",
    fileSizeBytes: sourceStat.size,
    maxDiff: sourceDiff.maxDiff,
    meanDiff: sourceDiff.meanDiff,
    outputPath: sourcePath,
  });

  for (const preset of presets) {
    const safeId = preset.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const outputPath = path.join(workDir, `${safeId}.glb`);
    const reportPath = path.join(workDir, `${safeId}.json`);

    await runGltfpack(
      sourcePath,
      outputPath,
      paramsToArgs(preset.params),
      reportPath,
    );

    const fileStat = await stat(outputPath);
    const sprite = await compareSpritePair(originalPath, outputPath);
    scored.push({
      presetId: preset.id,
      fileSizeBytes: fileStat.size,
      maxDiff: sprite.maxDiff,
      meanDiff: sprite.meanDiff,
      outputPath,
    });

    await unlink(reportPath).catch(() => undefined);
  }

  // 면을 줄일 때 이미 기준을 넘었다면, 거기서 거의 더 나빠지지 않는 것까지 받습니다.
  const acceptable = scored.filter(
    (item) =>
      isAutoSelectVerdict(getAbsoluteSpriteVerdict(item.maxDiff ?? 1)) ||
      (item.maxDiff ?? 1) <= sourceDiff.maxDiff + 0.005,
  );
  const pool =
    acceptable.length > 0
      ? acceptable
      : scored.filter((item) => item.presetId === "source");

  const best = pool.reduce((left, right) =>
    right.fileSizeBytes < left.fileSizeBytes ? right : left,
  );

  const candidates: TextureCandidate[] = scored.map(
    ({ outputPath: _outputPath, ...rest }) => rest,
  );

  return {
    outputPath: best.outputPath,
    selectedPresetId: best.presetId,
    fileSizeBytes: best.fileSizeBytes,
    candidates,
  };
}
