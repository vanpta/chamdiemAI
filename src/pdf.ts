// ============================================================================
// pdf.ts — Tạo và tải trực tiếp file PDF chuẩn A4 từ nội dung báo cáo / phiếu
// bài tập bằng html-to-image + jsPDF. Hoạt động ổn định cả trong iframe preview
// (nơi window.print() bị trình duyệt chặn) lẫn trên trình duyệt độc lập.
// ============================================================================

import { toCanvas } from "html-to-image";
import { jsPDF } from "jspdf";

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_X_MM = 12;
const MARGIN_TOP_MM = 12;
const MARGIN_BOTTOM_MM = 17; // Chừa chỗ cho số trang "Trang X / Y" ở chân trang.
const CONTENT_WIDTH_MM = A4_WIDTH_MM - MARGIN_X_MM * 2; // 186mm
const CONTENT_HEIGHT_MM = A4_HEIGHT_MM - MARGIN_TOP_MM - MARGIN_BOTTOM_MM; // 268mm

const RENDER_WIDTH_PX = 740;
const PX_PER_MM = RENDER_WIDTH_PX / CONTENT_WIDTH_MM;
const MAX_PAGE_PX = Math.floor(CONTENT_HEIGHT_MM * PX_PER_MM);

interface PageSlice {
  startY: number;
  endY: number;
}

function collectAtomicBreakpoints(root: HTMLElement, totalHeight: number): number[] {
  const rootRect = root.getBoundingClientRect();
  const points = new Set<number>([0, totalHeight]);

  // Chỉ lấy ranh giới các khối nguyên tử để không cắt ngang dòng chữ / hàng bảng / bài tập.
  const selectors = [
    ".banner",
    ".scorebox",
    "h2",
    "thead tr",
    "tbody tr",
    ".callout",
    ".callout h2",
    ".callout-feedback",
    "li",
    "p.body",
    ".exercise-note",
    ".ex",
    ".answers h2",
    ".answers p",
  ];

  const nodes = root.querySelectorAll<HTMLElement>(selectors.join(", "));
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    const top = Math.max(0, Math.floor(r.top - rootRect.top));
    const bottom = Math.min(totalHeight, Math.ceil(r.bottom - rootRect.top));
    if (top > 0 && top < totalHeight) points.add(top);
    if (bottom > 0 && bottom < totalHeight) points.add(bottom);
  }

  return Array.from(points).sort((a, b) => a - b);
}

function computePageSlices(breakpoints: number[], totalHeight: number): PageSlice[] {
  const slices: PageSlice[] = [];
  let y = 0;

  while (y < totalHeight) {
    if (totalHeight - y <= MAX_PAGE_PX) {
      slices.push({ startY: y, endY: totalHeight });
      break;
    }

    const limit = y + MAX_PAGE_PX;
    let bestCut = -1;
    for (const p of breakpoints) {
      if (p > y + 40 && p <= limit) {
        bestCut = p;
      }
    }

    const endY = bestCut > y ? bestCut : limit;
    slices.push({ startY: y, endY });
    if (endY <= y) break;
    y = endY;
  }

  return slices;
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportReportPdf(options: {
  filename: string;
  css: string;
  sections: string[];
}): Promise<void> {
  const { filename, css, sections } = options;
  if (sections.length === 0) return;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  let hasAddedFirstPage = false;

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "-12000px";
  host.style.top = "0";
  host.style.width = `${RENDER_WIDTH_PX}px`;
  host.style.pointerEvents = "none";
  host.style.background = "#ffffff";
  document.body.appendChild(host);

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }

    for (const sectionHtml of sections) {
      host.innerHTML = "";
      const root = document.createElement("div");
      root.className = "pdf-root";
      root.innerHTML = `<style>${css}</style>${sectionHtml}`;
      host.appendChild(root);

      // Chờ 2 animation frame để trình duyệt đo xong layout & SVG căn thức.
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );

      const logicalHeight = Math.max(1, Math.ceil(root.scrollHeight));
      const logicalWidth = Math.max(1, root.offsetWidth || RENDER_WIDTH_PX);
      const breakpoints = collectAtomicBreakpoints(root, logicalHeight);
      const slices = computePageSlices(breakpoints, logicalHeight);

      const renderOpts = {
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        width: logicalWidth,
        height: logicalHeight,
      };
      let fullCanvas: HTMLCanvasElement;
      try {
        fullCanvas = await toCanvas(root, { ...renderOpts, skipFonts: false });
      } catch {
        fullCanvas = await toCanvas(root, { ...renderOpts, skipFonts: true });
      }

      const scaleX = fullCanvas.width / logicalWidth;
      const scaleY = fullCanvas.height / logicalHeight;

      for (const slice of slices) {
        const sliceLogicalH = slice.endY - slice.startY;
        if (sliceLogicalH <= 0) continue;

        if (hasAddedFirstPage) {
          pdf.addPage();
        } else {
          hasAddedFirstPage = true;
        }

        const srcY = Math.max(0, Math.round(slice.startY * scaleY));
        const srcH = Math.max(
          1,
          Math.min(fullCanvas.height - srcY, Math.round(sliceLogicalH * scaleY)),
        );

        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width = fullCanvas.width;
        sliceCanvas.height = srcH;
        const ctx = sliceCanvas.getContext("2d");
        if (!ctx) throw new Error("Không tạo được canvas xuất PDF.");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(
          fullCanvas,
          0,
          srcY,
          fullCanvas.width,
          srcH,
          0,
          0,
          fullCanvas.width,
          srcH,
        );

        const imgData = sliceCanvas.toDataURL("image/png");
        const drawHeightMm = (srcH / scaleY) / (logicalWidth / CONTENT_WIDTH_MM);
        pdf.addImage(
          imgData,
          "PNG",
          MARGIN_X_MM,
          MARGIN_TOP_MM,
          CONTENT_WIDTH_MM,
          drawHeightMm,
          undefined,
          "FAST",
        );

        // Phòng ngừa warning unused scaleX nếu cần kiểm tra tỷ lệ.
        void scaleX;
      }
    }

    const totalPages = pdf.getNumberOfPages();
    for (let page = 1; page <= totalPages; page++) {
      pdf.setPage(page);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setTextColor(107, 114, 128);
      pdf.text(`Trang ${page} / ${totalPages}`, A4_WIDTH_MM / 2, A4_HEIGHT_MM - 8, {
        align: "center",
      });
    }

    const blob = pdf.output("blob");
    downloadBlob(filename, blob);
  } finally {
    host.remove();
  }
}
