import { useEffect, useRef, useState } from "react";
import type { MeshFormat } from "../../../packages/asset-system/mesh-formats";
import type { OptimizedGLB } from "../../../packages/asset-system/simplify-glb";
import { tr } from "./language";

export type ExportFormat = "glb" | "gltf" | "fbx" | MeshFormat;
export type ModelExportSource = {
  hasSelection: boolean;
  build: (selectedOnly: boolean) => Uint8Array;
};
type Preview = OptimizedGLB & { originalSize: number };

function size(bytes: number) {
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KiB" : (bytes / 1048576).toFixed(2) + " MiB";
}

function reduction(before: number, after: number) {
  return ((1 - after / before) * 100).toFixed(1) + "%";
}

function ExportStats({ result }: { result: Preview }) {
  return <>
    <table>
      <thead><tr><th/><th>{tr("Triangles", "三角面")}</th><th>{tr("File size", "文件大小")}</th></tr></thead>
      <tbody>
        <tr><th>{tr("Original", "原始")}</th><td>{result.beforeTriangles.toLocaleString()}</td><td>{size(result.originalSize)}</td></tr>
        <tr><th>{tr("Optimized", "优化后")}</th><td>{result.afterTriangles.toLocaleString()}</td><td>{size(result.bytes.length)}</td></tr>
        <tr><th>{tr("Reduction", "减少")}</th>
          <td>{reduction(result.beforeTriangles, result.afterTriangles)}</td>
          <td>{reduction(result.originalSize, result.bytes.length)}</td>
        </tr>
      </tbody>
    </table>
    <p>{result.originalSize === result.bytes.length
      ? tr("No size reduction. The original geometry will be exported.", "体积未减小，将导出原始几何。")
      : tr("Skinned and morph meshes are preserved.", "保留蒙皮和变形网格。")}</p>
  </>;
}

export function ModelExportDialog({ source, onClose, onExport }: {
  source: ModelExportSource;
  onClose: () => void;
  onExport: (selectedOnly: boolean, format: ExportFormat, prepared?: Uint8Array) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selectedOnly, setSelectedOnly] = useState(source.hasSelection);
  const [format, setFormat] = useState<ExportFormat>("glb");
  const [percent, setPercent] = useState(0);
  const [result, setResult] = useState<Preview>();
  const [error, setError] = useState("");

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (!percent) return;
    let worker: Worker;
    try {
      // Only the newly exported buffer is transferred. The scene's assets stay editable.
      const bytes = source.build(selectedOnly);
      const originalSize = bytes.byteLength;
      worker = new Worker(new URL("./simplify.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<OptimizedGLB | { error: string }>) => {
        if ("error" in data) setError(data.error);
        else setResult({ ...data, originalSize });
        worker.terminate();
      };
      worker.onerror = () => {
        setError(tr("Could not start the optimizer.", "无法启动优化器。"));
        worker.terminate();
      };
      worker.postMessage({ bytes, percent }, [bytes.buffer]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    return () => {
      worker.onmessage = worker.onerror = null;
      worker.terminate();
    };
  }, [source, selectedOnly, percent]);

  function resetPreview(nextPercent: number) {
    setResult(undefined);
    setError("");
    setPercent(nextPercent);
  }

  const title = tr("Export model", "导出模型");
  return <dialog ref={dialog} className="file-dialog export-dialog" aria-label={title}
    onClose={onClose} onKeyDown={e => e.stopPropagation()}>
    <h2>{title}</h2>
    <label>{tr("Scope", "范围")}
      <select value={selectedOnly ? "selection" : "scene"} onChange={e => {
        resetPreview(percent);
        setSelectedOnly(e.target.value === "selection");
      }}>
        <option value="scene">{tr("Entire scene", "完整场景")}</option>
        <option value="selection" disabled={!source.hasSelection}>{tr("Selected objects", "选中对象")}</option>
      </select>
    </label>
    <label>{tr("Format", "格式")}
      <select value={format} onChange={e => {
        resetPreview(0);
        setFormat(e.target.value as ExportFormat);
      }}>
        <option value="glb">GLB (.glb)</option>
        <option value="gltf">glTF (.zip)</option>
        <option value="fbx">FBX (.fbx)</option>
        <option value="obj">OBJ (.zip)</option>
        <option value="stl">STL (.stl)</option>
      </select>
    </label>
    {format === "glb" && <label>{tr("Geometry optimization", "几何优化")}
      <select value={percent} onChange={e => resetPreview(Number(e.target.value))}>
        <option value={0}>{tr("Off", "关闭")}</option>
        <option value={100}>{tr("Lossless", "无损")}</option>
        <option value={75}>{tr("Light · Keep 75%", "轻度 · 保留 75%")}</option>
        <option value={50}>{tr("Standard · Keep 50%", "标准 · 保留 50%")}</option>
        <option value={25}>{tr("Strong · Keep 25%", "强力 · 保留 25%")}</option>
      </select>
    </label>}
    {percent > 0 && <div aria-live="polite">
      {error ? <p role="alert">{error}</p> : result
        ? <ExportStats result={result} /> : tr("Optimizing…", "正在优化…")}
    </div>}
    <form method="dialog">
      <button>{tr("Cancel", "取消")}</button>
      <button className="primary" type="button" disabled={!!percent && !result} onClick={() => {
        dialog.current?.close();
        onExport(selectedOnly, format, percent ? result?.bytes : undefined);
      }}>{tr("Export…", "导出…")}</button>
    </form>
  </dialog>;
}
