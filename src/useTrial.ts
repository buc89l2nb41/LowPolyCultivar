import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import {
  captureReference,
  scoreAgainst,
  type Reference,
  type Score,
} from "./lib/scorer";
import { absoluteVerdict, AUTO_PICK_MAX, verdictIn, type Verdict } from "./lib/verdict";
import type { CultivarResult, GltfpackParams, RootOriginal } from "./types";
import { messageOf } from "./utils";

export interface Trial {
  id: string;
  cultivar: CultivarResult;
  score: Score | null;
  verdict: Verdict | null;
  thumb: string | null;
}

export interface TextureOption {
  id: string;
  label: string;
  url: string;
  bytes: number;
  /** 이 파일 그대로 원본과 비교한 값 */
  maxDiff: number;
}

export interface TextureSet {
  options: TextureOption[];
  chosen: string;
}

export interface Work {
  label: string;
  done: number;
  total: number;
}

/** 통과한 것 중 면이 가장 적은 결과. 자동 처리(server/spriteStatus.ts)와 같은 규칙입니다. */
function pickLightest(trials: Trial[]): Trial | null {
  return (
    trials
      .filter((t) => t.verdict && t.verdict !== "different" && t.score!.maxDiff < AUTO_PICK_MAX)
      .sort(
        (a, b) =>
          a.cultivar.stats.triangles - b.cultivar.stats.triangles ||
          a.score!.maxDiff - b.score!.maxDiff ||
          a.score!.meanDiff - b.score!.meanDiff,
      )[0] ?? null
  );
}

function judge(trials: Trial[]): Trial[] {
  const scores = trials.flatMap((t) => (t.score ? [t.score] : []));
  return trials.map((t) => ({
    ...t,
    verdict: t.score ? verdictIn(t.score, scores) : null,
  }));
}

const blank = (cultivar: CultivarResult): Trial => ({
  id: cultivar.id,
  cultivar,
  score: null,
  verdict: null,
  thumb: null,
});

export function useTrial(file: File) {
  const [root, setRoot] = useState<RootOriginal | null>(null);
  const [originalThumb, setOriginalThumb] = useState<string | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [pickId, setPickId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [textures, setTextures] = useState<Record<string, TextureSet | "failed">>({});
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState<string | null>(null);

  const workspace = useRef<string | null>(null);
  const reference = useRef<Reference | null>(null);
  const alive = useRef(true);
  const userChose = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // 서버 작업 폴더를 함께 쓰므로 요청은 한 번에 하나씩 보냅니다.
  const enqueue = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(job);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const scoreAll = useCallback(
    async (
      cultivars: CultivarResult[],
      label: string,
      onScored?: (trial: Trial) => void,
    ): Promise<Trial[]> => {
      const out: Trial[] = [];
      for (const cultivar of cultivars) {
        if (!alive.current) return [];
        setWork({ label, done: out.length, total: cultivars.length });
        const trial = blank(cultivar);
        try {
          const { score, thumb } = await scoreAgainst(
            reference.current!,
            cultivar.outputUrl,
          );
          trial.score = score;
          trial.thumb = thumb;
          trial.verdict = absoluteVerdict(score.maxDiff);
        } catch {
          // 읽지 못한 결과는 점수 없이 두고 추천에서 뺍니다
        }
        out.push(trial);
        onScored?.(trial);
      }
      return judge(out);
    },
    [],
  );

  const sourceOf = (trial: Trial) => ({
    workspaceId: workspace.current!,
    cultivarId: trial.id,
    cultivarName: trial.cultivar.name,
  });

  const addTrials = (more: Trial[]) =>
    setTrials((prev) => [...prev, ...more]);

  /** 고른 결과에서 한 번 더 줄이고, 더 가벼운 것이 통과하면 추가합니다. */
  const refine = useCallback(
    async (from: Trial): Promise<Trial | null> => {
      setWork({ label: "한 번 더 줄이는 중", done: 0, total: 0 });
      const data = await api.recultivate(sourceOf(from));
      const best = pickLightest(
        await scoreAll(data.batch.cultivars, "한 번 더 줄여 비교하는 중"),
      );
      if (
        !alive.current ||
        !best ||
        best.cultivar.stats.triangles >= from.cultivar.stats.triangles
      ) {
        return null;
      }
      addTrials([best]);
      return best;
    },
    [scoreAll],
  );

  useEffect(() => {
    alive.current = true;
    let started = false;
    const drop = () => {
      if (workspace.current) api.deleteWorkspace(workspace.current);
      workspace.current = null;
    };

    // StrictMode가 효과를 두 번 실행해도 업로드는 한 번만 합니다.
    const timer = setTimeout(() => {
      started = true;
      void enqueue(async () => {
        try {
          setWork({ label: "여러 방법으로 줄이는 중", done: 0, total: 0 });
          const data = await api.cultivate(file);
          workspace.current = data.workspaceId;
          if (!alive.current) return drop();
          setRoot(data.rootOriginal);
          const ordered = [...data.batch.cultivars].sort(
            (a, b) => b.stats.triangles - a.stats.triangles,
          );
          setTrials(ordered.map(blank));
          reference.current = await captureReference(data.rootOriginal.previewUrl);
          if (!alive.current) return;
          setOriginalThumb(reference.current.thumb);

          const scored = await scoreAll(ordered, "원본과 비교하는 중", (trial) =>
            setTrials((prev) => prev.map((t) => (t.id === trial.id ? trial : t))),
          );
          if (!alive.current) return;
          setTrials(scored);
          const first = pickLightest(scored);
          if (!first) {
            setWork(null);
            setError(
              "원본과 충분히 비슷한 결과가 없습니다. 아래에서 직접 골라 확인해 주세요.",
            );
            setSelectedId(scored[0]?.id ?? null);
            return;
          }
          setPickId(first.id);
          if (!userChose.current) setSelectedId(first.id);

          const second = await refine(first);
          if (!alive.current) return;
          if (second) {
            setPickId(second.id);
            if (!userChose.current) setSelectedId(second.id);
          }
        } catch (err) {
          if (alive.current) setError(messageOf(err));
        } finally {
          if (alive.current) setWork(null);
        }
      });
    }, 0);

    const onHide = (event: PageTransitionEvent) => {
      if (!event.persisted) drop();
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      alive.current = false;
      clearTimeout(timer);
      window.removeEventListener("pagehide", onHide);
      if (started) void queue.current.then(drop);
    };
  }, [file, enqueue, refine, scoreAll]);

  const selected = useMemo(
    () => trials.find((t) => t.id === selectedId) ?? null,
    [trials, selectedId],
  );

  // 고른 결과가 정해지면 텍스처까지 줄여 실제 저장 용량을 보여 줍니다.
  const needsTexture = selected && !textures[selected.id] ? selected : null;
  useEffect(() => {
    if (!needsTexture || work) return;
    const trial = needsTexture;
    const timer = setTimeout(() => {
      void enqueue(async () => {
        if (!alive.current) return;
        let result: TextureSet | "failed" = "failed";
        try {
          setWork({ label: "텍스처를 줄이는 중", done: 0, total: 0 });
          const data = await api.shrinkTextures(sourceOf(trial));
          const meshDiff = trial.score?.maxDiff ?? 1;
          const options: TextureOption[] = [
            {
              id: "source",
              label: "원본 크기",
              url: trial.cultivar.outputUrl,
              bytes: trial.cultivar.stats.fileSizeBytes,
              maxDiff: meshDiff,
            },
          ];
          for (const c of data.batch.cultivars) {
            if (!alive.current) return;
            const scored = await scoreAgainst(reference.current!, c.outputUrl).catch(() => null);
            if (!scored) continue;
            options.push({
              id: c.id,
              label: c.params.tl ? `${c.params.tl}px` : c.params.ts ? "절반" : "KTX2",
              url: c.outputUrl,
              bytes: c.stats.fileSizeBytes,
              maxDiff: scored.score.maxDiff,
            });
          }
          options.sort((a, b) => b.bytes - a.bytes);
          // server/texturePass.ts와 같은 규칙입니다 (자동으로는 256px 밑으로 줄이지 않음).
          const best = options
            .filter((o) => o.label !== "128px")
            // 직접 고른 결과가 이미 기준을 넘었다면, 그보다 나빠지지 않는 텍스처까지만 줄입니다.
            .filter((o) => o.maxDiff < Math.max(AUTO_PICK_MAX, meshDiff + 1e-4))
            .at(-1) ?? options[0];
          result = {
            chosen: best.id,
            options: options.filter(
              (o) => o.label.endsWith("px") || o.id === best.id || o.id === "source",
            ),
          };
        } catch {
          // 텍스처를 못 줄여도 면을 줄인 파일은 저장할 수 있습니다
        } finally {
          if (alive.current) {
            setTextures((prev) => ({ ...prev, [trial.id]: result }));
            setWork(null);
          }
        }
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [needsTexture, work, enqueue]);

  const select = useCallback((id: string) => {
    userChose.current = true;
    setSelectedId(id);
  }, []);

  const chooseTexture = useCallback((trialId: string, optionId: string) => {
    setTextures((prev) => {
      const set = prev[trialId];
      if (!set || set === "failed") return prev;
      return { ...prev, [trialId]: { ...set, chosen: optionId } };
    });
  }, []);

  const manual = (job: () => Promise<Trial | null>) =>
    enqueue(async () => {
      setError(null);
      try {
        const best = await job();
        if (best && alive.current) select(best.id);
      } catch (err) {
        if (alive.current) setError(messageOf(err));
      } finally {
        if (alive.current) setWork(null);
      }
    });

  const refineSelected = () =>
    selected &&
    manual(async () => {
      const best = await refine(selected);
      if (!best) setError("여기서 더 줄이면 원본과 많이 달라집니다.");
      return best;
    });

  const tune = (params: GltfpackParams, mode: "variants" | "exact") =>
    selected &&
    manual(async () => {
      setWork({ label: "직접 정한 값으로 줄이는 중", done: 0, total: 0 });
      const data = await api.finetune(sourceOf(selected), params, mode);
      const made = await scoreAll(data.batch.cultivars, "원본과 비교하는 중");
      addTrials(made);
      return pickLightest(made) ?? made[0] ?? null;
    });

  return {
    root,
    originalThumb,
    trials,
    pickId,
    selected,
    texture: selected ? textures[selected.id] : undefined,
    work,
    error,
    select,
    chooseTexture,
    refineSelected,
    tune,
  };
}
