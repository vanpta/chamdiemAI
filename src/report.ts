// ============================================================================
// report.ts — Hằng số dùng chung + dựng file HTML độc lập của báo cáo và
// phiếu bài tập (để tải về máy, mở bằng trình duyệt rồi in / lưu PDF).
// ============================================================================

import type { GradingResult } from "./gemini";
import { MATH_CSS, escHtml, renderMathHtml } from "./math";

export { escHtml };

export const TEACHER_NAME = "Phan Thị Ánh Vân";

export interface GradingMeta {
  studentName: string;
  subject: string;
  level: string;
  createdAt: string; // ISO string
}

export function fmtScore(n: number): string {
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtDateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Xếp loại suy từ điểm quy về thang 10. */
export function classify(total: number, max: number): string {
  if (max <= 0) return "—";
  const s10 = (total / max) * 10;
  if (s10 >= 9) return "XUẤT SẮC";
  if (s10 >= 8) return "GIỎI";
  if (s10 >= 7.5) return "KHÁ";
  if (s10 >= 5) return "TẠM ỔN";
  if (s10 >= 3.5) return "CẦN CỐ GẮNG";
  return "CẦN LUYỆN THÊM NHIỀU";
}

export const STATUS_LABELS: Record<string, string> = {
  correct: "Đúng",
  partial: "Thiếu ý",
  wrong: "Sai",
  missing: "Chưa làm",
};

export const ERROR_TYPE_LABELS: Record<string, string> = {
  knowledge: "Lỗi kiến thức",
  calculation: "Lỗi tính toán / kỹ năng",
  presentation: "Lỗi trình bày",
  reasoning: "Lỗi lập luận",
  language: "Lỗi diễn đạt / ngôn ngữ",
  other: "Lỗi khác",
};

/** Tên file an toàn từ tên học sinh. */
export function slugifyName(name: string): string {
  const base = (name || "hoc-sinh")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "hoc-sinh";
}

/** Tên file tải về dạng: "Tên học sinh - Lớp - Ngày chấm" (an toàn cho hệ thống file). */
export function formatReportFilenameBase(meta: GradingMeta): string {
  const d = new Date(meta.createdAt);
  const datePart = Number.isNaN(d.getTime())
    ? "ngay-cham"
    : [
        String(d.getDate()).padStart(2, "0"),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getFullYear()),
      ].join("-");
  const studentPart = meta.studentName.trim() || "Học sinh";
  const levelPart =
    meta.level.replace(/^(?:THCS|THPT)\s*[—–-]\s*/i, "").trim() ||
    meta.level.trim() ||
    "Lớp";
  return [studentPart, levelPart, datePart]
    .map((part) => part.replace(/[\\/:*?"<>|\r\n]+/g, "-").trim())
    .filter(Boolean)
    .join(" - ");
}

/** Tải một chuỗi văn bản xuống máy thành file. */
export function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/html;charset=utf-8",
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------------------
// CSS & HTML dùng chung cho bản xuất HTML độc lập và xuất PDF A4.
// ---------------------------------------------------------------------------

const REPORT_FONT_FAMILY =
  '"Poppins", "Lexend", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';

const REPORT_FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lexend:wght@400;500;600;700&family=Noto+Serif:ital,wght@0,400;0,600;0,700;1,400;1,600&family=Poppins:wght@400;500;600;700&display=swap" crossorigin="anonymous" />`;

/** Bỏ tiền tố "Bài 1.", "Bài tập 1:", "Câu 1:" nếu AI lỡ lặp lại ở đầu đề bài. */
export function stripExercisePrefix(text: string): string {
  let out = text.trim();
  for (let i = 0; i < 2; i++) {
    const next = out
      .replace(
        /^(?:\*{1,2}\s*)?(?:(?:bài(?:\s+tập)?|câu(?:\s+hỏi)?)(?:\s+số)?\s*\d+(?:\s*\([^)]*\))?\s*(?:[:.\-–—]\s*)?|bài\s+tập\s*[:.\-–—]\s*|\d+[.)]\s+)(?:\*{1,2}\s*)?/i,
        "",
      )
      .trim();
    if (!next || next === out) break;
    out = next;
  }
  return out;
}

const DOCUMENT_CSS = `
  * { box-sizing: border-box; }
  body { font-family: ${REPORT_FONT_FAMILY}; color: #2b2130; margin: 24px; background: #f8f2f5; }
  .page, .sheet { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #ecd4df; border-radius: 14px; overflow: hidden; }
  .sheet { margin-top: 20px; }
  .sheet:first-child { margin-top: 0; }
  .banner {
    background: linear-gradient(135deg, #fff5f9 0%, #fdf2f8 60%, #fffaf0 100%);
    border-top: 4px solid #be185d;
    border-bottom: 1px solid #f2d5e3;
    padding: 16px 26px 14px;
  }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 11.5px; letter-spacing: .05em; text-transform: uppercase; color: #7a6b76; font-weight: 700; }
  .teacher-pill { background: rgba(190, 24, 93, 0.1); color: #9d174d; padding: 3px 10px; border-radius: 999px; font-size: 11.5px; text-transform: none; letter-spacing: .01em; }
  h1 { text-align: center; font-size: 20px; margin: 10px 0 3px; letter-spacing: .02em; color: #9d174d; }
  .student { text-align: center; font-size: 13.5px; margin: 0; color: #6b5e68; }
  .student b { color: #2b2130; }
  .inner { padding: 18px 26px 22px; }
  .scorebox {
    display: flex; align-items: center; gap: 18px;
    background: linear-gradient(135deg, #fff9fc 0%, #ffffff 100%);
    border: 1.5px solid #f3c4d8; border-radius: 14px; padding: 13px 18px;
  }
  .score-ring { position: relative; width: 88px; height: 88px; flex: none; }
  .score-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
  .score-ring .score-num {
    position: absolute; inset: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center; line-height: 1.05;
  }
  .score-ring .score-num b { font-size: 22px; color: #9d174d; }
  .score-ring .score-num span { font-size: 10.5px; color: #7a6b76; font-weight: 600; }
  .rank {
    display: inline-block; background: linear-gradient(135deg, #eab308, #d97706); color: #fff;
    font-weight: 700; font-size: 11px; padding: 3px 11px; border-radius: 999px; letter-spacing: .06em;
  }
  .summary { font-size: 13.5px; line-height: 1.62; margin: 7px 0 0; color: #2b2130; }
  h2 { font-size: 14.5px; margin: 16px 0 7px; color: #9d174d; font-weight: 700; }
  .table-wrap { border: 1px solid #ecd4df; border-radius: 10px; overflow: hidden; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.56; }
  th, td { border-bottom: 1px solid #f1e3ea; padding: 7px 9px; vertical-align: top; text-align: left; }
  th { background: linear-gradient(90deg, #9d174d, #be185d); color: #fff; font-weight: 600; font-size: 12.5px; border-bottom: none; }
  tbody tr:nth-child(even) { background: #fffbfd; }
  tbody tr:last-child td { border-bottom: none; }
  td.idx-col, th.idx-col { width: 34px; text-align: center; font-weight: 600; color: #7a6b76; }
  th.idx-col { color: rgba(255, 255, 255, 0.9); }
  td.pts, th.pts { text-align: center; white-space: nowrap; width: 84px; font-weight: 700; }
  td.pts-good { color: #15803d; }
  td.pts-partial { color: #b45309; }
  td.pts-bad { color: #b91c1c; }
  .chip { display: inline-block; font-size: 10.5px; font-weight: 700; border-radius: 999px; padding: 1px 7px; margin-top: 3px; }
  .chip-correct { background: #dcfce7; color: #15803d; }
  .chip-partial { background: #fef3c7; color: #b45309; }
  .chip-wrong { background: #fee2e2; color: #b91c1c; }
  .chip-missing { background: #f3eff2; color: #7a6b76; }
  .callout { margin-top: 12px; border-radius: 10px; padding: 10px 14px; border: 1px solid #ecd9e2; }
  .callout h2 { margin: 0 0 6px; font-size: 14px; }
  .callout-good { background: #f4fbf7; border-color: #cbead8; border-left: 4px solid #15803d; }
  .callout-good h2 { color: #166534; }
  .callout-warn { background: #fff8f8; border-color: #f5d2d2; border-left: 4px solid #dc2626; }
  .callout-warn h2 { color: #991b1b; }
  .callout-goal { background: #fffcf3; border-color: #f1dfb0; border-left: 4px solid #d97706; }
  .callout-goal h2 { color: #92400e; }
  .callout-feedback {
    margin-top: 12px; border-radius: 12px; padding: 12px 15px;
    background: linear-gradient(135deg, #fdf2f8 0%, #fffafb 100%);
    border: 1.5px solid #f2c6da;
  }
  .callout-feedback h2 { margin: 0 0 5px; font-size: 14px; color: #9d174d; }
  ul { margin: 0; padding-left: 18px; font-size: 13.5px; line-height: 1.62; }
  li { margin-bottom: 5px; }
  li:last-child { margin-bottom: 0; }
  p.body { font-size: 13.5px; line-height: 1.65; margin: 0; text-align: justify; }
  .sign { margin: 6px 0 0; text-align: right; font-size: 12.5px; font-weight: 600; color: #9d174d; }
  .err b { color: #b91c1c; }
  .err-fix { color: #166534; font-weight: 500; }
  .sheet .info { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; margin-top: 4px; color: #6b5e68; }
  .sheet .info b { color: #2b2130; }
  .exercise-note { background: #fdf2f8; border: 1px solid #f2d5e3; border-radius: 9px; padding: 8px 12px; font-size: 13px; margin: 0 0 12px; }
  .sheet .ex { margin-top: 12px; font-size: 13.8px; line-height: 1.65; border: 1px solid #f0dde6; border-radius: 10px; padding: 10px 14px; }
  .sheet .ex p { margin: 0; }
  .sheet .ex-num { display: inline-block; background: #be185d; color: #fff; font-size: 11.5px; font-weight: 700; padding: 1px 8px; border-radius: 999px; margin-right: 6px; }
  .sheet .lines { margin-top: 6px; }
  .sheet .lines div { border-bottom: 1px dotted #cbb7c2; height: 24px; }
  .sheet .answers { margin-top: 16px; border: 1.5px dashed #be185d; border-radius: 10px; background: #fff9fc; padding: 10px 14px; font-size: 13px; line-height: 1.62; }
  .sheet .answers h2 { font-size: 14px; margin: 0 0 6px; color: #9d174d; }
  .sheet .answers p { margin: 4px 0; }
  .page-break { break-before: page; page-break-before: always; }
  .pdf-root { width: 740px; background: #fff; color: #2b2130; font-family: ${REPORT_FONT_FAMILY}; }
  .pdf-root .page, .pdf-root .sheet { max-width: none; margin: 0; border-radius: 10px; background: #fff; }
  .pdf-root .inner { padding: 14px 18px 16px; }
  @page {
    size: A4;
    margin: 14mm 12mm 15mm 12mm;
    @top-left { content: none; }
    @top-center { content: none; }
    @top-right { content: none; }
    @bottom-left { content: none; }
    @bottom-center {
      content: "Trang " counter(page) " / " counter(pages);
      font-family: ${REPORT_FONT_FAMILY};
      font-size: 10pt;
      color: #6b7280;
    }
    @bottom-right { content: none; }
  }
  @media print {
    body { background: #fff; margin: 0; }
    .page, .sheet { max-width: none; margin: 0; border-radius: 0; border: none; }
    .inner { padding: 12px 2px 4px; }
  }
  ${MATH_CSS}
`;

function scoreToneClass(score: number, maxScore: number): string {
  if (maxScore > 0 && score >= maxScore) return "pts-good";
  if (score > 0) return "pts-partial";
  return "pts-bad";
}

function buildReportSectionHtml(meta: GradingMeta, r: GradingResult): string {
  const rank = classify(r.totalScore, r.maxScore);
  const pct = r.maxScore > 0 ? Math.min(1, Math.max(0, r.totalScore / r.maxScore)) : 0;
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const dashOffset = (circ * (1 - pct)).toFixed(2);
  const useRubric = r.rubricAssessment.length > 0;

  const rows = useRubric
    ? r.rubricAssessment
        .map(
          (c, idx) => `<tr>
              <td class="idx-col">${idx + 1}</td>
              <td>${renderMathHtml(c.criterion)}</td>
              <td>${renderMathHtml(c.comment)}</td>
              <td class="pts ${scoreToneClass(c.score, c.maxScore)}">${fmtScore(c.score)} / ${fmtScore(c.maxScore)}</td>
            </tr>`,
        )
        .join("")
    : r.steps
        .map(
          (s, idx) => `<tr>
              <td class="idx-col">${idx + 1}</td>
              <td>${renderMathHtml(s.content)}<br/><span class="chip chip-${escHtml(s.status)}">${escHtml(STATUS_LABELS[s.status] ?? s.status)}</span></td>
              <td>${renderMathHtml(s.comment)}</td>
              <td class="pts ${scoreToneClass(s.score, s.maxScore)}">${fmtScore(s.score)} / ${fmtScore(s.maxScore)}</td>
            </tr>`,
        )
        .join("");

  const strengths = r.strengths.map((s) => `<li>${renderMathHtml(s)}</li>`).join("");
  const errors = r.errors
    .map(
      (e) =>
        `<li class="err"><b>${escHtml(ERROR_TYPE_LABELS[e.type] ?? "Lỗi")}:</b> ${renderMathHtml(e.description)}<br/><span class="err-fix">→ Cách sửa: ${renderMathHtml(e.fix)}</span></li>`,
    )
    .join("");
  const goals = r.goals.map((g) => `<li>${renderMathHtml(g)}</li>`).join("");

  return `<div class="page">
  <div class="banner">
    <div class="top"><span>${escHtml(meta.subject)} · ${escHtml(meta.level)}</span><span class="teacher-pill">Giáo viên: ${TEACHER_NAME}</span></div>
    <h1>BÁO CÁO KẾT QUẢ BÀI LÀM</h1>
    <p class="student">Học sinh: <b>${escHtml(meta.studentName || "—")}</b> · Ngày chấm: ${fmtDateOnly(meta.createdAt)}</p>
  </div>
  <div class="inner">
    <div class="scorebox">
      <div class="score-ring">
        <svg viewBox="0 0 92 92">
          <circle cx="46" cy="46" r="${radius}" fill="none" stroke="#f3d7e3" stroke-width="8" />
          <circle cx="46" cy="46" r="${radius}" fill="none" stroke="#be185d" stroke-width="8" stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dashOffset}" />
        </svg>
        <div class="score-num"><b>${fmtScore(r.totalScore)}</b><span>/ ${fmtScore(r.maxScore)} điểm</span></div>
      </div>
      <div>
        <span class="rank">XẾP LOẠI: ${rank}</span>
        <p class="summary">${renderMathHtml(r.summary)}</p>
      </div>
    </div>
    <h2>Bảng điểm chi tiết</h2>
    <div class="table-wrap">
      <table><thead><tr><th class="idx-col">#</th><th>${useRubric ? "Tiêu chí" : "Ý / bước làm"}</th><th>Nhận xét</th><th class="pts">Điểm</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>
    ${strengths ? `<div class="callout callout-good"><h2>⭐ Điểm sáng</h2><ul>${strengths}</ul></div>` : ""}
    ${errors ? `<div class="callout callout-warn"><h2>🔧 Cần luyện thêm</h2><ul>${errors}</ul></div>` : ""}
    ${goals ? `<div class="callout callout-goal"><h2>🎯 Mục tiêu tuần tới</h2><ul>${goals}</ul></div>` : ""}
    <div class="callout-feedback">
      <h2>💬 Nhận xét của cô</h2>
      <p class="body">${renderMathHtml(r.feedback)}</p>
      <p class="sign">— Cô ${TEACHER_NAME}</p>
    </div>
  </div>
</div>`;
}

function buildExerciseSectionHtml(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers: boolean,
  withPageBreak = false,
): string {
  const exercises = r.exercises
    .map(
      (ex, i) => `<div class="ex">
        <p><span class="ex-num">Bài ${i + 1}</span>${renderMathHtml(stripExercisePrefix(ex.question))}</p>
        <div class="lines"><div></div><div></div><div></div><div></div></div>
      </div>`,
    )
    .join("");
  const answers =
    includeAnswers && r.exercises.length > 0
      ? `<div class="answers"><h2>Đáp án / gợi ý (phần của giáo viên)</h2>${r.exercises
          .map(
            (ex, i) =>
              `<p><b>Bài ${i + 1}:</b> ${renderMathHtml(stripExercisePrefix(ex.answer))}</p>`,
          )
          .join("")}</div>`
      : "";

  return `<div class="sheet${withPageBreak ? " page-break" : ""}">
  <div class="banner">
    <div class="top"><span>${escHtml(meta.subject)} · ${escHtml(meta.level)}</span><span class="teacher-pill">Giáo viên: ${TEACHER_NAME}</span></div>
    <h1>PHIẾU BÀI TẬP LUYỆN THÊM</h1>
    <div class="info"><span>Họ tên: <b>${escHtml(meta.studentName || "..............................")}</b></span><span>Ngày: ${fmtDateOnly(meta.createdAt)}</span></div>
  </div>
  <div class="inner">
    <p class="exercise-note">Con làm các bài dưới đây để khắc phục đúng những lỗi trong bài vừa chấm, trình bày cẩn thận vào phần dòng chấm nhé.</p>
    ${exercises}
    ${answers}
  </div>
</div>`;
}

export function reportPrintSections(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers = false,
): { css: string; sections: string[] } {
  const sections = [buildReportSectionHtml(meta, r)];
  if (r.exercises.length > 0) {
    sections.push(buildExerciseSectionHtml(meta, r, includeAnswers, false));
  }
  return { css: DOCUMENT_CSS, sections };
}

export function exercisePrintSections(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers: boolean,
): { css: string; sections: string[] } {
  return {
    css: DOCUMENT_CSS,
    sections: [buildExerciseSectionHtml(meta, r, includeAnswers, false)],
  };
}

export function reportHtml(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers = false,
): string {
  const reportSection = buildReportSectionHtml(meta, r);
  const exerciseSection =
    r.exercises.length > 0
      ? buildExerciseSectionHtml(meta, r, includeAnswers, true)
      : "";

  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"/>
<title>Báo cáo kết quả bài làm — ${escHtml(meta.studentName || "Học sinh")}</title>
${REPORT_FONT_LINKS}
<style>${DOCUMENT_CSS}</style></head>
<body>${reportSection}
${exerciseSection}
</body></html>`;
}

export function exerciseSheetHtml(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers: boolean,
): string {
  const section = buildExerciseSectionHtml(meta, r, includeAnswers, false);
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"/>
<title>Phiếu bài tập luyện thêm — ${escHtml(meta.studentName || "Học sinh")}</title>
${REPORT_FONT_LINKS}
<style>${DOCUMENT_CSS}</style></head>
<body>${section}</body></html>`;
}
