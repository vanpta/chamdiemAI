// ============================================================================
// ImageEditorModal.tsx — Trình sửa ảnh ngay trước khi gửi Gemini chấm:
// cắt vùng bài làm chính, xoay 90°, lọc tăng rõ chữ / quét nền trắng và
// bút che phần thừa (bài bạn bên cạnh, nháp...) để AI tập trung đúng nội dung.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";

export interface EditableImage {
  id: string;
  dataBase64: string;
  mimeType: string;
  originalDataBase64?: string;
  originalMimeType?: string;
  edited?: boolean;
}

type ToolMode = "crop" | "mask";
type FilterPreset = "original" | "enhance" | "scan";

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MaskStroke {
  points: Array<{ x: number; y: number }>;
  size: number;
}

type DragHandle =
  | "move"
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w"
  | "new";

const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };
const MIN_CROP_SIZE = 0.08;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function applyPixelFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  brightnessPct: number,
  contrastPct: number,
  scanMode: boolean,
): void {
  if (!scanMode && brightnessPct === 100 && contrastPct === 100) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const bScale = brightnessPct / 100;
  const cFactor = contrastPct / 100;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    if (scanMode) {
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lum = (lum * bScale - 128) * cFactor + 136;
      // Đẩy nền giấy xám/vàng về trắng sạch nhưng giữ nét bút đậm rõ.
      if (lum > 188) {
        lum = 255;
      } else if (lum < 75) {
        lum = Math.max(0, lum * 0.72);
      }
      const clamped = lum < 0 ? 0 : lum > 255 ? 255 : lum;
      d[i] = clamped;
      d[i + 1] = clamped;
      d[i + 2] = clamped;
    } else {
      r = (r * bScale - 128) * cFactor + 128;
      g = (g * bScale - 128) * cFactor + 128;
      b = (b * bScale - 128) * cFactor + 128;
      d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function drawMaskStrokes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: MaskStroke[],
): void {
  if (strokes.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";

  for (const s of strokes) {
    if (s.points.length === 0) continue;
    const lw = Math.max(4, s.size * width);
    ctx.lineWidth = lw;
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(s.points[0].x * width, s.points[0].y * height, lw / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(s.points[0].x * width, s.points[0].y * height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * width, s.points[i].y * height);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function ImageEditorModal(props: {
  image: EditableImage;
  title: string;
  onCancel: () => void;
  onApply: (updated: EditableImage) => void;
}) {
  const { image, title, onCancel, onApply } = props;

  const baseDataBase64 = image.originalDataBase64 ?? image.dataBase64;
  const baseMimeType = image.originalMimeType ?? image.mimeType;

  const [workingSrc, setWorkingSrc] = useState(
    `data:${image.mimeType};base64,${image.dataBase64}`,
  );
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<ToolMode>("crop");
  const [crop, setCrop] = useState<CropRect>(FULL_CROP);
  const [preset, setPreset] = useState<FilterPreset>("original");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [brushSize, setBrushSize] = useState(0.045);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const filteredLayerRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    mode: "crop" | "mask";
    handle?: DragHandle;
    startPt: { x: number; y: number };
    startCrop: CropRect;
  } | null>(null);

  // Nạp ảnh mỗi khi đổi nguồn (mở mới / xoay / khôi phục gốc).
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        filteredLayerRef.current = null;
        setLoadedImg(img);
      }
    };
    img.src = workingSrc;
    return () => {
      cancelled = true;
    };
  }, [workingSrc]);

  // Đóng khi nhấn Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, saving]);

  // Vẽ lại lớp ảnh đã áp bộ lọc (cache khi thông số lọc đổi).
  const rebuildFilteredLayer = useCallback(() => {
    if (!loadedImg) return null;
    const maxPreview = 920;
    const scale = Math.min(
      1,
      maxPreview / Math.max(loadedImg.naturalWidth, loadedImg.naturalHeight),
    );
    const w = Math.max(1, Math.round(loadedImg.naturalWidth * scale));
    const h = Math.max(1, Math.round(loadedImg.naturalHeight * scale));
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const ctx = off.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(loadedImg, 0, 0, w, h);
    applyPixelFilter(ctx, w, h, brightness, contrast, preset === "scan");
    filteredLayerRef.current = off;
    return off;
  }, [loadedImg, brightness, contrast, preset]);

  const drawCanvas = useCallback(
    (layerOverride?: HTMLCanvasElement | null) => {
      const canvas = canvasRef.current;
      const layer = layerOverride ?? filteredLayerRef.current;
      if (!canvas || !layer) return;

      if (canvas.width !== layer.width || canvas.height !== layer.height) {
        canvas.width = layer.width;
        canvas.height = layer.height;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(layer, 0, 0);
      drawMaskStrokes(ctx, w, h, strokes);

      // Vẽ khung cắt vùng tập trung
      const cx = crop.x * w;
      const cy = crop.y * h;
      const cw = crop.w * w;
      const ch = crop.h * h;

      const isCropped =
        crop.x > 0.004 || crop.y > 0.004 || crop.w < 0.992 || crop.h < 0.992;

      if (tool === "crop" || isCropped) {
        ctx.save();
        ctx.fillStyle = "rgba(18, 12, 20, 0.5)";
        // Che 4 phần bên ngoài vùng cắt
        ctx.fillRect(0, 0, w, cy);
        ctx.fillRect(0, cy + ch, w, h - (cy + ch));
        ctx.fillRect(0, cy, cx, ch);
        ctx.fillRect(cx + cw, cy, w - (cx + cw), ch);

        // Viền khung cắt
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(cx, cy, cw, ch);
        ctx.strokeStyle = "#be185d";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx, cy, cw, ch);

        if (tool === "crop") {
          // Lưới 1/3 mảnh giúp căn thẳng dòng chữ
          ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx + cw / 3, cy);
          ctx.lineTo(cx + cw / 3, cy + ch);
          ctx.moveTo(cx + (2 * cw) / 3, cy);
          ctx.lineTo(cx + (2 * cw) / 3, cy + ch);
          ctx.moveTo(cx, cy + ch / 3);
          ctx.lineTo(cx + cw, cy + ch / 3);
          ctx.moveTo(cx, cy + (2 * ch) / 3);
          ctx.lineTo(cx + cw, cy + (2 * ch) / 3);
          ctx.stroke();

          // 8 tay nắm góc & cạnh
          const handles = [
            [cx, cy],
            [cx + cw / 2, cy],
            [cx + cw, cy],
            [cx + cw, cy + ch / 2],
            [cx + cw, cy + ch],
            [cx + cw / 2, cy + ch],
            [cx, cy + ch],
            [cx, cy + ch / 2],
          ];
          const r = Math.max(6, Math.min(10, w * 0.015));
          for (const [hx, hy] of handles) {
            ctx.beginPath();
            ctx.arc(hx, hy, r, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#be185d";
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    },
    [crop, strokes, tool],
  );

  useEffect(() => {
    const layer = rebuildFilteredLayer();
    if (layer) drawCanvas(layer);
  }, [rebuildFilteredLayer, drawCanvas]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  function applyPreset(next: FilterPreset) {
    setPreset(next);
    if (next === "original") {
      setBrightness(100);
      setContrast(100);
    } else if (next === "enhance") {
      setBrightness(108);
      setContrast(135);
    } else {
      setBrightness(112);
      setContrast(155);
    }
  }

  async function rotateWorking(dir: 1 | -1) {
    if (!loadedImg) return;
    const c = document.createElement("canvas");
    c.width = loadedImg.naturalHeight;
    c.height = loadedImg.naturalWidth;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((dir * Math.PI) / 2);
    ctx.drawImage(
      loadedImg,
      -loadedImg.naturalWidth / 2,
      -loadedImg.naturalHeight / 2,
    );
    setWorkingSrc(c.toDataURL("image/jpeg", 0.92));
    setCrop(FULL_CROP);
    setStrokes([]);
  }

  function resetToOriginal() {
    setWorkingSrc(`data:${baseMimeType};base64,${baseDataBase64}`);
    setCrop(FULL_CROP);
    setStrokes([]);
    applyPreset("original");
    setTool("crop");
  }

  function pointerToNorm(e: React.PointerEvent<HTMLCanvasElement>): {
    x: number;
    y: number;
  } {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp01((e.clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp01((e.clientY - rect.top) / Math.max(1, rect.height)),
    };
  }

  function hitTestHandle(pt: { x: number; y: number }): DragHandle {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const tolX = rect ? 18 / Math.max(1, rect.width) : 0.04;
    const tolY = rect ? 18 / Math.max(1, rect.height) : 0.04;

    const l = crop.x;
    const t = crop.y;
    const r = crop.x + crop.w;
    const b = crop.y + crop.h;
    const mx = (l + r) / 2;
    const my = (t + b) / 2;

    const near = (ax: number, ay: number) =>
      Math.abs(pt.x - ax) <= tolX && Math.abs(pt.y - ay) <= tolY;

    if (near(l, t)) return "nw";
    if (near(r, t)) return "ne";
    if (near(r, b)) return "se";
    if (near(l, b)) return "sw";
    if (near(mx, t)) return "n";
    if (near(r, my)) return "e";
    if (near(mx, b)) return "s";
    if (near(l, my)) return "w";

    if (pt.x >= l && pt.x <= r && pt.y >= t && pt.y <= b) {
      return "move";
    }
    return "new";
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = pointerToNorm(e);

    if (tool === "mask") {
      dragStateRef.current = {
        mode: "mask",
        startPt: pt,
        startCrop: crop,
      };
      setStrokes((prev) => [...prev, { points: [pt], size: brushSize }]);
      return;
    }

    const handle = hitTestHandle(pt);
    dragStateRef.current = {
      mode: "crop",
      handle,
      startPt: pt,
      startCrop: { ...crop },
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragStateRef.current;
    if (!drag) return;
    const pt = pointerToNorm(e);

    if (drag.mode === "mask") {
      setStrokes((prev) => {
        if (prev.length === 0) return prev;
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = {
          ...last,
          points: [...last.points, pt],
        };
        return next;
      });
      return;
    }

    const s = drag.startCrop;
    const dx = pt.x - drag.startPt.x;
    const dy = pt.y - drag.startPt.y;
    const h = drag.handle;

    if (h === "new") {
      const x1 = Math.min(drag.startPt.x, pt.x);
      const y1 = Math.min(drag.startPt.y, pt.y);
      const x2 = Math.max(drag.startPt.x, pt.x);
      const y2 = Math.max(drag.startPt.y, pt.y);
      if (x2 - x1 >= MIN_CROP_SIZE && y2 - y1 >= MIN_CROP_SIZE) {
        setCrop({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      }
      return;
    }

    if (h === "move") {
      const nx = Math.min(1 - s.w, Math.max(0, s.x + dx));
      const ny = Math.min(1 - s.h, Math.max(0, s.y + dy));
      setCrop({ x: nx, y: ny, w: s.w, h: s.h });
      return;
    }

    let left = s.x;
    let top = s.y;
    let right = s.x + s.w;
    let bottom = s.y + s.h;

    if (h === "nw" || h === "w" || h === "sw") {
      left = Math.min(right - MIN_CROP_SIZE, clamp01(s.x + dx));
    }
    if (h === "ne" || h === "e" || h === "se") {
      right = Math.max(left + MIN_CROP_SIZE, clamp01(s.x + s.w + dx));
    }
    if (h === "nw" || h === "n" || h === "ne") {
      top = Math.min(bottom - MIN_CROP_SIZE, clamp01(s.y + dy));
    }
    if (h === "sw" || h === "s" || h === "se") {
      bottom = Math.max(top + MIN_CROP_SIZE, clamp01(s.y + s.h + dy));
    }

    setCrop({
      x: left,
      y: top,
      w: Math.max(MIN_CROP_SIZE, right - left),
      h: Math.max(MIN_CROP_SIZE, bottom - top),
    });
  }

  function handlePointerUp() {
    dragStateRef.current = null;
  }

  async function handleSave() {
    if (!loadedImg || saving) return;
    setSaving(true);
    try {
      const natW = loadedImg.naturalWidth;
      const natH = loadedImg.naturalHeight;

      // Vẽ toàn ảnh đã chỉnh màu + che phần thừa
      const workCanvas = document.createElement("canvas");
      workCanvas.width = natW;
      workCanvas.height = natH;
      const wCtx = workCanvas.getContext("2d", { willReadFrequently: true });
      if (!wCtx) throw new Error("Canvas unavailable");

      wCtx.drawImage(loadedImg, 0, 0, natW, natH);
      applyPixelFilter(wCtx, natW, natH, brightness, contrast, preset === "scan");
      drawMaskStrokes(wCtx, natW, natH, strokes);

      // Cắt theo khung đã chọn và chuẩn hóa cạnh dài tối đa 1600px
      const sx = Math.round(crop.x * natW);
      const sy = Math.round(crop.y * natH);
      const sw = Math.max(16, Math.round(crop.w * natW));
      const sh = Math.max(16, Math.round(crop.h * natH));

      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(sw, sh));
      const outW = Math.max(1, Math.round(sw * scale));
      const outH = Math.max(1, Math.round(sh * scale));

      const outCanvas = document.createElement("canvas");
      outCanvas.width = outW;
      outCanvas.height = outH;
      const oCtx = outCanvas.getContext("2d");
      if (!oCtx) throw new Error("Canvas unavailable");
      oCtx.fillStyle = "#ffffff";
      oCtx.fillRect(0, 0, outW, outH);
      oCtx.drawImage(workCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

      const dataUrl = outCanvas.toDataURL("image/jpeg", 0.88);
      onApply({
        ...image,
        dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1),
        mimeType: "image/jpeg",
        originalDataBase64: baseDataBase64,
        originalMimeType: baseMimeType,
        edited: true,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="editor-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chỉnh sửa ${title}`}
    >
      <div className="editor-modal">
        <div className="editor-head">
          <div>
            <h3>✂️ Chỉnh ảnh trước khi chấm — {title}</h3>
            <p>
              Cắt gọn vùng bài làm, làm rõ nét chữ hoặc che phần thừa để AI đọc tập
              trung và chính xác hơn.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-small"
            onClick={onCancel}
            aria-label="Đóng trình sửa ảnh"
          >
            ✕
          </button>
        </div>

        <div className="editor-toolbar">
          <div className="editor-group">
            <button
              type="button"
              className={`btn btn-small${tool === "crop" ? " btn-accent active-tool" : ""}`}
              onClick={() => setTool("crop")}
            >
              ✂️ Cắt vùng chính
            </button>
            <button
              type="button"
              className={`btn btn-small${tool === "mask" ? " btn-accent active-tool" : ""}`}
              onClick={() => setTool("mask")}
            >
              🖌️ Che phần thừa
            </button>
            {tool === "crop" && (
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setCrop(FULL_CROP)}
              >
                ⬜ Chọn toàn ảnh
              </button>
            )}
            {tool === "mask" && (
              <>
                <select
                  aria-label="Cỡ bút che"
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="editor-select"
                >
                  <option value={0.025}>Bút nhỏ</option>
                  <option value={0.045}>Bút vừa</option>
                  <option value={0.08}>Bút to</option>
                </select>
                {strokes.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                  >
                    ↶ Hoàn tác nét che
                  </button>
                )}
              </>
            )}
          </div>

          <div className="editor-group">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => void rotateWorking(-1)}
            >
              ⟲ Xoay trái
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => void rotateWorking(1)}
            >
              ⟳ Xoay phải
            </button>
          </div>
        </div>

        <div className="editor-canvas-wrap">
          <canvas
            ref={canvasRef}
            className="editor-canvas"
            style={{ cursor: tool === "mask" ? "crosshair" : "grab" }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>

        <div className="editor-filters">
          <div className="editor-presets">
            <span className="editor-label">Lọc rõ chữ:</span>
            <button
              type="button"
              className={`btn btn-small${preset === "original" ? " btn-accent active-tool" : ""}`}
              onClick={() => applyPreset("original")}
            >
              Ảnh gốc
            </button>
            <button
              type="button"
              className={`btn btn-small${preset === "enhance" ? " btn-accent active-tool" : ""}`}
              onClick={() => applyPreset("enhance")}
            >
              ✨ Rõ chữ viết
            </button>
            <button
              type="button"
              className={`btn btn-small${preset === "scan" ? " btn-accent active-tool" : ""}`}
              onClick={() => applyPreset("scan")}
            >
              📄 Quét nền trắng
            </button>
          </div>

          <div className="editor-sliders">
            <label>
              Độ sáng ({brightness}%)
              <input
                type="range"
                min={70}
                max={150}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
              />
            </label>
            <label>
              Tương phản ({contrast}%)
              <input
                type="range"
                min={80}
                max={210}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
              />
            </label>
          </div>
        </div>

        <div className="editor-footer">
          <button
            type="button"
            className="btn btn-small"
            onClick={resetToOriginal}
          >
            ↩️ Khôi phục ảnh gốc
          </button>
          <div className="editor-group">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={onCancel}
            >
              Hủy
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "auto" }}
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? "Đang lưu ảnh…" : "✅ Áp dụng ảnh này"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
