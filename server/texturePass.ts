import { mkdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { runGltfpack } from "./gltfpack.js";
import {
  getTextureOptimizationPresets,
  paramsToArgs,
} from "./presets.js";
import { compareSpritePair } from "./spriteCompare.js";
import { AUTO_SELECT_MAX_DIFF } from "./spriteStatus.js";

export interface TextureCandidate {
  presetId: string;
  fileSizeBytes: number;
  maxDiff: number | null;
  meanDiff: number | null;
  /** 가장 큰 텍스처의 한 변 (px). 텍스처가 없으면 0 */
  maxTexture: number;
}

export interface TexturePassOptions {
  /** 이보다 작게 줄인 후보는 고르지 않습니다. 원본 텍스처가 더 작으면 원본 크기가 기준입니다. */
  minTextureSize?: number;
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
  options: TexturePassOptions = {},
): Promise<TexturePassResult> {
  await mkdir(workDir, { recursive: true });
  const presets = getTextureOptimizationPresets();
  const scored: ScoredCandidate[] = [];

  const sourceStat = await stat(sourcePath);
  // 원본과 원본을 비교해도 텍스처 크기와 렌더 상태를 같이 확인할 수 있습니다.
  const measured = await compareSpritePair(originalPath, sourcePath);
  const sourceDiff =
    sourcePath === originalPath ? { ...measured, maxDiff: 0, meanDiff: 0 } : measured;
  scored.push({
    presetId: "source",
    fileSizeBytes: sourceStat.size,
    maxDiff: sourceDiff.maxDiff,
    meanDiff: sourceDiff.meanDiff,
    maxTexture: sourceDiff.maxTexture,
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
      maxTexture: sprite.maxTexture,
      outputPath,
    });

    await unlink(reportPath).catch(() => undefined);
  }

  // 최종 파일도 원본과 비교해 기준 안이어야 합니다. 없으면 텍스처를 줄이지 않은 파일을 씁니다.
  const floor = Math.min(options.minTextureSize ?? 0, sourceDiff.maxTexture);
  const acceptable = scored.filter(
    (item) =>
      (item.presetId === "source" || item.maxTexture >= floor) &&
      (item.maxDiff ?? 1) < AUTO_SELECT_MAX_DIFF,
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
