import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { captureReference } from "../lib/scorer";
import { formatBytes, messageOf } from "../utils";
import { absoluteVerdict, VERDICT_LABEL } from "../lib/verdict";
import { Stage } from "./Stage";
import { Weight } from "./Weight";

export function QueueView({ files }: { files: File[] }) {
  const [job, setJob] = useState<api.BatchJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openName, setOpenName] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const userChose = useRef(false);

  useEffect(() => {
    const made = Object.fromEntries(files.map((f) => [f.name, URL.createObjectURL(f)]));
    setUrls(made);
    let alive = true;
    void (async () => {
      for (const file of files) {
        if (!alive) return;
        const ref = await captureReference(made[file.name]).catch(() => null);
        if (alive && ref) setThumbs((prev) => ({ ...prev, [file.name]: ref.thumb }));
      }
    })();
    return () => {
      alive = false;
      Object.values(made).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);

  useEffect(() => {
    let alive = true;
    // StrictMode가 효과를 두 번 실행해도 작업은 한 번만 시작합니다.
    const timer = setTimeout(async () => {
      try {
        const id = await api.startBatch(files);
        while (alive) {
          const next = await api.fetchBatch(id);
          if (!alive) return;
          setJob(next);
          if (next.status === "error") setError(next.error);
          if (next.status !== "running") return;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } catch (err) {
        if (alive) setError(messageOf(err));
      }
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [files]);

  const items = job?.progress.items;
  const byName = useMemo(
    () => new Map((items ?? []).map((item) => [item.originalFile, item])),
    [items],
  );
  const latest = [...byName.values()].filter((i) => i.output).at(-1)?.originalFile ?? null;

  useEffect(() => {
    if (latest && !userChose.current) setOpenName(latest);
  }, [latest]);

  const current = job?.status === "running" ? job.progress.currentFile : null;
  const shown = openName ?? current ?? files[0].name;
  const file = files.find((f) => f.name === shown) ?? files[0];
  const item = byName.get(shown);
  const runId = job?.progress.runId;
  const resultUrl =
    item?.output && runId ? `/output/${runId}/${encodeURIComponent(item.output)}` : null;

  const diff = item?.pass3.candidates.find(
    (c) => c.presetId === item.pass3.selectedPresetId,
  )?.maxDiff;

  const stateOf = (name: string): string => {
    const it = byName.get(name);
    if (it?.status === "failed") return "실패했습니다";
    if (it?.status === "fallback_original") return "텍스처만 줄였습니다";
    if (it?.finalFileSizeBytes != null) return formatBytes(it.finalFileSizeBytes);
    return name === current ? "줄이는 중" : "기다리는 중";
  };

  return (
    <main className="queue">
      <section className="queue-list" aria-label="모델 목록">
        <div className="work" role="status">
          <span>
            {job?.status === "done" ? "모두 끝났습니다" : "차례로 줄이는 중"} {byName.size}/
            {files.length}
          </span>
          <i>
            <b style={{ transform: `scaleX(${byName.size / files.length})` }} />
          </i>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <ul>
          {files.map((f) => (
            <li key={f.name}>
              <button
                type="button"
                className={f.name === current ? "row row-now" : "row"}
                aria-pressed={f.name === shown}
                onClick={() => {
                  userChose.current = true;
                  setOpenName(f.name);
                }}
              >
                {thumbs[f.name] ? <img src={thumbs[f.name]} alt="" /> : <i />}
                <span>
                  <strong>{f.name}</strong>
                  <small>
                    {formatBytes(f.size)} → {stateOf(f.name)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {runId && <p className="queue-path">output/{runId} 폴더에 저장합니다.</p>}
      </section>

      <Stage
        before={urls[shown] ?? null}
        after={resultUrl}
        beforeFaces={item?.originalTriangles || null}
        afterFaces={item?.finalTriangles}
      />

      <aside className="panel">
        <div className="panel-state">
          <h2>{shown}</h2>
          {diff != null && !item?.error ? (
            <p title="네 방향에서 본 화면의 픽셀 차이입니다. 낮을수록 원본과 비슷합니다.">
              <b className={`verdict-${absoluteVerdict(diff)}`}>
                {VERDICT_LABEL[absoluteVerdict(diff)]}
              </b>{" "}
              차이 {(diff * 100).toFixed(1)}%
            </p>
          ) : (
            <p>{item?.error ?? stateOf(shown)}</p>
          )}
        </div>
        <Weight
          label="면 수"
          kind="faces"
          before={item?.originalTriangles}
          after={item?.finalTriangles}
        />
        <Weight
          label="파일 크기"
          kind="bytes"
          before={file.size}
          after={item?.finalFileSizeBytes}
        />
        <div className="panel-end">
          <a
            className="btn btn-main"
            aria-disabled={!resultUrl}
            href={resultUrl ?? undefined}
            download={item?.output ?? undefined}
          >
            결과 저장
          </a>
        </div>
      </aside>
    </main>
  );
}
