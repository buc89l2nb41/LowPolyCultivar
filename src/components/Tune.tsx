import { useEffect, useState } from "react";
import type { Trial } from "../useTrial";
import type { GltfpackParams } from "../types";

interface TuneProps {
  trial: Trial;
  busy: boolean;
  onTune: (params: GltfpackParams, mode: "variants" | "exact") => void;
  onRefine: () => void;
}

const SLIDERS = [
  { key: "si", label: "남길 면 비율", min: 0.01, max: 1, step: 0.01, fallback: 0.85 },
  { key: "se", label: "허용 오차", min: 0.001, max: 0.5, step: 0.001, fallback: 0.01 },
  { key: "vp", label: "위치 정밀도", min: 1, max: 16, step: 1, fallback: 14 },
] as const;

const SWITCHES = [
  { key: "sa", label: "더 적극적으로 줄이기" },
  { key: "sp", label: "텍스처 경계도 합치기 (깨질 수 있음)" },
] as const;

export function Tune({ trial, busy, onTune, onRefine }: TuneProps) {
  const [params, setParams] = useState<GltfpackParams>(trial.cultivar.params);
  useEffect(() => setParams(trial.cultivar.params), [trial.cultivar.params]);

  return (
    <details className="tune">
      <summary>직접 조정</summary>
      {SLIDERS.map(({ key, label, min, max, step, fallback }) => (
        <label key={key} className="tune-slider">
          <span>
            {label}
            <output>{params[key] ?? fallback}</output>
          </span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={params[key] ?? fallback}
            onChange={(e) => setParams({ ...params, [key]: Number(e.target.value) })}
          />
        </label>
      ))}
      {SWITCHES.map(({ key, label }) => (
        <label key={key} className="tune-check">
          <input
            type="checkbox"
            checked={Boolean(params[key])}
            onChange={(e) => setParams({ ...params, [key]: e.target.checked || undefined })}
          />
          {label}
        </label>
      ))}
      <div className="tune-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => onTune(params, "exact")}>
          이 값으로 줄이기
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => onTune(params, "variants")}>
          비슷한 값도 시도
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onRefine}>
          이 결과에서 한 번 더 줄이기
        </button>
      </div>
      <code>{trial.cultivar.paramsCommand}</code>
    </details>
  );
}
