import { useEffect, useState } from "react";
import { useTrial } from "../useTrial";
import { absoluteVerdict, VERDICT_LABEL } from "../lib/verdict";
import { baseName, formatBytes } from "../utils";
import { Stage } from "./Stage";
import { TrialStrip } from "./TrialStrip";
import { Tune } from "./Tune";
import { Weight } from "./Weight";

/** 올린 .glb는 서버 응답을 기다리지 않고 바로 보여 줍니다. */
function useLocalPreview(file: File): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.name.toLowerCase().endsWith(".glb")) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function TrialView({ file }: { file: File }) {
  const local = useLocalPreview(file);
  const t = useTrial(file);
  const { root, selected, work } = t;

  const texture = t.texture === "failed" ? undefined : t.texture;
  const chosen = texture?.options.find((o) => o.id === texture.chosen);
  const resultUrl = chosen?.url ?? selected?.cultivar.outputUrl ?? null;
  const resultBytes =
    chosen?.bytes ??
    (t.texture === "failed" ? selected?.cultivar.stats.fileSizeBytes : undefined);
  const diff = chosen?.maxDiff ?? selected?.score?.maxDiff;
  const verdict =
    selected?.verdict && chosen && chosen.id !== "source" && selected.verdict !== "different"
      ? absoluteVerdict(chosen.maxDiff)
      : selected?.verdict;
  const ready = Boolean(resultUrl && resultBytes != null);

  return (
    <main className="trial">
      <Stage
        before={local ?? root?.previewUrl ?? null}
        after={resultUrl}
        beforeFaces={root?.stats.triangles}
        afterFaces={selected?.cultivar.stats.triangles}
      />

      <aside className="panel">
        <div className="panel-state" aria-live="polite">
          {selected?.verdict ? (
            <h2>{selected.id === t.pickId ? "가장 가벼운 추천 결과" : "직접 고른 결과"}</h2>
          ) : (
            <h2>{t.error ? "줄이지 못했습니다" : "가장 가벼운 결과를 찾고 있습니다"}</h2>
          )}
          {selected?.verdict && diff != null && (
            <p title="네 방향에서 본 화면의 픽셀 차이입니다. 낮을수록 원본과 비슷합니다.">
              <b className={`verdict-${verdict}`}>{VERDICT_LABEL[verdict!]}</b> 차이{" "}
              {(diff * 100).toFixed(1)}%
            </p>
          )}
        </div>

        <Weight
          label="면 수"
          kind="faces"
          before={root?.stats.triangles}
          after={selected?.cultivar.stats.triangles}
        />
        <Weight label="파일 크기" kind="bytes" before={file.size} after={resultBytes} />

        {texture && (
          <fieldset className="textures">
            <legend>텍스처 크기</legend>
            <div className="segment">
              {texture.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={o.id === texture.chosen}
                  title={formatBytes(o.bytes)}
                  onClick={() => t.chooseTexture(selected!.id, o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {t.error && (
          <p className="notice" role="alert">
            {t.error}
          </p>
        )}

        <div className="panel-end">
          {work && (
            <div className="work" role="status">
              <span>
                {work.label}
                {work.total > 0 && ` ${work.done}/${work.total}`}
              </span>
              <i className={work.total ? "" : "work-open"}>
                <b style={work.total ? { transform: `scaleX(${work.done / work.total})` } : undefined} />
              </i>
            </div>
          )}
          <a
            className="btn btn-main"
            aria-disabled={!ready}
            href={ready ? resultUrl! : undefined}
            download={`${baseName(file.name)}-light.glb`}
          >
            결과 저장
          </a>
        </div>

        {selected && (
          <Tune trial={selected} busy={Boolean(work)} onTune={t.tune} onRefine={t.refineSelected} />
        )}
      </aside>

      <TrialStrip
        trials={t.trials}
        pickId={t.pickId}
        selectedId={selected?.id ?? null}
        onSelect={t.select}
      />
    </main>
  );
}
