function loadSDK() {
  return import.meta.env.PROD
    ? import("nova-web-sdk")
    : import(/* @vite-ignore */ new URL("sdk/src/Nova.js", document.baseURI).href);
}

import { profileRaster, type PassTiming } from "./gpu-profile";
import { createRasterMotion, type RasterQuality } from "./raster-motion";
import { fetchLinkedGLB } from "./linked-model";
import { tr, useLanguage, setLanguage } from "./language";
import { previewWorldMatrices } from "../../../packages/editor-core/src/scene-preview";
import {
  glbToOBJ,
  objToGLB,
} from "../../../packages/asset-system/obj-materials";
import {
  glbToMesh,
  meshToGLB,
  type MeshFormat,
} from "../../../packages/asset-system/mesh-formats";
import { zipSync } from "fflate";
import {
  packGLTF,
  resourcePath,
  splitGLB,
} from "../../../packages/asset-system/convert-gltf";
import { prepareGLTFImport } from "../../../packages/asset-system/prepare-gltf-import";
import { exportGLB } from "../../../packages/asset-system/export-glb";
import {
  createEditorRenderer,
  previewMaterial,
} from "../../../packages/render-contract/bridge";
import { WorldPanel } from "./WorldPanel";
import {
  defaultWorld,
  validateWorld,
  environmentSettings,
  validateEnvironmentBytes,
  type WorldSettings,
} from "../../../packages/editor-core/src/world";
import { SceneObjectProperties } from "./SceneObjectProperties";
import {
  createCamera,
  createLight,
  setPrimary,
  primaryCamera,
  sceneCamera,
  sceneDirectional,
  sceneLights,
  captureCamera,
  aimObject,
  aimLightAt,
  applyCameraLens,
} from "../../../packages/editor-core/src/scene-objects";
import { GroupTransform } from "./GroupTransform";
import {
  selectionFrame,
  selectionEdits,
  applySelectionEdits,
  readNodeTransform,
  writeNodeTransform,
  type TransformSpace,
} from "../../../packages/editor-core/src/selection-transform";
import { decodeModel, expandModel, ModelExpansionBudgetError } from "../../../packages/asset-system/model";
import { AssetProperties } from "./AssetProperties";
import {
  readGLB,
  writeGLB,
  defaultGeometry,
  makePrimitive,
  groundOffset,
  primitives,
  type PrimitiveType,
} from "../../../packages/asset-system/index";
import {
  defaultLighting,
  rendererLight,
  type LightingSettings,
} from "../../../packages/editor-core/src/lighting";
import { Menu } from "./Menu";
import { LightingPanel } from "./LightingPanel";
import {
  gridSteps,
  groundedTransform,
  surfaceQuery,
} from "../../../packages/editor-core/src/placement";
import type { ResourceDrag } from "./PlacementPreview";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SceneTree, type TreeCommand } from "./SceneTree";
import {
  inheritedFlag,
  subtreeIds,
  selectionRoots,
  assertEditable,
  reparentNodes,
  deleteNodes,
  duplicateNodes,
  groupNodes,
  ungroupNodes,
  setNodeFlag,
} from "../../../packages/editor-core/src/hierarchy";
import {
  packProject,
  unpackProject,
  type Recovery,
} from "../../../packages/editor-core/src/project";
import { listRecoveries, writeRecovery, removeRecovery } from "./recovery";
import { EditorHistory } from "../../../packages/editor-core/src/index";
import {
  identity,
  emptyScene,
  validateScene,
  type SceneNode,
  type Scene,
  type Transform,
} from "../../../packages/scene-schema/index";
import {
  worldMatrices,
  eulerQuaternion,
  quaternionEuler,
} from "../../../packages/scene-schema/transforms";
import {
  frameBounds,
  sceneBounds,
  type AssetBounds,
} from "../../../packages/editor-core/src/navigation";
import { Viewport, type ViewportRenderer } from "./Viewport";
import type { Camera } from "../../../packages/editor-core/src/viewport";
import { Icon } from "./Icon";
import "./style.css";
import "./theme.css";
import { AssetPreview } from "./asset-preview";

type Playback = {
  clip: number;
  time: number;
  speed: number;
  playing: boolean;
  loop: boolean;
};

type RenderMode = "raster" | "ray-tracing" | "hybrid";
type RasterPipeline = "forward" | "deferred";

type Renderer = {
  getSceneAssetBounds: (
    id: string,
  ) => { minimum: number[]; maximum: number[] } | null;
  pickScene: (ray: {
    origin: number[];
    direction: number[];
    includeIds?: string[];
    excludeIds?: string[];
  }) => { id: string; position: number[] } | null;
  setSceneOutlines: ViewportRenderer["setSceneOutlines"];
  setScene: (
    assets: { id: string; url: string; sourceSpace?: boolean; materialVariant?: number }[],
    instances: {
      id: string;
      assetId: string;
      world: number[];
      castShadow?: boolean;
    }[],
  ) => Promise<unknown>;
  setCamera: (camera: Camera) => void;
  getAnimations: (assetId: string) => { name: string; duration: number }[];
  getAnimationState: (id: string) => Playback;
  setAnimationState: (id: string, state: Partial<Playback>) => void;
  updateAnimations: (delta: number) => void;
  drawFrame: (options?: { overlap: boolean }) => Promise<unknown>;
  getShadows: () => { samples: number; halfResolution: boolean };
  getRasterPassTiming: () => PassTiming | null;
  setContinuousRendering: (enabled: boolean) => void;
  setAntiAliasing: (settings: { method: "smaa" }) => void;
  getRasterCapabilities: () => { deferred: boolean };
  prepareRasterPipelines: (options: { forward: boolean; deferred: boolean; transparency: boolean }) => Promise<void>;
  getViewportGrid: () => { enabled: boolean };
  setViewportGrid: (settings: {
    enabled: boolean; elevation: number; minorSpacing: number; majorSpacing: number;
    lineWidth: number; minorColor: number[]; majorColor: number[];
  }) => void;
  getRenderScale: () => number;
  setRenderScale: (scale: number) => void;
  enableOrbitControls: () => void;
  dispose: () => void;
  setClearColor: (c: number[]) => void;
  setLights: (lights: ReturnType<typeof sceneLights>) => void;
  getLightingCapabilities: () => {
    maxLights: number;
    directionalShadows: boolean;
    pointShadows: boolean;
    spotShadows: boolean;
    reason: string;
  };
  setRenderMode: (mode: RenderMode) => void;
  getRenderMode: () => RenderMode;
  getHybridCapabilities: () => { supported: boolean; temporalReconstruction: boolean; reason: string };
  setHybrid: (settings: {
    reflections: boolean;
    ambientOcclusion: boolean;
    temporalReconstruction: boolean;
    shadowSamples?: number;
    aoSamples?: number;
  }) => void;
  getRasterSettings: () => { pipeline: RasterPipeline };
  setRasterSettings: (settings: { pipeline: RasterPipeline }) => void;
  getCapabilities: () => {
    rayTracing: boolean;
    softwareRayTracing: boolean;
    reason: string;
  };
  setRayTracing: (settings: any) => void;
  getRayTracing: () => any;
  getAccumulatedSamples: () => number;
  setLighting: (mode: "pbr" | "unlit") => void;
  setShadows: (settings: {
    enabled?: boolean;
    softness?: number;
    samples?: number;
    halfResolution?: boolean;
  }) => void;
  setDirectionalLight: (light: {
    direction: number[];
    color: number[];
    intensity: number;
  }) => void;
  loadEnvironment: (url: string | null) => Promise<unknown>;
  setEnvironment: (settings: {
    fogMode?: number;
    fogColor?: number[];
    fogNear?: number;
    fogFar?: number;
    fogDensity?: number;
    rotation: number;
    intensity: number;
    backgroundIntensity: number;
    showBackground: boolean;
  }) => void;
};
function NumberField({
  value,
  label,
  step = 0.1,
  onValue,
}: {
  value: number;
  label: string;
  step?: number;
  onValue: (value: number) => void;
}) {
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(String(value));
  const update = (raw: string) => setDraft(raw);
  const commit = (raw: string) => {
    setEditing(false);
    if (
      raw.trim() !== "" &&
      Number.isFinite(Number(raw)) &&
      Number(raw) !== value
    )
      onValue(Number(raw));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      role="spinbutton"
      aria-label={label}
      aria-valuenow={value}
      value={editing ? draft : String(Number(value.toFixed(6)))}
      onFocus={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      onInput={(e) => update(e.currentTarget.value)}
      onChange={(e) => update(e.currentTarget.value)}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const current = Number(draft);
          update(
            String(
              (Number.isFinite(current) ? current : value) +
                (e.key === "ArrowUp" ? step : -step),
            ),
          );
        }
      }}
    />
  );
}
function NameField({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [id, value]);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
    else setDraft(value);
  };
  return (
    <input
      aria-label={tr("Name", "名称")}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(value);
          e.preventDefault();
        }
      }}
    />
  );
}
const history = new EditorHistory();
type SaveWindow = Window & {
        showSaveFilePicker?: (options: unknown) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
            abort: () => Promise<void>;
          }>;
        }>;
      };

const gpuProfileEnabled = new URLSearchParams(window.location.search).has("gpu-profile");

function App() {
  const language = useLanguage();
  useEffect(() => { document.documentElement.lang = language === "zh" ? "zh-CN" : "en"; }, [language]);
  const [, render] = useState(0),
    [selection, setPrimarySelection] = useState<string | null>(null),
    [selections, setSelections] = useState<string[]>([]),
    [mainPreview, setMainPreview] = useState(false),
    [cameraNotice, setCameraNotice] = useState(""),
    [viewportTool, setViewportTool] = useState<"select" | "translate" | "rotate" | "scale">("translate"),
    [viewportSettings, setViewportSettings] = useState(false),
    [transformSpace, setTransformSpace] = useState<TransformSpace>("local"),
    [recoveries, setRecoveries] = useState<Recovery[]>([]),
    [recoveryDismissed, setRecoveryDismissed] = useState(false),
    [recoveryReady, setRecoveryReady] = useState(false),
    [recoveryStatus, setRecoveryStatus] = useState(tr("Opening recovery storage", "恢复存储初始化中")),
    [status, setStatus] = useState(tr("Ready", "准备就绪")),
    [preview, setPreview] = useState(tr("Empty scene", "空场景")),
    [renderingBusy, setBusy] = useState(false),
    [sceneLoading, setSceneLoading] = useState(false),
    [downloadPercent, setDownloadPercent] = useState(0),
    [linkedModelLoading, setLinkedModelLoading] = useState(() =>
      !!new URLSearchParams(window.location.search).get("glb")),
    [projectBusy, setProjectBusy] = useState(false),
    [resourceDrag, setResourceDrag] = useState<ResourceDrag | null>(null),
    [autoGround, setAutoGround] = useState(true),
    [gridSnap, setGridSnap] = useState(true),
    [moveSnap, setMoveSnap] = useState(false),
    [lightAimId, setLightAimId] = useState<string | null>(null),
    [lit, setLit] = useState(true),
    [halfShadows, setHalfShadows] = useState(false),
    [renderMode, setRenderMode] = useState<RenderMode>("raster"),
    [rasterQuality, setRasterQuality] = useState<RasterQuality>("editing"),
    [integrator, setIntegrator] = useState("path"),
    [light, setLight] = useState<LightingSettings>(defaultLighting),
    [sidebarTab, setSidebarTab] = useState<"scene" | "project" | "settings">(
      "scene",
    ),
    [assetsOpen, setAssetsOpen] = useState(false),
    [mobileDrawer, setMobileDrawer] = useState<"scene" | "properties" | "assets" | null>(null),
    [inspectorTab, setInspectorTab] = useState<
      "object" | "geometry" | "material" | "lighting" | "world"
    >("object"),
    [gridStep, setGridStep] = useState(1),
    [assetBounds, setAssetBounds] = useState<AssetBounds>({}),
    [camera, setCamera] = useState<Camera>({
      yaw: 25,
      pitch: 20,
      distance: 8,
      exposure: 1,
    });
  const busy = renderingBusy || projectBusy;
  const profiling = useRef(false);
  const [profileRunning, setProfileRunning] = useState(false);
  const [profileResults, setProfileResults] = useState<string[]>([]);
  async function runRasterProfile() {
    const raw = renderer.current;
    if (!raw || profiling.current || busy || cameraFocus.current ||
        renderMode !== "raster" || mainPreview || runtime.current || playingAnimations.current.size) return;
    profiling.current = true;
    setProfileRunning(true);
    setProfileResults([]);
    const report = (line: string) => setProfileResults(lines => [...lines, line]);
    try {
      rasterMotion.finish();
      await profileRaster(raw, cameraLatest.current, report);
    } catch (error) {
      report(String(error));
    } finally {
      profiling.current = false;
      frameStats.current.last = 0;
      frameStats.current.average = 0;
      setProfileRunning(false);
      requestViewportFrame();
    }
  }
  const performanceLabel = useRef<HTMLOutputElement>(null);
  const frameStats = useRef({ last: 0, average: 0, idleTimer: 0 });
  useEffect(() => () => window.clearTimeout(frameStats.current.idleTimer), []);
  const viewportDirty = useRef(true);
  const wakeViewport = useRef<() => void>(() => {});
  function requestViewportFrame() {
    viewportDirty.current = true;
    wakeViewport.current();
  }

  function recordViewportFrame(cost: number) {
    if (!alive.current || profiling.current || document.hidden) return;
    rasterMotion.recordFrame(cost);
    const stats = frameStats.current;
    const now = performance.now();
    const interval = now - stats.last;
    stats.average = stats.last && interval < 500
      ? (stats.average ? stats.average * 0.85 + interval * 0.15 : interval)
      : 0;
    stats.last = now;
    window.clearTimeout(stats.idleTimer);
    stats.idleTimer = window.setTimeout(() => {
      stats.last = 0;
      stats.average = 0;
      if (performanceLabel.current)
        performanceLabel.current.textContent = `${cost.toFixed(1)} ms`;
    }, 350);
    if (performanceLabel.current) {
      const fps = stats.average ? `${Math.round(1000 / stats.average)} FPS · ` : "";
      performanceLabel.current.textContent = fps + `${cost.toFixed(1)} ms`;
    }
  }
  const environmentCache = useRef<{ bytes?: Uint8Array; url?: string }>({});
  const documentIO = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<Renderer | null>(null),
    urls = useRef<string[]>([]),
    assets = useRef<Record<string, Uint8Array>>({}),
    saved = useRef(JSON.stringify(history.scene)),
    generation = useRef(0),
    syncingScene = useRef(false),
    alive = useRef(true),
    renderQueue = useRef<Promise<void>>(Promise.resolve()),
    assetURLs = useRef(new Map<string, { bytes: Uint8Array; url: string }>()),
    helperData = useRef<Promise<{ name: string; world: number[] }[]> | null>(
      null,
    );
  const recoveryId = useRef(crypto.randomUUID());
  const selectMany = (ids: string[]) => {
    history.cancelPreview();
    setSelections(ids);
    if (
      ids.length > 1 ||
      history.scene.nodes.some(
        (n) => n.id === ids.at(-1) && (n.camera || n.light),
      )
    )
      setInspectorTab("object");
    setPrimarySelection(ids.at(-1) ?? null);
  };
  const select = (id: string | null) => selectMany(id ? [id] : []);
  const consumeAssetClick = useRef(false);
  const pendingGround = useRef<string | null>(null);
  const pendingFocus = useRef<{ root: string | null; animate: boolean } | null>(null),
    cameraLatest = useRef(camera);
  const cameraFocus = useRef<{from: Camera; to: Camera; started: number} | null>(null);
  const [rasterMotion] = useState(() => createRasterMotion(requestViewportFrame));
  function noteViewportMotion() {
    const raw = renderer.current;
    if (raw && !profiling.current) rasterMotion.move(raw, rasterQuality);
  }
  useEffect(() => {
    window.addEventListener("blur", rasterMotion.finish);
    return () => {
      window.removeEventListener("blur", rasterMotion.finish);
      rasterMotion.finish();
    };
  }, [rasterMotion]);
  const preparedOutlineAssets = useRef("");
  const renderedAssets = useRef("");
  cameraLatest.current = camera;
  const modelInput = useRef<HTMLInputElement>(null),
    projectInput = useRef<HTMLInputElement>(null);
  const scene = history.scene,
    node = scene.nodes.find((n) => n.id === selection),
    sceneKey = JSON.stringify(scene),
    dirty = sceneKey !== saved.current,
    modelDescendants = node ? subtreeIds(scene, [node.id]) : new Set<string>();
  const inspectedAsset = node?.assetId ? scene.assets[node.assetId] : undefined;
  const inspectedBytes = inspectedAsset ? assets.current[inspectedAsset.path] : undefined;
  const materialVariants = useMemo(() => {
    if (!inspectedBytes) return [];
    try {
      const variants = readGLB(inspectedBytes).json.extensions?.KHR_materials_variants?.variants;
      return Array.isArray(variants)
        ? variants.map((v: { name?: string }, i: number) => v.name || tr("Material variants", "材质变体") + (i + 1)) : [];
    } catch {
      return [];
    }
  }, [inspectedBytes]);
  let previewCamera: Camera | null = null;
  if (mainPreview)
    try {
      previewCamera = sceneCamera(scene);
    } catch {}
  const viewCamera = previewCamera ?? camera,
    activeSceneLight = scene.nodes.find((n) => n.light);
  const runtime = useRef<{ snapshot: Scene; time: number } | null>(null);
  const restorePreview = useRef(false);
  const submitPreview = useRef<((worlds?: Map<string, number[]>, hideGround?: boolean) => Promise<unknown>) | null>(null);
  const [scenePlaying, setScenePlaying] = useState(false);
  const hasBehavior = scene.nodes.some(n => n.previewBehavior);

  function stopScenePreview() {
    runtime.current = null;
    restorePreview.current = true;
    setScenePlaying(false);
    requestViewportFrame();
  }

  function toggleScenePreview() {
    if (runtime.current) { stopScenePreview(); return; }
    if (busy || history.isPreviewing || !submitPreview.current || !hasBehavior) return;
    runtime.current = { snapshot: history.scene, time: 0 };
    setScenePlaying(true);
    requestViewportFrame();
  }

  function behaviorControls() {
    if (!node || node.camera || node.light) return null;
    const behavior = node.previewBehavior;
    const apply = (value: typeof behavior) => edit(doc => {
      assertEditable(doc, [node.id]);
      const target = doc.nodes.find(n => n.id === node.id)!;
      if (value) target.previewBehavior = value;
      else delete target.previewBehavior;
    });
    return <fieldset disabled={busy || scenePlaying || inheritedFlag(scene, node.id, "locked")}>
      <legend>{tr("Preview behavior", "预览行为")}</legend>
      <label className="field">{tr("Behavior", "行为")}<select aria-label={tr("Behavior", "行为")} value={behavior?.kind ?? ""} onChange={e => {
        const kind = e.target.value;
        apply(kind === "spin" ? {kind, amount: 60} : kind === "bob" ? {kind, amount: .5} : undefined);
      }}>
        <option value="">{tr("None", "无")}</option><option value="spin">{tr("Spin around local Y", "绕本地 Y 轴旋转")}</option><option value="bob">{tr("Bob up and down", "上下浮动")}</option>
      </select></label>
      {behavior && <label className="field">{behavior.kind === "spin" ? tr("Speed (deg/s)", "速度（度/秒）") : tr("Amplitude (scene units)", "振幅（场景单位）")}
        <input type="number" min={behavior.kind === "spin" ? -360 : 0} max={behavior.kind === "spin" ? 360 : 10}
          step={behavior.kind === "spin" ? 1 : .1} value={behavior.amount} onChange={e => {
            const amount = e.target.valueAsNumber;
            if (Number.isFinite(amount)) apply({...behavior, amount: Math.max(behavior.kind === "spin" ? -360 : 0, Math.min(behavior.kind === "spin" ? 360 : 10, amount))});
          }} />
      </label>}
    </fieldset>;
  }

  const playingAnimations = useRef(new Set<string>());
  const [, refreshPlayback] = useState(0);
  useEffect(() => {
    if (busy) return;
    let frame = 0,
      previous: number | undefined,
      stopped = false,
      drawing = false;
    let lastPlaybackRefresh = 0;
    let hybridFrames = 0;
    const schedule = () => {
      if (!frame && !drawing && !stopped && !document.hidden)
        frame = requestAnimationFrame(tick);
    };
    const tick = async (now: number) => {
      frame = 0;
      // A previously scheduled frame must not queue behind setScene while
      // the import itself is already preparing the first visible frame.
      if (stopped || document.hidden || profiling.current || syncingScene.current) return;
      // Transform previews submit their own frame. Resume accumulation on release.
      if (history.isPreviewing && renderer.current?.getRenderMode() === "ray-tracing") return;
      drawing = true;
      const invalidated = viewportDirty.current;
      viewportDirty.current = false;
      const raw = renderer.current;
      if (raw) {
        const hadPlayback = playingAnimations.current.size > 0;
        for (const id of playingAnimations.current) {
          try {
            if (raw.getAnimationState(id).playing) continue;
          } catch {
            /* The instance may have been removed or hidden. */
          }
          playingAnimations.current.delete(id);
        }
        try {
          const delta = previous === undefined ? 0 : Math.min(.1, (now - previous) / 1000);
          if (restorePreview.current) {
            restorePreview.current = false;
            await submitPreview.current?.();
          }
          const session = runtime.current;
          if (session && submitPreview.current) {
            session.time += delta;
            await submitPreview.current(previewWorldMatrices(session.snapshot, session.time));
          }
          if (playingAnimations.current.size) {
            raw.updateAnimations(delta);
          }
          const focus = cameraFocus.current;
          if (focus) {
            const elapsed = Math.min(1, (performance.now() - focus.started) / 280);
            const eased = elapsed * elapsed * (3 - 2 * elapsed);
            const next = elapsed === 1 ? focus.to : {
              ...focus.to,
              distance: focus.from.distance + (focus.to.distance - focus.from.distance) * eased,
              target: focus.to.target?.map((value, axis) => {
                const start = focus.from.target?.[axis] ?? 0;
                return start + (value - start) * eased;
              }),
            };
            raw.setCamera(next);
            cameraLatest.current = next;
            setCamera(next);
            if (elapsed === 1) cameraFocus.current = null;
          }
          const mode = raw.getRenderMode();
          const active = !!(session || focus || hadPlayback);
          if (mode === "hybrid" && (invalidated || active)) hybridFrames = 8;
          if (invalidated || active || hybridFrames > 0 ||
              (mode === "ray-tracing" && raw.getAccumulatedSamples() < 64)) {
            const result = await raw.drawFrame({ overlap: rasterMotion.overlap });
            if (hybridFrames > 0) hybridFrames = result === "rendered" ? hybridFrames - 1 : 0;
            if (result !== "rendered" && !active && !viewportDirty.current) {
              drawing = false;
              return;
            }
          }
          if (
            !stopped &&
            hadPlayback &&
            (now - lastPlaybackRefresh >= 100 ||
              !playingAnimations.current.size)
          ) {
            lastPlaybackRefresh = now;
            refreshPlayback((value) => value + 1);
          }
        } catch (error) {
          if (!stopped) setStatus(String(error));
          playingAnimations.current.clear();
          cameraFocus.current = null;
          drawing = false;
          if (runtime.current) stopScenePreview();
          return;
        }
      }
      drawing = false;
      if (stopped) return;
      if (viewportDirty.current || restorePreview.current || runtime.current ||
          playingAnimations.current.size || cameraFocus.current || hybridFrames > 0 ||
          (raw?.getRenderMode() === "ray-tracing" && raw.getAccumulatedSamples() < 64)) {
        previous = now;
        schedule();
      } else {
        previous = undefined;
      }
    };
    const onVisibility = () => {
      previous = undefined;
      frameStats.current.last = 0;
      frameStats.current.average = 0;
      if (!document.hidden) requestViewportFrame();
    };
    wakeViewport.current = schedule;
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", requestViewportFrame);
    requestViewportFrame();
    return () => {
      stopped = true;
      wakeViewport.current = () => {};
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", requestViewportFrame);
      cancelAnimationFrame(frame);
    };
  }, [busy, renderMode]);

  function animationControls() {
    const raw = renderer.current;
    if (!raw || !node?.assetId || busy) return null;
    const id = node.id;
    let clips, state;
    try {
      clips = raw.getAnimations(node.assetId);
      if (!clips.length) return null;
      state = raw.getAnimationState(id);
    } catch {
      return null;
    }
    const apply = (patch: Partial<Playback>) => {
      try {
        raw.setAnimationState(id, patch);
        if (raw.getAnimationState(id).playing)
          playingAnimations.current.add(id);
        else playingAnimations.current.delete(id);
        refreshPlayback((value) => value + 1);
        requestViewportFrame();
      } catch (error) {
        setStatus(String(error));
      }
    };
    const duration = clips[state.clip].duration;
    return (
      <section aria-label={tr("Animation", "动画")}>
        <h3>{tr("Animation", "动画")}</h3>
        <label className="field">{tr("Clip", "片段")}{" "}
          <select
            value={state.clip}
            onChange={(e) => apply({ clip: Number(e.target.value), time: 0 })}
          >
            {clips.map((clip, index) => (
              <option key={index} value={index}>
                {clip.name || `片段 ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() =>
            apply({
              playing: !state.playing,
              ...(!state.playing && state.time >= duration ? { time: 0 } : {}),
            })
          }
        >
          {state.playing ? tr("Pause", "暂停") : tr("Play", "播放")}
        </button>
        <label className="field">{tr("Time (s)", "时间（秒）")}{" "}
          <input
            type="range"
            min={0}
            max={duration}
            step="any"
            value={state.time}
            onChange={(e) => apply({ time: Number(e.target.value) })}
          />
          {state.time.toFixed(2)} / {duration.toFixed(2)}
        </label>
        <label className="field">{tr("Speed", "速度")}{" "}
          <input
            type="range"
            min={0.1}
            max={4}
            step={0.1}
            value={state.speed}
            onChange={(e) => apply({ speed: Number(e.target.value) })}
          />
          {state.speed.toFixed(1)}×
        </label>
      </section>
    );
  }
  const refresh = () => render((n) => n + 1);
  const changeCamera = (value: Camera) => {
    if (mainPreview) return;
    cameraFocus.current = null;
    try {
      renderer.current?.setCamera(value);
      cameraLatest.current = value;
      setCamera(value);
      requestViewportFrame();
    } catch (e) {
      setStatus(String(e));
    }
  };
  const focusCamera = (to: Camera, animate = true) => {
    if (mainPreview) return;
    const from = cameraLatest.current;
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      changeCamera(to);
    } else if (from !== to) {
      cameraFocus.current = { from, to, started: performance.now() };
      requestViewportFrame();
    }
  };
  const rasterBeforeHybrid = useRef<RasterPipeline | null>(null);
  function applyRenderMode(raw: Renderer, mode: RenderMode) {
    if (raw.getRenderMode() === mode) return;
    if (mode === "hybrid") {
      const caps = raw.getHybridCapabilities();
      if (!caps.supported) throw Error(caps.reason);
      const { pipeline } = raw.getRasterSettings();
      raw.setHybrid({
        reflections: true,
        ambientOcclusion: true,
        temporalReconstruction: caps.temporalReconstruction,
        ...(caps.temporalReconstruction ? { shadowSamples: 1, aoSamples: 1 } : {}),
      });
      raw.setRenderMode(mode);
      rasterBeforeHybrid.current = pipeline;
    } else {
      raw.setRenderMode(mode);
      if (rasterBeforeHybrid.current !== null) {
        raw.setRasterSettings({ pipeline: rasterBeforeHybrid.current });
        rasterBeforeHybrid.current = null;
      }
    }
    setRenderMode(mode);
  }
  function changeRenderMode(mode: RenderMode) {
    renderQueue.current = renderQueue.current.catch(() => {}).then(async () => {
      const raw = renderer.current;
      if (!raw || raw.getRenderMode() === mode) return;
      setBusy(true);
      try {
        if (mode === "ray-tracing") {
          // The editor ground is blended. Remove it before probing ray capabilities.
          await submitPreview.current?.(undefined, true);
          const caps = raw.getCapabilities();
          if (!caps.rayTracing) throw Error(caps.reason);
          raw.setRayTracing({
            ...raw.getRayTracing(),
            maxBounces: 3,
            resolutionScale: 0.5,
            denoise: true,
          });
        }
        rasterMotion.finish();
        const wasRayTracing = raw.getRenderMode() === "ray-tracing";
        applyRenderMode(raw, mode);
        if (wasRayTracing) await submitPreview.current?.();
        await raw.drawFrame();
      } catch (e) {
        if (mode === "ray-tracing" && raw.getRenderMode() !== mode)
          await submitPreview.current?.().catch(() => {});
        setStatus(String(e));
      } finally {
        setBusy(false);
      }
    });
  }
  function changeIntegrator(value: string) {
    try {
      const raw = renderer.current;
      if (!raw) return;
      raw.setRayTracing({ ...raw.getRayTracing(), integrator: value });
      setIntegrator(value);
      requestViewportFrame();
    } catch (e) {
      setStatus(String(e));
    }
  }
  function changeLight(value: LightingSettings) {
    if (history.scene.nodes.some((n) => n.light)) return;
    try {
      renderer.current?.setLights([
        {
          id: "__studio",
          type: "directional",
          enabled: true,
          ...rendererLight(value),
          position: [0, 0, 0],
          range: 0,
          innerConeAngle: 0.35,
          outerConeAngle: 0.6,
          castShadow: value.shadows,
          shadowSoftness: value.softness,
        },
      ]);
      renderer.current?.setShadows({
        enabled: true,
        softness: 1,
      });
      setLight(value);
      requestViewportFrame();
    } catch (e) {
      setStatus(String(e));
    }
  }
  function changeShadowResolution(halfResolution: boolean) {
    try {
      rasterMotion.finish();
      renderer.current?.setShadows({ halfResolution });
      setHalfShadows(halfResolution);
      requestViewportFrame();
    } catch (e) {
      setStatus(String(e));
    }
  }
  function changeLit(value: boolean) {
    try {
      renderer.current?.setLighting(value ? "pbr" : "unlit");
      setLit(value);
      requestViewportFrame();
    } catch (e) {
      setStatus(String(e));
    }
  }
  const edit = (fn: Parameters<EditorHistory["commit"]>[0]) => {
    if (documentIO.current || runtime.current) return;
    try {
      history.commit(fn);
      refresh();
      setStatus(tr("Scene updated", "场景已更新"));
    } catch (e) {
      setStatus(String(e));
    }
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current++;
      void renderQueue.current.finally(() => renderer.current?.dispose());
      urls.current.forEach(URL.revokeObjectURL);
      if (environmentCache.current.url)
        URL.revokeObjectURL(environmentCache.current.url);
    };
  }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
      if (JSON.stringify(history.scene) !== saved.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  // Only transforms of mesh-only subtrees can reuse the last submitted scene.
  const transformPreview = useRef<{
    pending?: Parameters<typeof applySelectionEdits>[1];
    drawing: boolean;
    lastRefresh: number;
  } | null>(null);
  const quickPreview = history.isPreviewing && !!transformPreview.current;
  const syncKey = quickPreview ? null : sceneKey;

  function beginTransform() {
    const affected = subtreeIds(scene, selections);
    const canReuse = submitPreview.current && !mainPreview && !runtime.current &&
      !playingAnimations.current.size && !profiling.current &&
      !scene.nodes.some(n => affected.has(n.id) && (n.light || n.camera));
    transformPreview.current = canReuse
      ? { drawing: false, lastRefresh: performance.now() }
      : null;
    history.beginPreview();
    refresh();
  }

  function previewTransform(edits: Parameters<typeof applySelectionEdits>[1]) {
    const preview = transformPreview.current;
    if (!preview) {
      history.preview(draft => applySelectionEdits(draft, edits));
      refresh();
      return;
    }
    // Keep only the newest pointer position while the GPU finishes a frame.
    preview.pending = edits;
    if (preview.drawing) return;
    preview.drawing = true;
    renderQueue.current = renderQueue.current.then(async () => {
      while (alive.current && preview === transformPreview.current &&
             history.isPreviewing && preview.pending && submitPreview.current && renderer.current) {
        // Drag edits are absolute relative to the initial pose. Validate only
        // the newest edit when a frame is available, including its descendants.
        const latest = preview.pending;
        preview.pending = undefined;
        history.preview(draft => applySelectionEdits(draft, latest));
        await submitPreview.current(worldMatrices(history.scene));
        if (preview !== transformPreview.current || !history.isPreviewing) break;
        await renderer.current.drawFrame({ overlap: rasterMotion.overlap });
        const now = performance.now();
        if (now - preview.lastRefresh >= 80 && preview === transformPreview.current) {
          preview.lastRefresh = now;
          React.startTransition(refresh);
        }
      }
    }).catch(error => {
      if (preview === transformPreview.current) {
        transformPreview.current = null;
        history.cancelPreview();
        setStatus(String(error));
        refresh();
      }
    }).finally(() => { preview.drawing = false; });
  }
  useEffect(() => {
    let active = true;
    void listRecoveries()
      .then((v) => {
        if (active) {
          setRecoveries(v);
          setRecoveryReady(true);
          setRecoveryStatus(tr("Local recovery ready", "本机恢复已就绪"));
        }
      })
      .catch((e) => {
        if (active) {
          setRecoveryReady(true);
          setRecoveryStatus(`${tr("Recovery unavailable", "恢复不可用")}: ${e}`);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!recoveryReady || history.isPreviewing || projectBusy) return;
    let active = true;
    const snapshot = history.scene,
      baseline = saved.current,
      bytes = { ...assets.current };
    if (JSON.stringify(snapshot) !== baseline)
      setRecoveryStatus(tr("Updating recovery…", "恢复副本更新中…"));
    const timer = setTimeout(() => {
      const operation =
        JSON.stringify(snapshot) === baseline
          ? removeRecovery(recoveryId.current)
          : writeRecovery({
              id: recoveryId.current,
              updated: Date.now(),
              scene: snapshot,
              assets: bytes,
              savedSnapshot: baseline,
            });
      void operation
        .then(
          () =>
            active &&
            setRecoveryStatus(
              JSON.stringify(snapshot) === baseline
                ? tr("Project saved", "项目已保存")
                : tr("Recovery updated", "恢复副本已更新"),
            ),
        )
        .catch((e) => {
          if (active) setRecoveryStatus(`${tr("Recovery failed", "恢复副本失败")}: ${e}`);
        });
    }, 800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    sceneKey,
    dirty,
    recoveryReady,
    history.isPreviewing,
    saved.current,
    projectBusy,
  ]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        void exportProject();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  useEffect(() => {
    const valid = selections.filter((id) =>
      scene.nodes.some((n) => n.id === id),
    );
    if (valid.length !== selections.length) selectMany(valid);
  }, [sceneKey, selection]);
  useEffect(() => {
    if (syncKey === null) return;
    if (runtime.current) stopScenePreview();
    submitPreview.current = null;
    syncingScene.current = true;
    const snapshot = history.scene,
      bytes = { ...assets.current },
      token = ++generation.current;
    const current = () => alive.current && token === generation.current;
    renderQueue.current = renderQueue.current
      .catch(() => {})
      .then(async () => {
        if (!current()) return;
        let grounding = false;
        setBusy(true);
        if (!renderer.current) setSceneLoading(true);
        try {
          if (!renderer.current) {
            const sdk = await loadSDK();
            const next: Renderer = createEditorRenderer(
              await sdk.createRenderer({
                canvas: canvas.current,
                gpuTiming: new URLSearchParams(location.search).get("gpu-profile") === "shadows"
                  ? "shadow-diagnostics" : gpuProfileEnabled,
                shaderDirectory: new URL("sdk/generated/", document.baseURI)
                  .href,
              }),
              recordViewportFrame,
            );
            if (!alive.current) {
              next.dispose();
              return;
            }
            // The editor already schedules frames and advances animation for every instance.
            next.setContinuousRendering(false);
            next.setAntiAliasing({ method: "smaa" });
            if (linkedModelLoading || Object.keys(snapshot.assets).length) {
              // The grid uses deferred rendering where available. Warm only
              // the passes needed for the complete viewport during GLB loading.
              const { deferred } = next.getRasterCapabilities();
              void next.prepareRasterPipelines({
                forward: !deferred,
                deferred,
                transparency: true,
              }).catch(() => {}); // drawFrame retries and reports any required pass.
            }
            if (next.getRasterCapabilities().deferred)
              next.setViewportGrid({
                enabled: true, elevation: -0.012, minorSpacing: 1, majorSpacing: 5,
                lineWidth: 1.3, minorColor: [0.11, 0.12, 0.14, 0.5],
                majorColor: [0.065, 0.075, 0.095, 0.78],
              });
            if (window.matchMedia("(pointer: coarse)").matches)
              next.setRenderScale(Math.min(1, 1.5 / (window.devicePixelRatio || 1)));
            next.setClearColor([0.6, 0.6, 0.6, 1]);
            next.setLighting(lit ? "pbr" : "unlit");
            next.setDirectionalLight(rendererLight(light));
            next.setShadows({
              enabled: light.shadows,
              softness: light.softness,
              samples: 2,
            });
            next.setEnvironment({
              rotation: 0,
              intensity: 1,
              backgroundIntensity: 1,
              showBackground: false,
            });
            next.setCamera(camera);
            renderer.current = next;
          }
          // Acquire the device in parallel with a linked download. Don't let
          // an empty scene's pipeline compilation block the model behind it.
          if (!current() || linkedModelLoading) return;
          const definitions = Object.entries(snapshot.assets).map(([id, a]) => {
            const data = bytes[a.path];
            if (!data) throw Error(`${tr("Missing asset", "缺少资产")} ${a.path}`);
            let cached = assetURLs.current.get(a.path);
            if (cached?.bytes !== data) {
              if (cached) URL.revokeObjectURL(cached.url);
              cached = {
                bytes: data,
                url: URL.createObjectURL(new Blob([
                  data.buffer instanceof ArrayBuffer && data.byteLength === data.buffer.byteLength
                    ? data.buffer : new Uint8Array(data),
                ])),
              };
              assetURLs.current.set(a.path, cached);
              urls.current.push(cached.url);
            }
            return { id, url: cached!.url, sourceSpace: !!a.sourceSpace,
              ...(a.materialVariant === undefined ? {} : { materialVariant: a.materialVariant }) };
          });
          const assetKey = JSON.stringify(definitions);
          setSceneLoading(assetKey !== renderedAssets.current);
          const activePaths = new Set(
            Object.values(snapshot.assets).map((a) => a.path),
          );
          for (const [path, cached] of assetURLs.current)
            if (!activePaths.has(path)) {
              URL.revokeObjectURL(cached.url);
              assetURLs.current.delete(path);
            }
          const worlds = worldMatrices(snapshot),
            instances = snapshot.nodes
              .filter(
                (n) => n.assetId && !inheritedFlag(snapshot, n.id, "hidden"),
              )
              .map((n) => ({
                id: n.id,
                assetId: n.assetId!,
                world: worlds.get(n.id)!,
              }));
          const unusedResources: ((typeof instances)[number] & {
            castShadow?: boolean;
          })[] = [];
          const resourceIds = new Set(instances.map((i) => i.id));
          for (const definition of definitions)
            if (!instances.some((i) => i.assetId === definition.id)) {
              let id = `__nova_resource_${definition.id}`;
              while (
                resourceIds.has(id) ||
                definitions.some((a) => a.id === id)
              )
                id += "_";
              resourceIds.add(id);
              unusedResources.push({
                id,
                assetId: definition.id,
                castShadow: false,
                world: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
              });
            }
          // Helpers only enter the renderer; history/export retain the user document.
          helperData.current ??= fetch(
            new URL("viewport/manifest-web.json", document.baseURI),
          )
            .then((r) => {
              if (!r.ok) throw Error(tr("Missing viewport resources", "缺少视口辅助资源"));
              return r.json();
            })
            .catch((e) => {
              helperData.current = null;
              throw e;
            });
          const helperManifest = await helperData.current;
          if (!current()) return;
          const helperAssets: typeof definitions = [],
            helperInstances: ((typeof instances)[number] & {
              castShadow?: boolean;
            })[] = [];
          const used = new Set([
            ...definitions.map((x) => x.id),
            ...instances.map((x) => x.id),
            ...unusedResources.map((x) => x.id),
          ]);
          let groundId: string | undefined;
          for (const helper of helperManifest) {
            if (helper.name === "grid" && renderer.current.getViewportGrid().enabled) continue;
            let id = `__nova_viewport_${helper.name}`;
            while (used.has(id)) id += "_";
            used.add(id);
            if (helper.name === "ground") groundId = id;
            helperAssets.push({
              id,
              sourceSpace: false,
              url: new URL(`viewport/${helper.name}.glb`, document.baseURI)
                .href,
            });
            helperInstances.push({
              id,
              assetId: id,
              world: helper.world,
              castShadow: false,
            });
          }
          const raw = renderer.current;
          const updateScene = (
            previewWorlds?: Map<string, number[]>,
            hideGround = raw.getRenderMode() === "ray-tracing",
          ) => raw.setScene(
            [...definitions, ...helperAssets.filter((asset) => !hideGround || asset.id !== groundId)],
            [...instances.map(instance => ({
              ...instance,
              world: previewWorlds?.get(instance.id) ?? instance.world,
            })), ...unusedResources, ...helperInstances.filter((instance) => !hideGround || instance.id !== groundId)],
          );
          try {
            await updateScene();
          } catch (error) {
            if (
              !(error instanceof Error) ||
              error.message !== "Animated scenes require Raster mode"
            )
              throw error;
            applyRenderMode(raw, "raster");
            await updateScene();
          }
          if (!current()) return;
          const world = snapshot.world ?? defaultWorld();
          const envBytes = world.environment.map
            ? bytes[world.environment.map]
            : undefined;
          if (world.environment.map && !envBytes) throw Error(tr("Missing environment map", "缺少环境贴图"));
          if (environmentCache.current.bytes !== envBytes) {
            if (envBytes) validateEnvironmentBytes(envBytes);
            const url = envBytes
              ? URL.createObjectURL(new Blob([envBytes.slice().buffer]))
              : undefined;
            try {
              await renderer.current.loadEnvironment(url ?? null);
            } catch (e) {
              if (url) URL.revokeObjectURL(url);
              throw e;
            }
            if (environmentCache.current.url)
              URL.revokeObjectURL(environmentCache.current.url);
            environmentCache.current = { bytes: envBytes, url };
          }
          if (!current()) return;
          renderer.current.setEnvironment(environmentSettings(world));
          renderer.current.setClearColor([
            ...[1, 3, 5].map(
              (k) => parseInt(world.background.color.slice(k, k + 2), 16) / 255,
            ),
            1,
          ]);
          const lamps = sceneLights(snapshot);
          const hasRectangle = lamps.some((lamp) => lamp.enabled && lamp.type === "rectangle");
          if (hasRectangle && renderer.current.getRayTracing().integrator !== "path") {
            renderer.current.setRayTracing({...renderer.current.getRayTracing(), integrator: "path"});
            setIntegrator("path");
          }
          renderer.current.setLights(
            snapshot.nodes.some((n) => n.light)
              ? lamps
              : [
                  {
                    id: "__studio",
                    type: "directional",
                    enabled: true,
                    ...rendererLight(light),
                    position: [0, 0, 0],
                    range: 0,
                    innerConeAngle: 0.35,
                    outerConeAngle: 0.6,
                    castShadow: light.shadows,
                    shadowSoftness: light.softness,
                  },
                ],
          );
          renderer.current.setShadows({
            enabled: true,
            softness: 1,
          });
          if (mainPreview) {
            try {
              const view = sceneCamera(snapshot);
              if (!view) {
                setMainPreview(false);
                renderer.current.setCamera(cameraLatest.current);
              } else renderer.current.setCamera(view);
            } catch (e) {
              setCameraNotice(String(e));
              setMainPreview(false);
              renderer.current.setCamera(cameraLatest.current);
            }
          } else renderer.current.setCamera(cameraLatest.current);
          const bounds: AssetBounds = {};
          for (const id of Object.keys(snapshot.assets)) {
            const b = renderer.current.getSceneAssetBounds(id);
            if (b) bounds[id] = b;
          }
          if (current()) {
            const imported = pendingGround.current;
            pendingGround.current = null;
            if (imported && imported === pendingFocus.current?.root && bounds[imported] &&
                history.finishImportGrounding(imported, bounds[imported].minimum[1], snapshot)) {
              grounding = true; // Keep the loading state until the transform update completes.
              refresh();
              return; // Focus and draw only after the corrected transform is submitted.
            }
            setAssetBounds(bounds);
            if (pendingFocus.current && !mainPreview) {
              const { root, animate } = pendingFocus.current;
              pendingFocus.current = null;
              const r = canvas.current!.getBoundingClientRect();
              const to = frameBounds(cameraLatest.current, sceneBounds(snapshot, bounds, root),
                { width: r.width, height: r.height });
              focusCamera(to, animate);
            }
          }
          if (!current()) return;
          submitPreview.current = updateScene;
          if (instances.length && !mainPreview && raw.getRenderMode() === "raster" &&
              assetKey !== preparedOutlineAssets.current && raw.getRasterCapabilities().deferred) {
            // Compile both outline passes in the first full frame. Use the real
            // selection; an unmatched ID warms the hover mask without marking a mesh.
            let unusedId = "__nova_prepare_outlines";
            while (used.has(unusedId)) unusedId += "_";
            const selected = subtreeIds(snapshot, selections);
            const selectedIds = instances.filter(i => selected.has(i.id)).map(i => i.id);
            try {
              raw.setSceneOutlines({ hoveredId: unusedId, selectedIds: selectedIds.length ? selectedIds : [unusedId] });
              if (await raw.drawFrame() === "rendered")
                preparedOutlineAssets.current = assetKey;
            } catch {
              // A failed optional mask pass must not prevent viewing the asset.
              raw.setSceneOutlines({ hoveredId: "", selectedIds: [] });
              await raw.drawFrame();
            } finally {
              raw.setSceneOutlines({ hoveredId: "", selectedIds });
            }
          } else {
            await raw.drawFrame();
          }
          renderedAssets.current = assetKey;
          if (current()) {
            setPreview(
              instances.length
                ? `${instances.length} ${tr("model instances", "个模型实例")}`
                : snapshot.nodes.some((n) => n.assetId)
                  ? tr("0 visible model instances", "0 个可见模型实例")
                  : tr("Empty scene", "空场景"),
            );
            setStatus((previous) =>
              previous === tr("Ready", "准备就绪") ? tr("Ready", "就绪") : previous,
            );
          }
        } catch (e) {
          if (current()) setStatus(`${tr("Scene rendering failed", "场景渲染失败")}: ${e}`);
        } finally {
          if (current() && !grounding) {
            syncingScene.current = false;
            setBusy(false);
            if (!linkedModelLoading) setSceneLoading(false);
          }
        }
      });
  }, [syncKey, mainPreview, linkedModelLoading]);
  function applyWorld(world: WorldSettings) {
    const valid = validateWorld(world);
    history.commit((s) => {
      s.schemaVersion = Math.max(4, s.schemaVersion) as Scene["schemaVersion"];
      s.world = valid;
    });
    refresh();
    setStatus(tr("Scene environment updated", "场景环境已更新"));
  }
  function importEnvironment(bytes: Uint8Array, name: string) {
    validateEnvironmentBytes(bytes);
    const path = `assets/${crypto.randomUUID()}.nenv`,
      world = structuredClone(history.scene.world ?? defaultWorld());
    world.environment.map = path;
    world.environment.name = name;
    world.background.mode = "environment";
    assets.current[path] = bytes;
    try {
      applyWorld(world);
    } catch (e) {
      delete assets.current[path];
      throw e;
    }
  }
  async function importGLB(file?: File) {
    if (documentIO.current) return;
    if (!file) return;
    try {
      const extension = file.name.toLowerCase().split(".").pop();
      if (
        (!extension || !["glb", "gltf", "obj", "stl", "fbx", "step", "stp"].includes(extension)) ||
        file.size > 128 * 1024 * 1024
      )
        throw Error(tr("Choose a glTF, GLB, OBJ, STL, FBX, or STEP file under 128 MiB", "请选择小于 128 MiB 的 glTF、GLB、OBJ、STL、FBX 或 STEP"));
      let bytes: Uint8Array;
      if (extension === "fbx" || extension === "step" || extension === "stp") {
        documentIO.current = true;
        setProjectBusy(true);
        try {
          if (extension === "fbx") {
            setStatus(tr("Importing FBX…", "正在导入 FBX…"));
            const { convertFBX } = await import("./fbx");
            bytes = await convertFBX(file, "glb");
          } else {
            setStatus(tr("Triangulating STEP…", "正在三角化 STEP…"));
            const { convertSTEP } = await import("./step");
            bytes = await convertSTEP(file);
          }
        } finally {
          documentIO.current = false;
          setProjectBusy(false);
        }
      } else {
        const raw = new Uint8Array(await file.arrayBuffer());
        bytes = extension === "glb" ? raw : extension === "gltf"
          ? packGLTF(raw, (path) => {
              throw Error(tr("Missing", "缺少") + path + tr(". Choose the glTF resource folder in Import.", "，请在「导入」里选择 glTF 文件夹"));
            })
          : extension === "obj"
          ? objToGLB(raw, (path) => {
              throw Error(tr("Missing", "缺少") + path + tr(". Select the OBJ resource folder.", "，请选择 OBJ 资源文件夹"));
            })
          : meshToGLB(raw, extension as "stl");
      }
      if (documentIO.current) return;
      const doc = readGLB(bytes);
      const id = crypto.randomUUID();
      const sceneObjects = prepareGLTFImport(doc, id, () => crypto.randomUUID());
      const animated = !!(doc.json.animations?.length || doc.json.skins?.length);
      const hasMeshes = !!doc.json.meshes?.length;
      let model: ReturnType<typeof decodeModel> | null = null;
      let keptWhole = !!doc.json.meshes?.some((mesh: any) =>
        mesh.primitives.some((primitive: any) => primitive.targets?.length));
      keptWhole ||= !!doc.json.nodes?.some((node: any) => node.extensions?.EXT_mesh_gpu_instancing);
      keptWhole ||= !!doc.json.materials?.some((material: any) => material.extensions?.KHR_materials_volume);
      keptWhole ||= !!doc.json.extensions?.KHR_materials_variants;
      if (!animated && !keptWhole && (hasMeshes || !sceneObjects.nodes.length)) {
        try {
          model = decodeModel(doc);
        } catch (error) {
          if (!(error instanceof ModelExpansionBudgetError)) throw error;
          keptWhole = true;
        }
      }
      if (sceneObjects.changed && hasMeshes && !model) bytes = writeGLB(doc);
      if (animated && renderer.current && renderer.current.getRenderMode() !== "raster")
        changeRenderMode("raster");
      const singleModel = hasMeshes && !sceneObjects.nodes.length &&
        doc.json.scenes?.[doc.json.scene ?? 0]?.nodes?.length === 1;
      const initial = identity();
      if (autoGround && singleModel && model && Math.abs(model.minimumY) > 1e-6)
        initial.position[1] = -model.minimumY;
      const firstModel = hasMeshes && !Object.keys(history.scene.assets).length;
      let files: Record<string, Uint8Array> = {};
      edit((s) => {
        s.nodes.push({
          id,
          parentId: null,
          name: file.name.replace(/\.(glb|gltf|obj|stl|fbx|step|stp)$/i, ""),
          transform: initial,
        });
        if (model) files = expandModel(s, id, model, () => crypto.randomUUID());
        else if (hasMeshes) {
          const path = `assets/${id}.glb`;
          s.assets[id] = { path, sourceSpace: true, name: file.name };
          s.nodes[s.nodes.length - 1].assetId = id;
          files[path] = bytes;
        }
        if (sceneObjects.nodes.length) {
          s.schemaVersion = 7;
          s.nodes.push(...sceneObjects.nodes);
        }
      });
      Object.assign(assets.current, files);
      pendingGround.current = autoGround && singleModel && !model ? id : null;
      if (keptWhole) setStatus(tr("Imported as one asset. Internal nodes and material slots are collapsed.", "模型已整体导入：内部节点和材质槽未展开"));
      // Frame the first model before drawing. Ease into later additions.
      pendingFocus.current = { root: id, animate: !firstModel };
      select(id);
      setSidebarTab("scene");
    } catch (e) {
      setStatus(String(e));
    }
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sender = params.get("shipyard");
    const opener = window.opener;
    if (sender && opener && (sender === "https://eric-schecter.github.io" ||
        /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(sender))) {
      setLinkedModelLoading(false);
      const receive = (event: MessageEvent) => {
        if (event.source !== opener || event.origin !== sender || event.data?.type !== "shipyard-model") return;
        const file = event.data.file;
        if (!(file instanceof File) || !/^ship-\d+\.gltf$/.test(file.name)) return;
        window.removeEventListener("message", receive);
        window.history.replaceState(null, "", window.location.pathname);
        void importGLB(file);
      };
      window.addEventListener("message", receive);
      opener.postMessage({ type: "nova-editor-ready" }, sender);
      return () => window.removeEventListener("message", receive);
    }
    const value = params.get("glb");
    if (!value) return;
    documentIO.current = true;
    setProjectBusy(true);
    void (async () => {
      try {
        const file = await fetchLinkedGLB(value, document.baseURI, setDownloadPercent);
        documentIO.current = false;
        if (alive.current) await importGLB(file);
      } catch (error) {
        if (alive.current)
          setStatus(`${tr("Could not load linked GLB", "无法加载链接中的 GLB")}: ${error}`);
      } finally {
        documentIO.current = false;
        if (alive.current) {
          setProjectBusy(false);
          setLinkedModelLoading(false);
        }
      }
    })();
  }, []);

  async function openProject(file?: File) {
    if (!file || documentIO.current || history.isPreviewing) return;
    documentIO.current = true;
    setProjectBusy(true);
    try {
      const next = unpackProject(new Uint8Array(await file.arrayBuffer()));
      if (
        JSON.stringify(history.scene) !== saved.current &&
        !window.confirm(tr("Discard unsaved changes and open another project?", "当前项目尚未保存。是否放弃修改并打开？"))
      )
        return;
      await removeRecovery(recoveryId.current);
      setMainPreview(false);
      setCameraNotice("");
      history.replace(next.scene);
      setAssetsOpen(Object.keys(next.scene.assets).length > 0);
      assets.current = next.assets;
      saved.current = JSON.stringify(next.scene);
      pendingFocus.current = { root: null, animate: false };
      select(null);
      refresh();
      setSidebarTab("scene");
      setStatus(tr("Project archive opened", "已打开项目归档"));
    } catch (e) {
      setStatus(`${tr("Open failed", "打开失败")}: ${e}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
  }
  const packInput = useRef<HTMLInputElement>(null);
  async function importGLTFFiles(files: File[]) {
    if (documentIO.current || !files.length) return;
    documentIO.current = true;
    setProjectBusy(true);
    let imported: File | undefined;
    try {
      const models = files.filter(file => file.name.toLowerCase().endsWith(".gltf"));
      if (models.length !== 1)
        throw Error(tr("Choose a folder containing exactly one .gltf file", "请选择只含一个 .gltf 的模型文件夹"));
      const model = models[0];
      if (model.size > 128 * 1024 * 1024)
        throw Error(tr("File exceeds 128 MiB", "文件超过 128 MiB"));
      const source = new Uint8Array(await model.arrayBuffer());
      const relative = model.webkitRelativePath;
      const parent = relative.slice(0, relative.lastIndexOf("/") + 1);
      const available = new Map(files.map(file => [file.webkitRelativePath, file]));
      const json = JSON.parse(new TextDecoder().decode(source));
      if (json.asset?.version !== "2.0") throw Error(tr("glTF 2.0 is required", "需要 glTF 2.0"));
      const resources = new Map<string, Uint8Array>();
      let total = 0;
      for (const entry of [...(json.buffers ?? []), ...(json.images ?? [])]) {
        if (typeof entry.uri !== "string" || entry.uri.startsWith("data:")) continue;
        const path = resourcePath(entry.uri);
        if (resources.has(path)) continue;
        const file = available.get(parent + path);
        if (!file) throw Error(tr("Missing resource:", "缺少资源：") + path);
        total += file.size;
        if (total > 128 * 1024 * 1024)
          throw Error(tr("External resources exceed 128 MiB", "外置资源超过 128 MiB"));
        resources.set(path, new Uint8Array(await file.arrayBuffer()));
      }
      const bytes = packGLTF(source, path => {
        const resource = resources.get(path);
        if (!resource) throw Error(tr("Missing resource:", "缺少资源：") + path);
        return resource;
      });
      imported = new File([new Uint8Array(bytes)], model.name.replace(/\.gltf$/i, ".glb"));
    } catch (error) {
      setStatus(`${tr("glTF import failed", "导入 glTF 失败")}: ${error}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
    if (imported) await importGLB(imported);
  }

  const objFolderInput = useRef<HTMLInputElement>(null);
  async function openOBJFolder(files: File[]) {
    if (documentIO.current || !files.length) return;
    documentIO.current = true;
    setProjectBusy(true);
    let model: File | undefined;
    try {
      const matches = files.filter((file) => /\.obj$/i.test(file.name));
      if (matches.length !== 1) throw Error(tr("Choose a folder containing exactly one OBJ file", "请选择只含一个 OBJ 的资源文件夹"));
      const source = matches[0];
      const prefix = source.webkitRelativePath.slice(
        0,
        source.webkitRelativePath.lastIndexOf("/") + 1,
      );
      const resources = new Map<string, Uint8Array>();
      let total = 0;
      for (const file of files) {
        if (
          !file.webkitRelativePath.startsWith(prefix) ||
          !/\.(obj|mtl|png|jpe?g)$/i.test(file.name)
        )
          continue;
        total += file.size;
        if (total > 128 * 1024 * 1024) throw Error(tr("OBJ resources exceed 128 MiB", "OBJ 资源超过 128 MiB"));
        resources.set(
          file.webkitRelativePath.slice(prefix.length),
          new Uint8Array(await file.arrayBuffer()),
        );
      }
      const load = (path: string) => {
        const bytes = resources.get(path);
        if (!bytes) throw Error(tr("Missing resource:", "缺少资源：") + path);
        return bytes;
      };
      const bytes = objToGLB(load(source.name), load);
      const name = source.name.replace(/\.obj$/i, ".glb");
      model = new File([new Uint8Array(bytes)], name);
    } catch (error) {
      setStatus(`${tr("OBJ processing failed", "OBJ 处理失败")}: ${error}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
    if (model) await importGLB(model);
  }

  const modelImportDialog = useRef<HTMLDialogElement>(null);
  const modelExportDialog = useRef<HTMLDialogElement>(null);
  type ExportFormat = "glb" | "gltf" | "fbx" | MeshFormat;
  const [exportFormat, setExportFormat] = useState<ExportFormat>("glb");
  const [exportSelected, setExportSelected] = useState(false);

  function downloadModel(bytes: Uint8Array, name: string) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function downloadGLB(
    selectedOnly: boolean,
    format: ExportFormat = "glb",
  ) {
    if (history.isPreviewing || documentIO.current) {
      setStatus(tr("Finish the current operation before exporting", "请先结束当前操作再导出"));
      return;
    }
    const snapshot = history.scene;
    const snapshotAssets = { ...assets.current };
    const selection = selectedOnly ? [...selections] : undefined;
    documentIO.current = true;
    setProjectBusy(true);
    try {
      const archive = format === "obj" || format === "gltf";
      const extension = archive ? ".zip" : "." + format;
      const filename = (selectedOnly ? "selection" : "scene") +
        (archive ? "-" + format + extension : extension);
      const mime = format === "glb" ? "model/gltf-binary" : archive
        ? "application/zip" : format === "fbx" ? "application/octet-stream" : "model/stl";
      const picker = (window as SaveWindow).showSaveFilePicker;
      let handle;
      try {
        handle = await picker?.call(window, {
          suggestedName: filename,
          types: [{ description: format.toUpperCase(), accept: { [mime]: [extension] } }],
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!(error instanceof DOMException && ["SecurityError", "NotAllowedError"].includes(error.name)))
          throw error;
      }
      const bytes = exportGLB(
        snapshot,
        (path) => {
          const data = snapshotAssets[path];
          if (!data) throw Error(tr("Missing resource:", "缺少资源：") + path);
          return data;
        },
        selection,
      );
      let data = bytes;
      if (format === "fbx") {
        const { convertFBX } = await import("./fbx");
        data = await convertFBX(new File([new Uint8Array(bytes)], "scene.glb"), "fbx");
      } else if (format === "gltf") data = zipSync(splitGLB(bytes), { level: 0 });
      else if (format === "obj") data = zipSync(glbToOBJ(bytes), { level: 0 });
      else if (format === "stl") data = glbToMesh(bytes, format);
      if (handle) {
        const writer = await handle.createWritable();
        try {
          await writer.write(new Blob([new Uint8Array(data)], { type: mime }));
          await writer.close();
        } catch (error) {
          await writer.abort().catch(() => {});
          throw error;
        }
        setStatus(tr("Model exported", "模型已导出"));
        return;
      }
      downloadModel(data, filename);
      setStatus(tr("Model download started", "已发起模型下载"));
    } catch (e) {
      setStatus(`${tr("Model export failed", "模型导出失败")}: ${e}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
  }
  async function exportProject(downloadOnly = false) {
    if (documentIO.current) return;
    if (history.isPreviewing) {
      setStatus(tr("Finish dragging before saving", "请先结束当前拖动再保存"));
      return;
    }
    const snapshot = history.scene;
    documentIO.current = true;
    setProjectBusy(true);
    try {
      const data = packProject({ scene: snapshot, assets: assets.current });
      const picker = downloadOnly
        ? undefined
        : (window as SaveWindow).showSaveFilePicker;
      let handle:
        | Awaited<ReturnType<NonNullable<SaveWindow["showSaveFilePicker"]>>>
        | undefined;
      if (picker)
        try {
          handle = await picker.call(window, {
            suggestedName: "nova-project.zip",
            types: [
              {
                description: tr("Nova project", "Nova 项目"),
                accept: { "application/zip": [".zip"] },
              },
            ],
          });
        } catch (e) {
          if (
            !(
              e instanceof DOMException &&
              ["SecurityError", "NotAllowedError"].includes(e.name)
            )
          )
            throw e;
        }
      if (handle) {
        const writer = await handle.createWritable();
        try {
          await writer.write(new Blob([new Uint8Array(data)]));
          await writer.close();
        } catch (e) {
          await writer.abort().catch(() => {});
          throw e;
        }
        saved.current = JSON.stringify(snapshot);
        refresh();
        if (JSON.stringify(history.scene) === saved.current)
          await removeRecovery(recoveryId.current);
        setStatus(tr("Project saved. Extract the archive to open project.json in the desktop app.", "项目已保存，可解压后用桌面端打开 project.json"));
      } else {
        const url = URL.createObjectURL(new Blob([new Uint8Array(data)])),
          a = document.createElement("a");
        a.href = url;
        a.download = "nova-project.zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(tr("Download started. Recovery copy retained until save is confirmed.", "已发起下载，落盘未确认；恢复副本已保留"));
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setStatus(`${tr("Save failed", "保存失败")}: ${e}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
  }
  function treeCommand(command: TreeCommand, ids = selections) {
    if (documentIO.current) return;
    try {
      let nextSelection = ids;
      history.commit((s) => {
        if (command === "group")
          nextSelection = [groupNodes(s, ids, crypto.randomUUID())];
        else if (command === "ungroup") nextSelection = ungroupNodes(s, ids);
        else if (command === "duplicate")
          nextSelection = duplicateNodes(s, ids, () => crypto.randomUUID());
        else if (command === "delete") {
          deleteNodes(s, ids);
          nextSelection = [];
        } else if (command === "up" || command === "down") {
          if (ids.length !== 1)
            throw Error(tr("Select one node for the reorder buttons. Drag to reorder multiple nodes.", "排序按钮请单选节点，批量排序可拖动"));
          const n = s.nodes.find((n) => n.id === ids[0])!,
            siblings = s.nodes.filter((c) => c.parentId === n.parentId),
            i = siblings.findIndex((c) => c.id === n.id);
          if (command === "up" && i > 0)
            reparentNodes(s, ids, n.parentId, siblings[i - 1].id);
          if (command === "down" && i < siblings.length - 1)
            reparentNodes(s, ids, n.parentId, siblings[i + 2]?.id ?? null);
        } else
          setNodeFlag(
            s,
            ids,
            command === "hide" || command === "show" ? "hidden" : "locked",
            command === "hide" || command === "lock",
          );
      });
      selectMany(nextSelection);
      refresh();
      setStatus(tr("Scene tree updated", "场景树已更新"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  async function restoreRecovery(value: Recovery) {
    if (documentIO.current || history.isPreviewing) return;
    if (dirty && !window.confirm(tr("Replace current changes with the recovery copy?", "恢复将替换当前修改，是否继续？"))) return;
    documentIO.current = true;
    setProjectBusy(true);
    try {
      await writeRecovery({
        ...value,
        id: recoveryId.current,
        updated: Date.now(),
      });
      await removeRecovery(value.id);
      // Commit the recovered scene and banner removal together so its first
      // frame uses the final viewport size.
      setRecoveries((v) => v.filter((r) => r.id !== value.id));
      setMainPreview(false);
      setCameraNotice("");
      history.replace(value.scene);
      assets.current = value.assets;
      saved.current = value.savedSnapshot;
      select(null);
      pendingFocus.current = { root: null, animate: false };
      refresh();
      setStatus(tr("Recovered. Save the project to keep the changes.", "已恢复；请保存项目以完成落盘"));
    } catch (e) {
      setStatus(`${tr("Recovery failed", "恢复失败")}: ${e}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement)?.closest(
          "input,textarea,select,[contenteditable=true]",
        )
      )
        return;
      if (busy || history.isPreviewing || resourceDrag || runtime.current) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        treeCommand("duplicate");
      }
      if (e.key === "End" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
          !e.altKey && selections.length === 1 && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        landSelection();
      }
      if (e.key === "Delete" && selections.length) {
        e.preventDefault();
        treeCommand("delete");
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  function placeResource(assetId: string, transform: Transform, name: string) {
    if (!history.scene.assets[assetId]) return;
    const id = crypto.randomUUID();
    edit((s) => {
      s.assets[assetId].name ??= name;
      const base = s.assets[assetId].name!;
      let label = base,
        index = 2;
      while (s.nodes.some((n) => n.name === label))
        label = `${base} ${index++}`;
      s.nodes.push({ id, parentId: null, name: label, assetId, transform });
    });
    select(id);
    setStatus(tr("Model instance created", "已创建模型实例"));
  }
  function landSelection() {
    if (!selection || inheritedFlag(scene, selection, "locked")) return;
    const t = groundedTransform(
      history.scene,
      selection,
      assetBounds,
      surfaceQuery(
        history.scene,
        (ray) => renderer.current?.pickScene(ray) ?? null,
      ),
    );
    if (!t) {
      setStatus(tr("Could not drop: missing model bounds or singular parent scale.", "无法落地：没有模型边界，或父节点缩放不可逆"));
      return;
    }
    edit((s) => {
      s.nodes.find((n) => n.id === selection)!.transform = t;
    });
    setStatus(tr("Dropped to surface", "已落到下方模型或地面"));
  }
  function resourceName(id: string) {
    const a = scene.assets[id];
    return (
      a.name ??
      scene.nodes.find((n) => n.assetId === id)?.name ??
      a.path
        .split("/")
        .pop()!
        .replace(/\.glb$/i, "")
    );
  }
  function frameSelection(all = false) {
    const r = canvas.current!.getBoundingClientRect();
    let selectedBounds = sceneBounds(
      history.scene,
      assetBounds,
      all ? null : selection,
    );
    if (!all && selections.length === 1 && (node?.camera || node?.light)) {
      const p = worldMatrices(history.scene).get(node.id)!.slice(12, 15);
      selectedBounds = {
        minimum: p.map((v) => v - 1),
        maximum: p.map((v) => v + 1),
      };
    }
    if (!all && selections.length > 1) {
      const boxes = selectionRoots(history.scene, selections)
        .map((id) => sceneBounds(history.scene, assetBounds, id))
        .filter((b): b is NonNullable<typeof b> => !!b);
      if (boxes.length)
        selectedBounds = {
          minimum: [0, 1, 2].map((k) =>
            Math.min(...boxes.map((b) => b.minimum[k])),
          ),
          maximum: [0, 1, 2].map((k) =>
            Math.max(...boxes.map((b) => b.maximum[k])),
          ),
        };
    }
    focusCamera(
      frameBounds(cameraLatest.current, selectedBounds, {
        width: r.width,
        height: r.height,
      }),
    );
  }
  useEffect(() => {
    if (!node && (inspectorTab === "geometry" || inspectorTab === "material"))
      setInspectorTab("object");
  }, [node?.id, inspectorTab]);
  function addShowcaseLights() {
    const box = sceneBounds(history.scene, assetBounds, null);
    const target = box
      ? box.minimum.map((value, axis) => (value + box.maximum[axis]) / 2)
      : [0, 0, 0];
    const scale = box ? Math.max(.1, ...box.maximum.map((value, axis) =>
      (value - box.minimum[axis]) / 16)) : 1;
    edit((s) => {
      s.schemaVersion = Math.max(7, s.schemaVersion) as Scene["schemaVersion"];
      const lamps = [
        {name: tr("Warm key", "暖色主光"), offset: [-3, 8, 5], size: 6, color: [1, .83, .65], power: 1350},
        {name: tr("Cool fill", "冷色补光"), offset: [4, 6, -4], size: 5, color: [.72, .83, 1], power: 720},
      ];
      for (const {name, offset: [x,y,z], size, color, power} of lamps) {
        const lamp = createLight(crypto.randomUUID(), "rectangle");
        lamp.name = name;
        lamp.transform.position = [target[0]+x*scale, target[1]+y*scale, target[2]+z*scale];
        Object.assign(lamp.light!, {width:size*scale,height:size*scale,color,active:true,
          intensity:power/(Math.PI*size*size)});
        s.nodes.push(lamp);
        aimObject(s, lamp.id, Math.atan2(x,z)*180/Math.PI, Math.atan2(y,Math.hypot(x,z))*180/Math.PI);
      }
    });
  }
  function addSceneObject(
    kind: "camera" | "light",
    lightType: NonNullable<SceneNode["light"]>["type"] = "directional",
  ) {
    if (busy) return;
    const id = crypto.randomUUID(),
      n =
        kind === "camera"
          ? createCamera(id, viewCamera)
          : createLight(id, lightType);
    edit((s) => {
      s.schemaVersion = Math.max(
        s.schemaVersion,
        kind === "light" ? 7 : 5,
      ) as Scene["schemaVersion"];
      s.nodes.push(n);
      if (kind === "light" || !s.nodes.some((x) => x.camera?.primary))
        setPrimary(s, id, kind);
    });
    select(id);
    setInspectorTab("object");
    setSidebarTab("scene");
  }
  function toggleMainPreview() {
    cameraFocus.current = null;
    if (mainPreview) {
      setMainPreview(false);
      return;
    }
    try {
      if (!sceneCamera(history.scene)) throw Error(tr("Set a main camera first", "请先设置主相机"));
      history.cancelPreview();
      setCameraNotice("");
      setMainPreview(true);
      refresh();
    } catch (e) {
      setCameraNotice(String(e));
      setStatus(String(e));
    }
  }
  function addPrimitive(type: PrimitiveType) {
    if (busy) return;
    try {
      const geometry = defaultGeometry(type),
        bytes = makePrimitive(geometry),
        id = crypto.randomUUID(),
        path = `assets/${crypto.randomUUID()}.glb`,
        name = primitives[type].name;
      assets.current[path] = bytes;
      history.commit((s) => {
        s.schemaVersion = s.schemaVersion < 2 ? 2 : s.schemaVersion;
        s.assets[id] = { path, sourceSpace: true, name };
        const transform = identity();
        transform.position[1] = groundOffset(geometry);
        s.nodes.push({ id, parentId: null, name, assetId: id, transform });
      });
      pendingFocus.current = { root: id, animate: true };
      select(id);
      setSidebarTab("scene");
      setInspectorTab("geometry");
      refresh();
      setStatus(tr("Primitive created", "已创建几何体"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  function expandSelectedModel() {
    if (!node?.assetId || busy) return;
    try {
      const model = decodeModel(
        assets.current[scene.assets[node.assetId].path],
      );
      let files: Record<string, Uint8Array> = {};
      history.commit((s) => {
        files = expandModel(s, node.id, model, () => crypto.randomUUID());
      });
      Object.assign(assets.current, files);
      refresh();
      setStatus(tr("Model hierarchy and material slots expanded", "已展开模型层级与独立材质槽，可撤销"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  function applyAsset(bytes: Uint8Array) {
    if (!node?.assetId || busy) return;
    try {
      assertEditable(history.scene, [node.id]);
      const assetId = node.assetId,
        path = `assets/${crypto.randomUUID()}.glb`;
      assets.current[path] = bytes;
      history.commit((s) => {
        s.assets[assetId].path = path;
      });
      refresh();
      setStatus(tr("Asset updated", "资源已更新，支持撤销"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  function uniqueAsset() {
    if (!node?.assetId || busy) return;
    try {
      assertEditable(history.scene, [node.id]);
      history.commit((s) => {
        const n = s.nodes.find((n) => n.id === node.id)!,
          id = crypto.randomUUID();
        s.assets[id] = {
          ...s.assets[n.assetId!],
          name: resourceName(n.assetId!) + tr("Unique", "独立"),
        };
        n.assetId = id;
      });
      refresh();
      setStatus(tr("Unique asset created", "已创建独立资源副本"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  function addEmpty() {
    if (busy) return;
    const id = crypto.randomUUID();
    edit((s) =>
      s.nodes.push({
        id,
        parentId: node && !inheritedFlag(s, node.id, "locked") ? node.id : null,
        name: "Empty",
        transform: identity(),
      }),
    );
    select(id);
    setSidebarTab("scene");
  }
  function openLightSettings() {
    setSidebarTab("scene");
    setInspectorTab("lighting");
  }
  async function openExample(units = false) {
    try {
      const r = await fetch(
        new URL(
          units ? "demo/units-project.zip" : "demo/project.zip",
          document.baseURI,
        ),
      );
      if (!r.ok) throw Error(tr("Missing example resource", "示例资源缺失"));
      await openProject(new File([await r.blob()], "example.zip"));
      setSidebarTab("scene");
    } catch (e) {
      setStatus(String(e));
    }
  }
  async function importModelExample() {
    try {
      const r = await fetch(new URL("examples/model.glb", document.baseURI));
      if (!r.ok) throw Error(tr("Run fixtures:model to generate the example", "请运行 fixtures:model 生成示例"));
      await importGLB(new File([await r.blob()], "Assembly.glb"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  async function openSceneObjectsExample() {
    try {
      const r = await fetch(
        new URL("examples/scene-objects.zip", document.baseURI),
      );
      if (!r.ok) throw Error(tr("Run fixtures:scene-objects", "请运行 fixtures:scene-objects"));
      await openProject(new File([await r.blob()], "scene-objects.zip"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  async function openGeometryExample() {
    try {
      const r = await fetch(
        new URL("examples/primitives.zip", document.baseURI),
      );
      if (!r.ok) throw Error(tr("Run fixtures:primitives to generate the example", "请运行 fixtures:primitives 生成示例"));
      await openProject(new File([await r.blob()], "primitives.zip"));
    } catch (e) {
      setStatus(String(e));
    }
  }
  async function newProject() {
    if (documentIO.current || history.isPreviewing) return;
    if (dirty && !window.confirm(tr("Discard unsaved changes and create a project?", "放弃未保存修改并新建项目？"))) return;
    documentIO.current = true;
    setProjectBusy(true);
    try {
      await removeRecovery(recoveryId.current);
      setMainPreview(false);
      setCameraNotice("");
      history.replace(emptyScene());
      assets.current = {};
      saved.current = JSON.stringify(history.scene);
      select(null);
      refresh();
      setSidebarTab("scene");
      setStatus(tr("Project created", "已新建项目"));
    } catch (e) {
      setStatus(`${tr("Could not create project", "新建失败")}: ${e}`);
    } finally {
      documentIO.current = false;
      setProjectBusy(false);
    }
  }
  function changeTransformSpace(space: TransformSpace) {
    history.cancelPreview();
    setTransformSpace(space);
    refresh();
  }
  useEffect(() => { setLightAimId(null); }, [selection, selections.length, mainPreview]);
  function transformSpaceControl() {
    return (
      <label className="asset-property-field">{tr("Coordinates", "坐标系")}<select
          aria-label={tr("Transform space", "变换坐标系")}
          value={transformSpace}
          onChange={(e) =>
            changeTransformSpace(e.target.value as TransformSpace)
          }
        >
          <option value="local">{tr("Local", "局部")}</option>
          <option value="world">{tr("World", "世界")}</option>
        </select>
      </label>
    );
  }
  let displayedTransform: Transform | null = null,
    transformError = "";
  if (node)
    try {
      displayedTransform = readNodeTransform(scene, node.id, transformSpace);
    } catch {
      transformError = tr("The world transform contains shear. Use local space to edit values.", "当前世界变换包含剪切，请切到局部坐标编辑数值。");
    }
  let groupError = "";
  if (node && selections.length > 1)
    try {
      selectionFrame(scene, selections, node.id, transformSpace, assetBounds);
    } catch (e) {
      groupError = String(e);
    }
  function vector(n: SceneNode, key: "position" | "scale") {
    const label = key === "position" ? tr("Position", "位置") : tr("Scale", "缩放");
    return (
      <div className="transform-row" role="group" aria-label={label}>
        <span>{label}</span>
        <div className="vector">
          {displayedTransform![key].map((v, i) => (
            <label key={i}>
              {"XYZ"[i]}
              <NumberField
                label={`${key}-${i}`}
                value={v}
                onValue={(value) => {
                  edit((s) => {
                    const t = readNodeTransform(s, n.id, transformSpace);
                    t[key][i] = value;
                    writeNodeTransform(s, n.id, transformSpace, t);
                  });
                }}
              />
            </label>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="editor">
      <header className="menubar">
        <strong className="menu-brand">NOVA</strong>
        <nav aria-label={tr("Main menu", "主菜单")} inert={scenePlaying}>
          <Menu
            label={tr("File", "文件")}
            items={[
              {
                label: tr("New project", "新建项目"),
                action: () => void newProject(),
                disabled: busy,
              },
              {
                label: tr("Open project", "打开项目"),
                action: () => projectInput.current?.click(),
                disabled: busy,
              },
              {
                label: tr("Save project", "保存项目"),
                action: () => void exportProject(),
                disabled: busy,
                shortcut: "⌘ / Ctrl S",
              },
              {
                label: tr("Import…", "导入…"),
                action: () => modelImportDialog.current?.showModal(),
                disabled: busy,
              },
              {
                label: tr("Export…", "导出…"),
                action: () => {
                  setExportSelected(selections.length > 0);
                  modelExportDialog.current?.showModal();
                },
                disabled: busy,
              },
              {
                label: tr("Examples", "示例"),
                disabled: busy,
                children: [
                  {
                    label: tr("Sample project", "示例项目"),
                    action: () => void openExample(),
                    disabled: busy,
                  },
                  {
                    label: tr("Dimensions example", "尺寸示例"),
                    action: () => void openExample(true),
                    disabled: busy,
                  },
                  {
                    label: tr("Geometry example", "几何体示例"),
                    action: () => void openGeometryExample(),
                    disabled: busy,
                  },
                  {
                    label: tr("Model hierarchy example", "模型结构示例"),
                    action: () => void importModelExample(),
                    disabled: busy,
                  },
                  {
                    label: tr("Lights and cameras example", "灯光与相机示例"),
                    action: () => void openSceneObjectsExample(),
                    disabled: busy,
                  },
                ],
              },
            ]}
          />
          <Menu
            label={tr("Edit", "编辑")}
            items={[
              {
                label: tr("Undo", "撤销"),
                action: () => {
                  history.undo();
                  refresh();
                },
                disabled: busy || !history.canUndo,
                shortcut: "⌘ / Ctrl Z",
              },
              {
                label: tr("Redo", "重做"),
                action: () => {
                  history.redo();
                  refresh();
                },
                disabled: busy || !history.canRedo,
                shortcut: "⇧ ⌘ / Ctrl Z",
              },
              {
                label: tr("Duplicate", "复制"),
                action: () => treeCommand("duplicate"),
                disabled: busy || !selections.length,
                shortcut: "⌘ / Ctrl D",
              },
              {
                label: tr("Delete", "删除"),
                action: () => treeCommand("delete"),
                disabled: busy || !selections.length,
                shortcut: "Delete",
              },
              {
                label: tr("Group", "分组"),
                action: () => treeCommand("group"),
                disabled: busy || !selections.length,
              },
              {
                label: tr("Ungroup", "解组"),
                action: () => treeCommand("ungroup"),
                disabled: busy || !selections.length,
              },
            ]}
          />
          <Menu
            label={tr("Add", "添加")}
            items={[
              { label: tr("Empty node", "空节点"), action: addEmpty, disabled: busy },
              ...Object.entries(primitives).map(([type, p]) => ({
                label: p.name,
                action: () => addPrimitive(type as PrimitiveType),
                disabled: busy,
              })),
              {
                label: tr("Lights", "灯光"),
                disabled: busy,
                children: [
                  {
                    label: tr("Directional light", "方向光"),
                    action: () => addSceneObject("light"),
                    disabled: busy,
                  },
                  {
                    label: tr("Point light", "点光"),
                    action: () => addSceneObject("light", "point"),
                    disabled: busy,
                  },
                  {
                    label: tr("Spotlight", "聚光"),
                    action: () => addSceneObject("light", "spot"),
                    disabled: busy,
                  },
                  {
                    label: tr("Showcase lighting", "展示灯光"),
                    action: addShowcaseLights,
                    disabled: busy,
                  },
                  {
                    label: tr("Rectangle light", "矩形面光"),
                    action: () => addSceneObject("light", "rectangle"),
                    disabled: busy,
                  },
                ],
              },
              {
                label: tr("Camera", "相机"),
                action: () => addSceneObject("camera"),
                disabled: busy,
              },
              {
                label: tr("Model…", "模型…"),
                action: () => modelInput.current?.click(),
                disabled: busy,
              },
            ]}
          />
          <Menu
            label={tr("View", "视图")}
            items={[
              {
                label: tr("Render mode", "渲染模式"),
                disabled: busy || history.isPreviewing,
                children: ([
                  ["raster", tr("Raster", "光栅")],
                  ["hybrid", "Hybrid"],
                  ["ray-tracing", tr("Ray tracing", "光追")],
                ] as const).map(([mode, label]) => ({
                  label,
                  action: () => changeRenderMode(mode),
                  disabled: mode === renderMode,
                })),
              },
              {
                label:
                  transformSpace === "local" ? tr("Switch to world space", "切换世界坐标") : tr("Switch to local space", "切换局部坐标"),
                shortcut: "X",
                action: () =>
                  changeTransformSpace(
                    transformSpace === "local" ? "world" : "local",
                  ),
              },
              {
                label: mainPreview ? tr("Return to editor view", "返回编辑视角") : tr("Preview main camera", "预览主相机"),
                action: toggleMainPreview,
                disabled: !primaryCamera(scene),
              },
              {
                label: tr("Frame selection", "聚焦选中"),
                action: () => frameSelection(),
                disabled: busy,
                shortcut: "F",
              },
              {
                label: tr("Frame all", "显示全景"),
                action: () => frameSelection(true),
                disabled: busy,
                shortcut: "Shift F",
              },
              {
                label: camera.orthographic ? tr("Switch to perspective", "切换透视") : tr("Switch to orthographic", "切换正交"),
                action: () =>
                  changeCamera({
                    ...camera,
                    orthographic: !camera.orthographic,
                  }),
                disabled: history.isPreviewing,
                shortcut: "P",
              },
              {
                label: assetsOpen ? tr("Collapse library", "收起资源库") : tr("Expand library", "展开资源库"),
                action: () => setAssetsOpen((v) => !v),
              },
              { label: tr("Settings", "设置"), action: () => {
                setSidebarTab("settings");
                setMobileDrawer("scene");
              } },
              { label: tr("Lighting settings", "光照设置"), action: openLightSettings },
              {
                label: tr("Reset view", "恢复默认视角"),
                action: () =>
                  changeCamera({
                    ...camera,
                    yaw: 25,
                    pitch: 20,
                    distance: 8,
                    target: [0, 0, 0],
                    orthographic: false,
                  }),
                disabled: history.isPreviewing,
              },
            ]}
          />
        </nav>
        <button type="button" aria-pressed={scenePlaying} disabled={!scenePlaying && (busy || !hasBehavior || renderMode !== "raster")} onClick={toggleScenePreview}>
          {scenePlaying ? tr("Stop scene preview", "停止场景预览") : tr("Play scene", "播放场景")}
        </button>
        <span className="document-name">
          {scene.name}
          {dirty ? " *" : ""}
        </span>
        <span className="menu-save-status" title={recoveryStatus}>
          {dirty ? tr("Unsaved", "未保存") : tr("Saved", "已保存")}
        </span>
      </header>
      {recoveries.length > 0 && !recoveryDismissed && (
        <section className="recovery-banner recovery-heading" aria-label={tr("Unsaved projects", "未保存的项目")}>
          <strong role="status">
            {tr(`${recoveries.length} recoverable ${recoveries.length === 1 ? "project" : "projects"}`, `有 ${recoveries.length} 条可恢复记录`)}
          </strong>
          <div className="recovery-notice-actions">
            <button type="button" className="recovery-restore" onClick={() => {
              setSidebarTab("project");
              setMobileDrawer("scene");
              setRecoveryDismissed(true);
            }}>{tr("View", "查看")}</button>
            <button type="button" className="recovery-later" onClick={() => setRecoveryDismissed(true)}>{tr("Later", "稍后")}</button>
          </div>
        </section>
      )}
      <div className="workspace" data-drawer={mobileDrawer ?? undefined}>
        <main
          className="viewport"
          inert={scenePlaying || profileRunning}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) void importGLB(e.dataTransfer.files[0]);
          }}
        >
          <div className="viewport-bar">
            <div className="viewport-tools" role="toolbar" aria-label={tr("Viewport tools", "视口工具")}>
              {([
                ["select", "pointer", tr("Select", "选择")],
                ["translate", "translate", tr("Move (W)", "移动 (W)")],
                ["rotate", "rotate", tr("Rotate (E)", "旋转 (E)")],
                ["scale", "scale", tr("Scale (R)", "缩放 (R)")],
              ] as const).map(([tool, icon, label]) => (
                <button key={tool} type="button" title={label} aria-label={label}
                  aria-pressed={viewportTool === tool}
                  disabled={busy || mainPreview || history.isPreviewing}
                  onClick={() => setViewportTool(tool)}>
                  <Icon name={icon} />
                </button>
              ))}
              <button className="tool-space" title={tr("Toggle transform space (X)", "切换坐标空间 (X)")}
                disabled={mainPreview || history.isPreviewing}
                onClick={() => changeTransformSpace(transformSpace === "local" ? "world" : "local")}>
                {transformSpace === "local" ? tr("Local", "局部") : tr("World", "世界")}
              </button>
              {selections.length === 1 && node?.light && node.light.type !== "point" && (
                <button aria-pressed={lightAimId === node.id}
                  disabled={busy || history.isPreviewing || mainPreview || inheritedFlag(scene, node.id, "locked")}
                  title={tr("Click a model or the ground to aim the light. Esc cancels.", "点击模型或地面设置光源目标，Esc 取消")}
                  onClick={() => setLightAimId(lightAimId === node.id ? null : node.id)}>{tr("Aim light", "瞄准灯光")}</button>
              )}
              <button title={tr("Viewport settings", "视口设置")} aria-label={tr("Viewport settings", "视口设置")}
                aria-controls="viewport-settings" aria-expanded={viewportSettings}
                onClick={() => setViewportSettings((shown) => !shown)}>
                <Icon name="settings" />
              </button>
            </div>
            <div className="viewport-actions" id="viewport-settings" hidden={!viewportSettings}
              onKeyDown={(event) => { if (event.key === "Escape") setViewportSettings(false); }}>
              <select
                className="projection-switch"
                aria-label={tr("Render mode", "渲染模式")}
                value={renderMode}
                disabled={busy || history.isPreviewing}
                onChange={(e) =>
                  changeRenderMode(e.target.value as RenderMode)
                }
              >
                <option value="raster">{tr("Raster", "光栅")}</option>
                <option value="ray-tracing">{tr("Ray tracing", "光追")}</option>
                <option value="hybrid">Hybrid</option>
              </select>
              {renderMode === "raster" && (
                <select
                  className="projection-switch"
                  aria-label={tr("Raster quality", "光栅画质")}
                  title={tr("Editing adjusts resolution when frame rates drop during navigation or dragging. Presentation keeps full resolution.", "编辑时遇到掉帧会临时降低视口分辨率，展示时保持原始分辨率。")}
                  value={rasterQuality}
                  disabled={busy || history.isPreviewing}
                  onChange={(e) => {
                    rasterMotion.finish();
                    setRasterQuality(e.target.value as RasterQuality);
                  }}
                >
                  <option value="editing">{tr("Editing · Adaptive", "编辑 · 自适应")}</option>
                  <option value="presentation">{tr("Presentation · Full resolution", "展示 · 原始分辨率")}</option>
                </select>
              )}
              {renderMode === "ray-tracing" && (
                <select
                  className="projection-switch"
                  aria-label={tr("Ray tracing integrator", "光追积分器")}
                  value={integrator}
                  disabled={busy || history.isPreviewing}
                  onChange={(e) => changeIntegrator(e.target.value)}
                >
                  <option value="path">PT</option>
                  <option value="bidirectional">BDPT</option>
                  <option value="photon-mapping">Photon mapping</option>
                </select>
              )}
              <button
                className="projection-switch"
                aria-label={tr("Lighting settings", "光照设置")}
                onClick={openLightSettings}
              >{tr("Lighting settings", "光照设置")}</button>
              <button
                className="projection-switch"
                aria-label={activeSceneLight ? tr("Scene lighting", "场景光照") : tr("Studio lighting", "默认光照")}
                aria-pressed={renderMode === "ray-tracing" || lit}
                disabled={busy || renderMode === "ray-tracing"}
                title={tr("Toggle studio lighting to inspect material colors.", "默认摄影棚光照；关闭可查看材质原色")}
                onClick={() => {
                  try {
                    renderer.current?.setLighting(lit ? "unlit" : "pbr");
                    setLit(!lit);
                    requestViewportFrame();
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
              >
                {renderMode === "ray-tracing"
                  ? tr("Ray-traced lighting", "光追光照")
                  : lit
                    ? activeSceneLight
                      ? tr("Scene lighting on", "场景光照 · 开")
                      : tr("Studio lighting on", "默认光照 · 开")
                    : tr("Unlit", "材质原色")}
              </button>
              <button
                className="projection-switch"
                disabled={history.isPreviewing}
                title={tr("Toggle perspective / orthographic (P)", "切换透视 / 正交 (P)")}
                aria-label={mainPreview ? tr("Return to editor view", "返回编辑视角") : tr("Toggle projection", "切换投影模式")}
                aria-pressed={!!camera.orthographic}
                onClick={() =>
                  mainPreview
                    ? setMainPreview(false)
                    : changeCamera({
                        ...camera,
                        orthographic: !camera.orthographic,
                      })
                }
              >
                {mainPreview ? tr("Main camera", "主相机") : camera.orthographic ? tr("Orthographic", "正交") : tr("Perspective", "透视")}{" "}{tr("· Live ⇄", "· 实时 ⇄")}</button>
              <label><input type="checkbox" checked={moveSnap}
                onChange={(e) => setMoveSnap(e.target.checked)} />{tr("Move snap (Shift toggles)", "移动吸附（Shift 临时切换）")}</label>
              <div className="viewport-snap">
                <label><input type="checkbox" checked={autoGround}
                  onChange={(e) => setAutoGround(e.target.checked)} />
                  {tr("Auto Ground", "自动落地")}</label>
              </div>
              <div className="viewport-snap">
                <label>
                  <input
                    type="checkbox"
                    checked={gridSnap}
                    onChange={(e) => setGridSnap(e.target.checked)}
                  />{tr("Grid snap", "网格吸附")}</label>
                <select
                  aria-label={tr("Placement grid step", "摆放网格步长")}
                  value={gridStep}
                  onChange={(e) => setGridStep(Number(e.target.value))}
                >
                  {gridSteps.map((step) => (
                    <option key={step} value={step}>
                      {step} m
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <canvas ref={canvas} />
          <Viewport
            resourceDrag={resourceDrag}
            snap={gridSnap}
            moveSnap={moveSnap}
            aimLight={!!lightAimId && selections.length === 1 && lightAimId === node?.id}
            onAimLight={(target) => {
              if (target && lightAimId) edit((draft) => aimLightAt(draft, lightAimId, target));
              setLightAimId(null);
            }}
            step={gridStep}
            onResourceEnd={(consumed) => {
              consumeAssetClick.current = consumed;
              setResourceDrag(null);
            }}
            onPlace={placeResource}
            scene={scene}
            bounds={assetBounds}
            onFrame={frameSelection}
            selection={selection}
            selections={selections}
            tool={viewportTool}
            onTool={setViewportTool}
            space={transformSpace}
            onSpace={changeTransformSpace}
            onError={setStatus}
            camera={viewCamera}
            readOnly={mainPreview}
            renderer={renderer}
            ready={!busy && !!renderer.current && !mainPreview}
            previewing={history.isPreviewing}
            onSelect={(id, additive) => {
              if (!id) {
                if (!additive) select(null);
                return;
              }
              if (additive)
                selectMany(
                  selections.includes(id)
                    ? selections.filter((x) => x !== id)
                    : [...selections, id],
                );
              else if (selections.includes(id) && selections.length > 1)
                selectMany([...selections.filter((x) => x !== id), id]);
              else select(id);
            }}
            onCamera={changeCamera}
            onMotion={noteViewportMotion}
            onInvalidate={requestViewportFrame}
            onBegin={beginTransform}
            onPreview={previewTransform}
            onFinish={() => {
              const finalEdit = transformPreview.current?.pending;
              transformPreview.current = null;
              try {
                // Pointer-up can arrive while the last draw is still in flight.
                if (finalEdit) history.preview(draft => applySelectionEdits(draft, finalEdit));
                history.finishPreview();
              } catch (error) {
                history.cancelPreview();
                setStatus(String(error));
              }
              requestViewportFrame();
              refresh();
            }}
            onCancel={() => {
              transformPreview.current = null;
              history.cancelPreview();
              requestViewportFrame();
              refresh();
            }}
            onUndo={(redo) => {
              if (documentIO.current) return;
              redo ? history.redo() : history.undo();
              refresh();
            }}
          />
          {(sceneLoading || linkedModelLoading) && (
            <div className="viewport-loading" role="status">
              <span>{linkedModelLoading && downloadPercent > 0 && downloadPercent < 100
                ? tr("Downloading model", "正在下载模型") + " " + downloadPercent + "%"
                : tr("Loading scene…", "正在加载场景…")}</span>
            </div>
          )}
          <div
            className="viewport-footer"
            title={tr("Left: select · Middle: pan · Right: orbit · Wheel: zoom", "左键选择 · 中键平移 · 右键环绕 · 滚轮缩放")}
          >
            <span>
              {linkedModelLoading || sceneLoading
                ? tr("Loading…", "正在加载…")
                : !scene.nodes.length && !projectBusy
                  ? tr("Empty scene", "空场景")
                  : scene.nodes.length && preview.match(/^\d+ /)
                    ? preview.replace(/(model instances|个模型实例)$/, tr("model instances", "个模型实例"))
                    : preview}
            </span>
            <span>
              {renderMode === "ray-tracing" ? tr("Ray tracing · BVH ·", "光追 · 计算 BVH ·") : renderMode === "hybrid" ? "Hybrid · " : tr("Raster ·", "光栅 ·")}
              {camera.orthographic ? tr("Orthographic", "正交") : tr("Perspective", "透视")}
              <output
                ref={performanceLabel}
                className="viewport-performance"
                aria-label={tr("Viewport performance", "视口性能")}
                aria-live="off"
                title={tr("Last rendered frame time, including GPU completion. FPS appears while frames are updating.", "最近一次实际渲染帧耗时，含 GPU 完成等待。仅在连续更新时显示帧率。")}
              >
                — FPS · — ms
              </output>
            </span>
          </div>
        </main>
        <aside className="sidebar" aria-label={tr("Editor sidebar", "编辑侧栏")} inert={scenePlaying}>
          {gpuProfileEnabled && (
            <section aria-label={tr("GPU profiling", "GPU 性能分析")}>
              <button type="button" disabled={busy || profileRunning || renderMode !== "raster" || mainPreview || scenePlaying}
                onClick={() => void runRasterProfile()}>{profileRunning ? tr("Profiling…", "测量中…") : tr("Profile raster shadows", "测量光栅阴影")}</button>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "35vh", overflow: "auto" }}>{profileResults.join("\n")}</pre>
            </section>
          )}
          <div className="sidebar-tabs" role="tablist" aria-label={tr("Sidebar tabs", "侧栏分类")}>
            {(["scene", "project", "settings"] as const).map((tab, i) => (
              <button
                role="tab"
                key={tab}
                aria-selected={sidebarTab === tab}
                aria-controls={`sidebar-${tab}`}
                id={`tab-${tab}`}
                onClick={() => setSidebarTab(tab)}
              >
                {[tr("Scene", "场景"), tr("Project", "项目"), tr("Settings", "设置")][i]}
              </button>
            ))}
          </div>
          <div
            className="sidebar-scene"
            role="tabpanel"
            id="sidebar-scene"
            aria-labelledby="tab-scene"
            hidden={sidebarTab !== "scene"}
          >
            <section className="scene-panel" aria-label={tr("Scene hierarchy", "场景层级")}>
              <div className="panel-title">{tr("Scene", "场景")}<div className="scene-toolbar" aria-label={tr("Scene actions", "场景操作")}>
                  <button disabled={busy} onClick={addEmpty} title={tr("Add empty node", "新建空节点")} aria-label={tr("Add empty node", "新建空节点")}>
                    <Icon name="plus" />
                  </button>
                  <button disabled={busy || !selections.length} onClick={() => treeCommand("duplicate")}
                    title={tr("Duplicate selection", "复制选中对象")} aria-label={tr("Duplicate selection", "复制选中对象")}><Icon name="duplicate" /></button>
                  <button disabled={busy || !selections.length} onClick={() => treeCommand("delete")}
                    title={tr("Delete selection", "删除选中对象")} aria-label={tr("Delete selection", "删除选中对象")}><Icon name="trash" /></button>
                </div>
              </div>
              <div className="scene-name">
                <Icon name="folder" />
                {scene.name}
                {dirty ? " *" : ""}
              </div>
              <SceneTree
                scene={scene}
                selection={selections}
                onSelect={selectMany}
                disabled={busy || history.isPreviewing}
                onCommand={treeCommand}
                onMove={(ids, parent, before) => {
                  if (documentIO.current) return;
                  try {
                    history.commit((s) =>
                      reparentNodes(s, ids, parent, before),
                    );
                    refresh();
                    setStatus(tr("Nodes moved with world transforms preserved", "已移动节点，保持世界变换"));
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
                onRename={(id, name) =>
                  edit((s) => {
                    assertEditable(s, [id]);
                    s.nodes.find((n) => n.id === id)!.name = name;
                  })
                }
              />

              {!scene.nodes.length && (
                <p className="hint">{tr("Import a model or add an empty node.", "导入模型或创建空节点，开始组织场景。")}</p>
              )}
            </section>
            <section id="object-properties" className="inspector" aria-label={tr("Object properties", "对象属性")}>
              <div className="panel-title">{tr("Properties", "属性")}</div>
              <div
                className="inspector-tabs"
                role="tablist"
                aria-label={tr("Inspector tabs", "检查器分类")}
              >
                <button
                  role="tab"
                  aria-selected={inspectorTab === "object"}
                  onClick={() => setInspectorTab("object")}
                >{tr("Object", "对象")}</button>
                {node &&
                  !node.camera &&
                  !node.light &&
                  (["geometry", "material"] as const).map((tab, i) => (
                    <button
                      key={tab}
                      role="tab"
                      aria-selected={inspectorTab === tab}
                      onClick={() => setInspectorTab(tab)}
                    >
                      {[tr("Geometry", "几何体"), tr("Material", "材质")][i]}
                    </button>
                  ))}
                <button
                  role="tab"
                  aria-selected={inspectorTab === "lighting"}
                  onClick={openLightSettings}
                >{tr("Lighting", "光照")}</button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === "world"}
                  onClick={() => setInspectorTab("world")}
                >{tr("Environment", "环境")}</button>
              </div>
              {inspectorTab === "world" ? (
                <WorldPanel
                  key={JSON.stringify(scene.world)}
                  value={scene.world}
                  busy={busy}
                  onApply={applyWorld}
                  onImport={importEnvironment}
                />
              ) : inspectorTab === "lighting" ? (
                <>
                  <p className="compact-status">
                    {activeSceneLight
                      ? tr("Select a scene light to edit or enable it.", "当前使用场景灯光；选择灯光节点可独立编辑和启用。")
                      : tr("Studio lighting applies to the editor viewport.", "摄影棚光照仅用于当前视口。")}
                  </p>
                  <LightingPanel
                    value={light}
                    enabled={lit}
                    busy={busy || !!activeSceneLight}
                    onChange={changeLight}
                    onEnabled={changeLit}
                    onReset={() => {
                      changeLight(defaultLighting());
                      changeLit(true);
                    }}
                  />
                  <label className="light-check">
                    <input
                      type="checkbox"
                      checked={halfShadows}
                      disabled={busy || !lit || renderMode !== "raster"}
                      onChange={(e) => changeShadowResolution(e.target.checked)}
                    />{tr("Half-resolution shadows", "半分辨率阴影")}</label>
                </>
              ) : node?.assetId &&
                (inspectorTab === "geometry" || inspectorTab === "material") ? (
                <AssetProperties
                  key={
                    node.assetId +
                    scene.assets[node.assetId].path +
                    inspectorTab
                  }
                  bytes={assets.current[scene.assets[node.assetId].path]}
                  mode={inspectorTab}
                  users={
                    scene.nodes.filter((n) => n.assetId === node.assetId).length
                  }
                  disabled={busy || inheritedFlag(scene, node.id, "locked")}
                  onPreviewMaterial={async (value, pending) => {
                    if (!renderer.current || !node.assetId) return;
                    const sdk = await loadSDK();
                    await previewMaterial(
                      renderer.current,
                      node.assetId,
                      value,
                      pending,
                      sdk.loadMaterialImage,
                    );
                    if (renderer.current?.getRenderMode() !== "raster") requestViewportFrame();
                  }}
                  onApply={applyAsset}
                  onUnique={uniqueAsset}
                  onExpand={expandSelectedModel}
                />
              ) : node &&
                (inspectorTab === "geometry" || inspectorTab === "material") ? (
                <div className="asset-properties">
                  <h3>
                    {inspectorTab === "material"
                      ? tr("Submesh material slots", "子网格材质槽")
                      : tr("Model hierarchy", "模型内部节点")}
                  </h3>
                  {scene.nodes
                    .filter(
                      (n) =>
                        n.id !== node.id &&
                        modelDescendants.has(n.id) &&
                        (inspectorTab !== "material" || n.assetId),
                    )
                    .map((n) => (
                      <button
                        className="model-part-row"
                        key={n.id}
                        onClick={() => select(n.id)}
                      >
                        {scene.nodes.find((p) => p.id === n.parentId)?.name} /{" "}
                        {n.name}
                      </button>
                    ))}
                  {!scene.nodes.some((n) => n.parentId === node.id) && (
                    <p className="hint">{tr("This node has no submeshes.", "此节点没有子网格。")}</p>
                  )}
                </div>
              ) : node && selections.length > 1 ? (
                <div className="properties">
                  {transformSpaceControl()}
                  {groupError && (
                    <p role="alert" className="notice">
                      {groupError}
                    </p>
                  )}
                  <GroupTransform
                    key={sceneKey + selections.join("|") + transformSpace}
                    count={selections.length}
                    disabled={busy || !!groupError || history.isPreviewing}
                    onApply={(delta) =>
                      edit((s) => {
                        const f = selectionFrame(
                          s,
                          selections,
                          node.id,
                          transformSpace,
                          assetBounds,
                        );
                        applySelectionEdits(s, selectionEdits(s, f, delta));
                      })
                    }
                  />
                </div>
              ) : node ? (
                <div className="properties">
                  {inheritedFlag(scene, node.id, "locked") && (
                    <p className="notice">{tr("Locked", "已锁定")}</p>
                  )}
                  <fieldset
                    className="object-fields"
                    disabled={projectBusy || inheritedFlag(scene, node.id, "locked")}
                  >
                    <div className="object-identity" title={node.id}>
                      <Icon name={node.assetId ? "cube" : "circle"} />
                      <div>
                        <strong>{node.name}</strong>
                        <small>
                          {node.camera
                            ? tr("Camera", "相机")
                            : node.light
                              ? {
                                  directional: tr("Directional light", "方向光"),
                                  point: tr("Point light", "点光"),
                                  spot: tr("Spotlight", "聚光"),
                                  rectangle: tr("Rectangle light", "矩形面光"),
                                }[node.light.type]
                              : node.assetId
                                ? tr("Model instance", "模型实例")
                                : tr("Empty node", "空节点")}
                        </small>
                      </div>
                    </div>
                    <label className="field">{tr("Name", "名称")}<NameField
                        id={node.id}
                        value={node.name}
                        onCommit={(value) =>
                          edit((s) => {
                            assertEditable(s, [node.id]);
                            s.nodes.find((n) => n.id === node.id)!.name = value;
                          })
                        }
                      />
                    </label>
                    {behaviorControls()}
                    {animationControls()}
                    {node.assetId && materialVariants.length > 0 && (
                      <label>{tr("Material variants", "材质变体")}<select disabled={renderingBusy} value={inspectedAsset?.materialVariant ?? -1} onChange={(e) => {
                          const index = Number(e.currentTarget.value), assetId = node.assetId!;
                          edit((draft) => {
                            assertEditable(draft, [node.id]);
                            if (index < 0) delete draft.assets[assetId].materialVariant;
                            else draft.assets[assetId].materialVariant = index;
                          });
                        }}>
                          <option value={-1}>{tr("Default material", "默认材质")}</option>
                          {materialVariants.map((name: string, index: number) => (
                            <option key={index} value={index}>{name}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <h3>{tr("Transform", "变换")}<span>
                        {transformSpace === "local" ? tr("Local space", "局部坐标") : tr("World space", "世界坐标")}
                      </span>
                    </h3>
                    {node.assetId && assetBounds[node.assetId] && (
                      <p className="asset-dimensions">
                        {scene.assets[node.assetId].sourceSpace
                          ? tr("Source dimensions (m)", "原始尺寸（米）")
                          : tr("Legacy normalized dimensions", "兼容旧项目 · 归一化尺寸")}
                        <br />
                        {assetBounds[node.assetId].maximum
                          .map((v, k) =>
                            (v - assetBounds[node.assetId!].minimum[k]).toFixed(
                              3,
                            ),
                          )
                          .join(" × ")}
                      </p>
                    )}
                    {(node.camera || node.light) && (
                      <SceneObjectProperties
                        key={JSON.stringify(node)}
                        node={node}
                        disabled={
                          busy ||
                          inheritedFlag(scene, node.id, "locked") ||
                          history.isPreviewing
                        }
                        viewing={mainPreview}
                        notice={cameraNotice}
                        onApply={(component, yaw, pitch, roll) =>
                          edit((s) => {
                            aimObject(s, node.id, yaw, pitch, roll);
                            const n = s.nodes.find((n) => n.id === node.id)!;
                            if (n.camera) {
                              applyCameraLens(
                                s,
                                node.id,
                                component as NonNullable<SceneNode["camera"]>,
                              );
                            } else {
                              n.light = component as NonNullable<
                                SceneNode["light"]
                              >;
                              s.schemaVersion = Math.max(
                                s.schemaVersion,
                                n.light.type === "rectangle" ||
                                  (n.light.type !== "directional" && n.light.shadows)
                                  ? 7
                                  : 6,
                              ) as Scene["schemaVersion"];
                            }
                          })
                        }
                        onPrimary={(enabled) =>
                          edit((s) =>
                            setPrimary(
                              s,
                              node.id,
                              node.camera ? "camera" : "light",
                              enabled,
                            ),
                          )
                        }
                        onCapture={() =>
                          edit((s) =>
                            captureCamera(s, node.id, cameraLatest.current),
                          )
                        }
                        onPreview={toggleMainPreview}
                      />
                    )}
                    {transformSpaceControl()}
                    {transformError && (
                      <p className="notice">{transformError}</p>
                    )}
                    {displayedTransform && (
                      <>
                        {vector(node, "position")}
                        {vector(node, "scale")}
                        <div className="transform-row" role="group" aria-label={tr("Rotation (degrees)", "旋转（度）")}>
                          <span>{tr("Rotation °", "旋转 °")}</span>
                          <div className="vector">
                            {quaternionEuler(displayedTransform.rotation).map(
                              (angle, i) => (
                                <label key={i}>
                                  {"XYZ"[i]}
                                  <NumberField
                                    label={`rotation-${i}`}
                                    step={1}
                                    value={Math.round(angle * 1000) / 1000}
                                    onValue={(value) => {
                                      edit((s) => {
                                        const t = readNodeTransform(
                                            s,
                                            node.id,
                                            transformSpace,
                                          ),
                                          angles = quaternionEuler(t.rotation);
                                        angles[i] = value;
                                        t.rotation = eulerQuaternion(angles);
                                        writeNodeTransform(
                                          s,
                                          node.id,
                                          transformSpace,
                                          t,
                                        );
                                      });
                                    }}
                                  />
                                </label>
                              ),
                            )}
                          </div>
                        </div>
                      </>
                    )}
                    <button
                      disabled={busy || history.isPreviewing || !!resourceDrag}
                      onClick={landSelection}
                      title={tr("Drop the selection and descendants onto the surface below or the ground.", "将选中对象及子树下落到下方模型表面；无支撑时落到地面")}
                    >{tr("Drop to surface", "一键落地")}</button>
                    <button
                      disabled={busy}
                      onClick={() => treeCommand("duplicate")}
                    >
                      <Icon name="duplicate" />{tr("Duplicate instance", "复制实例")}</button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() => treeCommand("delete")}
                    >
                      <Icon name="trash" />{tr("Delete node and children", "删除节点及子节点")}</button>
                  </fieldset>
                </div>
              ) : (
                <p className="hint">{tr("Select a scene node to edit its properties.", "选择场景节点，查看并编辑属性。")}</p>
              )}
            </section>
          </div>
          <section
            className="sidebar-page"
            role="tabpanel"
            id="sidebar-project"
            aria-labelledby="tab-project"
            hidden={sidebarTab !== "project"}
          >
            <h3>{tr("Project", "项目")}</h3>
            <section className="project-recoveries" aria-labelledby="recovery-section-title">
              <h4 id="recovery-section-title">{tr("Recovery copies", "恢复副本")} ({recoveries.length})</h4>
              {recoveries.length > 0 ? (
                <ul className="recovery-list">
                  {recoveries.map((r) => (
                    <li className="recovery-item" key={r.id}>
                      <Icon name="folder" />
                      <div className="recovery-project">
                        <strong title={r.scene.name}>{r.scene.name}</strong>
                        <time dateTime={new Date(r.updated).toISOString()}>
                          {new Date(r.updated).toLocaleString(language === "zh" ? "zh-CN" : "en")}
                        </time>
                      </div>
                      <button type="button" className="recovery-restore" disabled={projectBusy} onClick={() => void restoreRecovery(r)}>{tr("Recover", "恢复")}</button>
                      <button
                        type="button"
                        className="recovery-discard"
                        disabled={projectBusy}
                        aria-label={tr("Discard copy", "丢弃此副本")}
                        title={tr("Discard copy", "丢弃此副本")}
                        onClick={() =>
                          void removeRecovery(r.id)
                            .then(() =>
                              setRecoveries((v) => v.filter((x) => x.id !== r.id)),
                            )
                            .catch((e) => setStatus(String(e)))
                        }
                      ><Icon name="trash" /></button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="compact-status">{tr("No recovery copies", "没有恢复副本")}</p>
              )}
            </section>
            <strong className="project-title-text">{scene.name}</strong>
            <div className="project-summary">
              <span>{tr("Nodes", "节点")}</span>
              <strong>{scene.nodes.length}</strong>
              <span>{tr("Assets", "资源")}</span>
              <strong>{Object.keys(scene.assets).length}</strong>
            </div>
            <button disabled={busy} onClick={() => void exportProject()}>{tr("Save project", "保存项目")}</button>
            <button disabled={busy} onClick={() => void exportProject(true)}>{tr("Download project archive", "下载项目包")}</button>
            <button
              disabled={busy}
              onClick={() => projectInput.current?.click()}
            >{tr("Open project", "打开项目")}</button>
            <h3>{tr("Assets", "资源")}</h3>
            <button onClick={() => setAssetsOpen((v) => !v)}>
              {assetsOpen ? tr("Collapse library", "收起资源库") : tr("Expand library", "展开资源库")}
            </button>
            <button disabled={busy} onClick={() => modelInput.current?.click()}>{tr("Import model", "导入模型")}</button>
            <p className="compact-status">{recoveryStatus}</p>
          </section>
          <section
            className="sidebar-page"
            role="tabpanel"
            id="sidebar-settings"
            aria-labelledby="tab-settings"
            hidden={sidebarTab !== "settings"}
          >
            <label className="setting-row">
              {tr("Language", "语言")}
              <select aria-label={tr("Language", "语言")} value={language}
                onChange={event => setLanguage(event.target.value === "zh" ? "zh" : "en")}>
                <option value="en">English</option>
                <option value="zh">简体中文</option>
              </select>
            </label>
            <h3>{tr("View", "视图")}</h3>
            <label className="setting-row">{tr("Asset library", "资源库")}<input
                type="checkbox"
                checked={assetsOpen}
                onChange={(e) => setAssetsOpen(e.target.checked)}
              />
            </label>
            <label className="setting-row">{tr("Auto Ground", "自动落地")}<input
              type="checkbox" checked={autoGround} onChange={(e) => setAutoGround(e.target.checked)} />
            </label>
            <label className="setting-row">{tr("Grid snap", "网格吸附")}<input
                type="checkbox"
                checked={gridSnap}
                onChange={(e) => setGridSnap(e.target.checked)}
              />
            </label>
            <label className="setting-row">{tr("Snap step", "吸附步长")}<select
                aria-label={tr("Set snap step", "设置吸附步长")}
                value={gridStep}
                onChange={(e) => setGridStep(Number(e.target.value))}
              >
                {gridSteps.map((v) => (
                  <option key={v} value={v}>
                    {v} m
                  </option>
                ))}
              </select>
            </label>
            <label className="setting-row">{tr("Studio lighting", "默认光照")}<input
                type="checkbox"
                checked={lit}
                disabled={busy}
                onChange={(e) => changeLit(e.target.checked)}
              />
            </label>
            <h3>{tr("Shortcuts", "快捷键")}</h3>
            <dl className="shortcuts">
              <dt>{tr("Move / Rotate / Scale", "移动 / 旋转 / 缩放")}</dt>
              <dd>W / E / R</dd>
              <dt>{tr("Local / World space", "局部 / 世界坐标")}</dt>
              <dd>X</dd>
              <dt>{tr("Frame selection / all", "聚焦 / 全景")}</dt>
              <dd>F / Shift F</dd>
              <dt>{tr("Pan / Projection", "平移 / 投影")}</dt>
              <dd>H / P</dd>
              <dt>{tr("Save", "保存")}</dt>
              <dd>Ctrl / ⌘ S</dd>
              <dt>{tr("Undo / Redo", "撤销 / 重做")}</dt>
              <dd>Ctrl / ⌘ Z / Shift Z</dd>
            </dl>
          </section>
        </aside>
        <section
          className={`assets ${assetsOpen ? "expanded" : "collapsed"}`}
          aria-label={tr("Asset drawer", "资源库抽屉")}
          inert={scenePlaying}
        >
          <div className="panel-title">
            <button
              className="asset-drawer-toggle"
              aria-expanded={assetsOpen}
              aria-controls="asset-drawer-content"
              onClick={() => setAssetsOpen((v) => !v)}
            >
              {assetsOpen ? "▾" : "▸"}{tr("Asset library", "资源库")}{" "}
              <span>{Object.keys(scene.assets).length}</span>
            </button>
            <button disabled={busy} onClick={() => modelInput.current?.click()}>{tr("＋ Import model", "＋ 导入模型")}</button>
          </div>
          <div
            className="asset-list"
            id="asset-drawer-content"
            hidden={!assetsOpen}
          >
            {Object.entries(scene.assets).map(([id, a]) => {
              return (
                <button
                  className={
                    "asset " +
                    (node?.assetId === id ? "selected " : "") +
                    (resourceDrag?.assetId === id ? "dragging" : "")
                  }
                  key={id}
                  title={tr("Drag to place a model, or click to select an instance.", "拖入视口创建实例；单击选择已有实例")}
                  onPointerDown={(e) => {
                    if (
                      e.button !== 0 ||
                      busy ||
                      history.isPreviewing ||
                      !assetBounds[id]
                    )
                      return;
                    consumeAssetClick.current = false;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setResourceDrag({
                      assetId: id,
                      name: resourceName(id),
                      pointerId: e.pointerId,
                      startX: e.clientX,
                      startY: e.clientY,
                      source: e.currentTarget,
                    });
                  }}
                  disabled={busy}
                  onClick={() => {
                    if (consumeAssetClick.current) {
                      consumeAssetClick.current = false;
                      return;
                    }
                    const n = scene.nodes.find((n) => n.assetId === id);
                    if (n) select(n.id);
                  }}
                >
                  <AssetPreview bytes={assetsOpen ? assets.current[a.path] : undefined} />
                  <span className="asset-info">
                    <strong>{resourceName(id)}</strong>
                  </span>
                </button>
              );
            })}
            {!Object.keys(scene.assets).length && (
              <p className="hint">{tr("No models yet", "还没有模型")}</p>
            )}
          </div>
        </section>
        <nav className="mobile-drawers" aria-label={tr("Editor drawers", "编辑抽屉")} inert={scenePlaying}>
          {([
            ["scene", tr("Scene", "场景"), "sidebar-scene"],
            ["properties", tr("Properties", "属性"), "object-properties"],
            ["assets", tr("Assets", "资源"), "asset-drawer-content"],
          ] as const).map(([id, label, controls]) => (
            <button key={id} type="button" aria-controls={controls} aria-expanded={mobileDrawer === id}
              onClick={() => {
                setMobileDrawer(mobileDrawer === id ? null : id);
                if (id === "assets") setAssetsOpen(true);
                else setSidebarTab("scene");
              }}>
              {label}
            </button>
          ))}
        </nav>
      </div>

      <footer>
        <span className="status-dot" />
        {status}
        <span className="spacer" />
        <span>
          {recoveryStatus} · {scene.nodes.length}{tr("nodes", "个节点")}</span>
      </footer>
      <input
        type="file"
        hidden
        ref={(element) => {
          packInput.current = element;
          element?.setAttribute("webkitdirectory", "");
        }}
        onChange={(event) => {
          void importGLTFFiles(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <input
        type="file"
        hidden
        ref={(element) => {
          objFolderInput.current = element;
          element?.setAttribute("webkitdirectory", "");
        }}
        onChange={(event) => {
          void openOBJFolder(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <dialog ref={modelImportDialog} className="file-dialog" aria-label={tr("Import model", "导入模型")}>
        <h2>{tr("Import model", "导入模型")}</h2>
        <button type="button" onClick={() => {
          modelImportDialog.current?.close();
          modelInput.current?.click();
        }}>{tr("Choose file…", "选择文件…")}</button>
        <button type="button" onClick={() => {
          modelImportDialog.current?.close();
          packInput.current?.click();
        }}>{tr("Choose glTF folder…", "选择 glTF 文件夹…")}</button>
        <button type="button" onClick={() => {
          modelImportDialog.current?.close();
          objFolderInput.current?.click();
        }}>{tr("Choose OBJ folder…", "选择 OBJ 文件夹…")}</button>
        <form method="dialog"><button>{tr("Cancel", "取消")}</button></form>
      </dialog>
      <dialog ref={modelExportDialog} className="file-dialog" aria-label={tr("Export model", "导出模型")}>
        <h2>{tr("Export model", "导出模型")}</h2>
        <label>{tr("Scope", "范围")}
          <select value={exportSelected ? "selection" : "scene"}
            onChange={event => setExportSelected(event.target.value === "selection")}>
            <option value="scene">{tr("Entire scene", "完整场景")}</option>
            <option value="selection" disabled={!selections.length}>{tr("Selected objects", "选中对象")}</option>
          </select>
        </label>
        <label>{tr("Format", "格式")}
          <select value={exportFormat} onChange={event => setExportFormat(event.target.value as typeof exportFormat)}>
            <option value="glb">GLB (.glb)</option>
            <option value="gltf">glTF (.zip)</option>
            <option value="fbx">FBX (.fbx)</option>
            <option value="obj">OBJ (.zip)</option>
            <option value="stl">STL (.stl)</option>
          </select>
        </label>
        <form method="dialog">
          <button>{tr("Cancel", "取消")}</button>
          <button type="button" onClick={() => {
            modelExportDialog.current?.close();
            void downloadGLB(exportSelected, exportFormat);
          }}>{tr("Export…", "导出…")}</button>
        </form>
      </dialog>
      <input
        hidden
        type="file"
        id="model-import"
        accept=".glb,.gltf,.obj,.stl,.fbx,.step,.stp"
        ref={modelInput}
        onChange={(e) => {
          void importGLB(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        accept=".zip"
        ref={projectInput}
        onChange={(e) => {
          void openProject(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
