// LowPoly Cultivar MCP 플러그인 (stdio). MakerHub 플러그인 약속(contract 1)을 따릅니다.
// 실행: node --import tsx server/mcp/server.ts
// 표준 출력은 MCP 메시지 전용입니다. 기록은 log()(표준 오류)로만 씁니다.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { existsSync, statSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareImageName,
  DEFAULT_MIN_TEXTURE_SIZE,
  finalMaxDiff,
  runSingleFilePipeline,
  type BatchManifestEntry,
} from "../batchPipeline.js";
import { getAbsoluteSpriteVerdict } from "../spriteStatus.js";
import { closeSpriteBrowser } from "../spriteCompare.js";
import { ALL_PRESET_COUNT } from "../presets.js";
import { runJob, log, PluginError, HUB_MODE, OUTPUT_DIR, type Extra, type Job } from "./hub.js";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA_DIR = path.join(PROJECT_ROOT, "data");

const server = new McpServer({ name: "lowpoly-cultivar", version: "0.1.0" });

function resolveInput(p: string, kind: "file" | "dir"): string {
  const abs = path.resolve(p); // 상대 경로는 플러그인 폴더 기준 (허브는 절대 경로를 넘김)
  if (!existsSync(abs)) throw new PluginError("bad_input", `없는 경로입니다: ${abs}`);
  const st = statSync(abs);
  if (kind === "file" && (!st.isFile() || path.extname(abs).toLowerCase() !== ".glb"))
    throw new PluginError("bad_input", `.glb 파일이 아닙니다: ${abs}`);
  if (kind === "dir" && !st.isDirectory()) throw new PluginError("bad_input", `폴더가 아닙니다: ${abs}`);
  return abs;
}

function summary(e: BatchManifestEntry) {
  return {
    file: e.originalFile,
    status: e.status,
    originalTriangles: e.originalTriangles,
    finalTriangles: e.finalTriangles,
    finalFileSizeBytes: e.finalFileSizeBytes,
    geometryPreset: e.pass2.selectedName ?? e.pass1.selectedName,
    geometryMaxDiff: e.pass2.maxDiff ?? e.pass1.maxDiff,
    texturePreset: e.pass3.selectedPresetId,
    // 최종 파일(텍스처까지 줄인 것)을 원본과 직접 비교한 값과 판정
    finalMaxDiff: finalMaxDiff(e),
    finalVerdict: finalMaxDiff(e) == null ? null : getAbsoluteSpriteVerdict(finalMaxDiff(e)!),
    compareImage: e.output ? compareImageName(e.output) : null,
    durationSec: e.durationSec,
    error: e.error ?? null,
  };
}

// 파일 하나를 돌리고 결과 파일 이름을 돌려줍니다. 결과 GLB는 job.dir/<원래 이름>.glb
async function cultivateOne(
  job: Job,
  input: string,
  minTextureSize: number,
): Promise<{ entry: BatchManifestEntry; files: string[] }> {
  const entry = await runSingleFilePipeline(DATA_DIR, input, job.dir, job.id, { minTextureSize });
  const files = entry.output
    ? [entry.output, compareImageName(entry.output)].filter((f) => existsSync(path.join(job.dir, f)))
    : [];
  return { entry, files };
}

// ---------- 파일 하나 ----------
const minTextureSize = z
  .number()
  .int()
  .min(0)
  .max(8192)
  .default(DEFAULT_MIN_TEXTURE_SIZE)
  .describe(
    `텍스처를 이보다 작게 줄이지 않습니다 (px, 기본 ${DEFAULT_MIN_TEXTURE_SIZE}). 원본 텍스처가 더 작으면 원본 크기를 지킵니다. 0이면 제한 없음`,
  );

const oneShape = {
  input: z.string().min(1).describe("줄일 .glb 파일의 절대 경로"),
  minTextureSize,
};

server.registerTool(
  "cultivate_glb",
  {
    title: "GLB 하나 줄이기",
    description:
      `GLB 하나를 gltfpack 프리셋 ${ALL_PRESET_COUNT}개로 줄여 보고, 4각도 스프라이트 비교로 원본과 비슷한 것 중 면 수가 가장 적은 결과를 고른 뒤 텍스처까지 줄입니다. ` +
      "결과는 줄인 .glb, 원본과 결과를 네 방향에서 나란히 그린 <이름>.compare.png, report.json(면 수, 용량, 고른 프리셋, 최종 파일의 원본 대비 차이)입니다. 비교 화면이 제대로 그려지지 않으면 결과를 고르지 않고 실패로 알립니다. 돈이 들지 않습니다. 파일 하나에 수십 초~몇 분 걸릴 수 있고, 시작한 뒤에는 중간에 멈추지 않습니다.",
    inputSchema: oneShape,
  },
  (args, extra) =>
    runJob({ tool: "cultivate_glb", args, extra: extra as unknown as Extra, paid: false, schema: z.object(oneShape) }, async (job) => {
      const input = resolveInput(args.input, "file");
      await job.progress(0, 1, `${path.basename(input)} 줄이는 중입니다 (시간이 걸립니다)`);
      try {
        const { entry, files } = await cultivateOne(job, input, args.minTextureSize);
        await writeFile(path.join(job.dir, "report.json"), JSON.stringify(summary(entry), null, 2) + "\n");
        if (entry.status === "failed") throw new PluginError("internal", entry.error ?? "처리에 실패했습니다.", false);
        await job.progress(1, 1, "끝났습니다");
        return { files: [...files, "report.json"] };
      } finally {
        await closeSpriteBrowser();
      }
    }),
);

// ---------- 폴더 ----------
const folderShape = {
  inputDir: z.string().min(1).describe(".glb 파일이 든 폴더의 절대 경로 (하위 폴더는 보지 않음)"),
  minTextureSize,
};

server.registerTool(
  "cultivate_folder",
  {
    title: "폴더 안 GLB 모두 줄이기",
    description:
      "폴더 안의 .glb를 하나씩 cultivate_glb와 같은 방식으로 줄입니다. 결과는 파일마다 줄인 .glb와 .compare.png, 전체 report.json입니다. 돈이 들지 않습니다. 취소하면 지금 파일을 마친 뒤 멈춥니다.",
    inputSchema: folderShape,
  },
  (args, extra) =>
    runJob({ tool: "cultivate_folder", args, extra: extra as unknown as Extra, paid: false, schema: z.object(folderShape) }, async (job) => {
      const dir = resolveInput(args.inputDir, "dir");
      const inputs = readdirSync(dir)
        .filter((f) => f.toLowerCase().endsWith(".glb"))
        .sort((a, b) => a.localeCompare(b))
        .map((f) => path.join(dir, f));
      if (!inputs.length) throw new PluginError("bad_input", `.glb 파일이 없습니다: ${dir}`);
      const files: string[] = [];
      const report: ReturnType<typeof summary>[] = [];
      try {
        for (let i = 0; i < inputs.length; i++) {
          if (job.signal.aborted) throw new PluginError("cancelled", `${i}/${inputs.length}개를 마치고 멈췄습니다.`);
          await job.progress(i, inputs.length, `${path.basename(inputs[i])} 줄이는 중입니다 (${i + 1}/${inputs.length})`);
          const r = await cultivateOne(job, inputs[i], args.minTextureSize);
          files.push(...r.files);
          job.files.push(...r.files, "report.json");
          report.push(summary(r.entry));
          await writeFile(path.join(job.dir, "report.json"), JSON.stringify(report, null, 2) + "\n");
        }
      } finally {
        await closeSpriteBrowser();
      }
      const failed = report.filter((r) => r.status === "failed");
      if (failed.length === report.length)
        throw new PluginError("internal", `모든 파일이 실패했습니다: ${failed[0].error ?? "알 수 없는 오류"}`, false);
      await job.progress(
        inputs.length,
        inputs.length,
        failed.length ? `끝났습니다 (실패 ${failed.length}개, report.json 참고)` : "끝났습니다",
      );
      return { files: [...files, "report.json"] };
    }),
);

await mkdir(DATA_DIR, { recursive: true });
const transport = new StdioServerTransport();
await server.connect(transport);
process.stdin.on("close", () => {
  closeSpriteBrowser().finally(() => process.exit(0));
});
log(`lowpoly-cultivar MCP ready (hub mode: ${HUB_MODE}, outputs: ${OUTPUT_DIR})`);
