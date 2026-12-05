// ============================================================================
// report.ts — Hằng số dùng chung + dựng file HTML độc lập của báo cáo và
// phiếu bài tập (để tải về máy, mở bằng trình duyệt rồi in / lưu PDF).
// ============================================================================

import type { GradingResult } from "./gemini";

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

export function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escMultiline(s: string): string {
  return escHtml(s).replace(/\n/g, "<br/>");
}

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
// HTML độc lập của BÁO CÁO — gọn, hướng tới vừa 1 trang A4 khi in.
// ---------------------------------------------------------------------------

const REPORT_CSS = `
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Times, serif; color: #1f2430; margin: 24px; background: #f4f4f4; }
  .page { max-width: 760px; margin: 0 auto; background: #fff; padding: 28px 32px; border-radius: 8px; }
  .top { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; letter-spacing: .04em; text-transform: uppercase; color: #6b7280; }
  h1 { text-align: center; font-size: 21px; margin: 10px 0 2px; letter-spacing: .02em; }
  .student { text-align: center; font-size: 15px; margin: 2px 0 14px; }
  .scorebox { display: flex; align-items: center; gap: 18px; border: 1.5px solid #be185d; border-radius: 12px; padding: 12px 18px; }
  .score { font-size: 34px; font-weight: 700; color: #be185d; white-space: nowrap; }
  .score small { font-size: 17px; color: #6b7280; }
  .rank { display: inline-block; background: #d9a521; color: #231a02; font-weight: 700; font-size: 11.5px; padding: 3px 10px; border-radius: 999px; letter-spacing: .05em; }
  .summary { font-size: 14.5px; line-height: 1.45; margin: 0; }
  h2 { font-size: 15.5px; margin: 16px 0 6px; color: #9d174d; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th, td { border: 1px solid #d8d8d8; padding: 5px 8px; vertical-align: top; text-align: left; }
  th { background: #fdf2f8; }
  td.pts, th.pts { text-align: center; white-space: nowrap; width: 86px; }
  ul { margin: 4px 0 0; padding-left: 20px; font-size: 14px; line-height: 1.45; }
  p.body { font-size: 14.5px; line-height: 1.5; margin: 4px 0 0; text-align: justify; }
  .err b { color: #b91c1c; }
  @page { size: A4; margin: 12mm; }
  @media print { body { background: #fff; margin: 0; } .page { max-width: none; padding: 0; border-radius: 0; } }
`;

export function reportHtml(meta: GradingMeta, r: GradingResult): string {
  const rank = classify(r.totalScore, r.maxScore);
  const rows =
    r.rubricAssessment.length > 0
      ? r.rubricAssessment
          .map(
            (c) => `<tr>
              <td>${escHtml(c.criterion)}</td>
              <td>${escMultiline(c.comment)}</td>
              <td class="pts"><b>${fmtScore(c.score)}</b> / ${fmtScore(c.maxScore)}</td>
            </tr>`,
          )
          .join("")
      : r.steps
          .map(
            (s) => `<tr>
              <td>${escHtml(s.content)}<br/><i>(${escHtml(STATUS_LABELS[s.status] ?? s.status)})</i></td>
              <td>${escMultiline(s.comment)}</td>
              <td class="pts"><b>${fmtScore(s.score)}</b> / ${fmtScore(s.maxScore)}</td>
            </tr>`,
          )
          .join("");
  const strengths = r.strengths.map((s) => `<li>${escHtml(s)}</li>`).join("");
  const errors = r.errors
    .map(
      (e) =>
        `<li class="err"><b>${escHtml(ERROR_TYPE_LABELS[e.type] ?? "Lỗi")}:</b> ${escHtml(e.description)}<br/>→ Cách sửa: ${escHtml(e.fix)}</li>`,
    )
    .join("");
  const goals = r.goals.map((g) => `<li>${escHtml(g)}</li>`).join("");
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"/>
<title>Báo cáo kết quả bài làm — ${escHtml(meta.studentName || "Học sinh")}</title>
<style>${REPORT_CSS}</style></head>
<body><div class="page">
  <div class="top"><span>${escHtml(meta.subject)} · ${escHtml(meta.level)}</span><span>Giáo viên: ${TEACHER_NAME}</span></div>
  <h1>BÁO CÁO KẾT QUẢ BÀI LÀM</h1>
  <p class="student">Học sinh: <b>${escHtml(meta.studentName || "—")}</b> · Ngày chấm: ${fmtDateOnly(meta.createdAt)}</p>
  <div class="scorebox">
    <div class="score">${fmtScore(r.totalScore)}<small>/${fmtScore(r.maxScore)}</small></div>
    <div>
      <span class="rank">XẾP LOẠI: ${rank}</span>
      <p class="summary">${escHtml(r.summary)}</p>
    </div>
  </div>
  <h2>Bảng điểm chi tiết</h2>
  <table><thead><tr><th>Ý / Tiêu chí</th><th>Nhận xét</th><th class="pts">Điểm</th></tr></thead>
  <tbody>${rows}</tbody></table>
  ${strengths ? `<h2>Điểm sáng</h2><ul>${strengths}</ul>` : ""}
  ${errors ? `<h2>Cần luyện thêm</h2><ul>${errors}</ul>` : ""}
  ${goals ? `<h2>Mục tiêu tuần tới</h2><ul>${goals}</ul>` : ""}
  <h2>Nhận xét của cô</h2>
  <p class="body">${escMultiline(r.feedback)}</p>
</div></body></html>`;
}

// ---------------------------------------------------------------------------
// HTML độc lập của PHIẾU BÀI TẬP LUYỆN THÊM — mỗi học sinh một phiếu A4,
// có dòng chấm để học sinh viết bài làm.
// ---------------------------------------------------------------------------

const EXERCISE_CSS = `
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Times, serif; color: #1f2430; margin: 24px; background: #f4f4f4; }
  .sheet { max-width: 760px; margin: 0 auto 20px; background: #fff; padding: 28px 32px; border-radius: 8px; }
  .top { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; letter-spacing: .04em; text-transform: uppercase; color: #6b7280; }
  h1 { text-align: center; font-size: 20px; margin: 10px 0 4px; }
  .info { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; margin-bottom: 10px; }
  .ex { margin-top: 14px; font-size: 14.5px; line-height: 1.5; }
  .ex b { color: #9d174d; }
  .lines { margin-top: 6px; }
  .lines div { border-bottom: 1px dotted #b9b9b9; height: 26px; }
  .answers { margin-top: 18px; border-top: 1.5px dashed #be185d; padding-top: 10px; font-size: 13.5px; line-height: 1.5; }
  .answers h2 { font-size: 15px; margin: 0 0 6px; color: #9d174d; }
  @page { size: A4; margin: 12mm; }
  @media print { body { background: #fff; margin: 0; } .sheet { max-width: none; margin-bottom: 0; padding: 0; border-radius: 0; page-break-after: always; } .sheet:last-child { page-break-after: auto; } }
`;

export function exerciseSheetHtml(
  meta: GradingMeta,
  r: GradingResult,
  includeAnswers: boolean,
): string {
  const exercises = r.exercises
    .map(
      (ex, i) => `<div class="ex">
        <p><b>Bài ${i + 1}.</b> ${escMultiline(ex.question)}</p>
        <div class="lines"><div></div><div></div><div></div><div></div></div>
      </div>`,
    )
    .join("");
  const answers = includeAnswers
    ? `<div class="answers"><h2>Đáp án / gợi ý (phần của giáo viên)</h2>${r.exercises
        .map(
          (ex, i) =>
            `<p><b>Bài ${i + 1}:</b> ${escMultiline(ex.answer)}</p>`,
        )
        .join("")}</div>`
    : "";
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"/>
<title>Phiếu bài tập luyện thêm — ${escHtml(meta.studentName || "Học sinh")}</title>
<style>${EXERCISE_CSS}</style></head>
<body><div class="sheet">
  <div class="top"><span>${escHtml(meta.subject)} · ${escHtml(meta.level)}</span><span>Giáo viên: ${TEACHER_NAME}</span></div>
  <h1>PHIẾU BÀI TẬP LUYỆN THÊM</h1>
  <div class="info"><span>Họ tên: <b>${escHtml(meta.studentName || "..............................")}</b></span><span>Ngày: ${fmtDateOnly(meta.createdAt)}</span></div>
  <p style="font-size:14px;margin:0">Con làm các bài dưới đây để khắc phục đúng những lỗi trong bài vừa chấm, trình bày cẩn thận vào phần dòng chấm nhé.</p>
  ${exercises}
  ${answers}
</div></body></html>`;
}
