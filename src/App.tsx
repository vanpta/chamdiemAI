// ============================================================================
// App.tsx — Giao diện app "Chấm điểm tự luận tự động — Cô Ánh Vân".
//
// Luồng chính: nhập thông tin + đề bài + biểu điểm (nếu có) + ảnh bài làm
// → Gemini chấm (src/gemini.ts) → báo cáo gọn + phiếu bài tập riêng
// → in / tải HTML, lưu vào Lịch sử (localStorage trên trình duyệt).
// Phiếu chấm KHÔNG có phần nhận xét / tin nhắn gửi phụ huynh (đã bỏ hẳn).
// ============================================================================

import { useEffect, useRef, useState } from "react";
import { ImageEditorModal } from "./ImageEditorModal";
import { MathText } from "./MathText";
import { gradeSubmission, type GradingResult } from "./gemini";
import { exportReportPdf } from "./pdf";
import {
  ERROR_TYPE_LABELS,
  STATUS_LABELS,
  TEACHER_NAME,
  classify,
  downloadTextFile,
  escHtml,
  exercisePrintSections,
  fmtDate,
  fmtDateOnly,
  fmtScore,
  formatReportFilenameBase,
  reportHtml,
  reportPrintSections,
  stripExercisePrefix,
  type GradingMeta,
} from "./report";

// ---------------------------------------------------------------------------
// Hằng số form
// ---------------------------------------------------------------------------

const SUBJECTS = [
  "Toán",
  "Ngữ văn",
  "Tiếng Anh",
  "Vật lí",
  "Hóa học",
  "Sinh học",
  "Lịch sử",
  "Địa lí",
  "Giáo dục công dân",
  "Tin học",
  "Khoa học tự nhiên",
  "Môn khác (tự luận chung)",
];

const LEVELS = [
  "Tiểu học",
  "THCS — Lớp 6",
  "THCS — Lớp 7",
  "THCS — Lớp 8",
  "THCS — Lớp 9",
  "THPT — Lớp 10",
  "THPT — Lớp 11",
  "THPT — Lớp 12",
  "Cấp học khác",
];

const MAX_QUESTION_IMAGES = 3;
const MAX_ANSWER_IMAGES = 6;
const HISTORY_KEY = "cham-diem-tu-luan-lich-su-v1";

/** Lệnh mẫu sẵn cho ô "Lệnh AI tùy chỉnh" — bám đúng chuẩn chấm của cô. */
function defaultPrompt(subject: string, level: string): string {
  return `Đóng vai một giáo viên ${subject} (${level}) giàu kinh nghiệm, chấm bài nghiêm túc, công tâm và thấu hiểu học sinh. Hãy đọc kỹ các ảnh bài làm tự luận của học sinh và chấm theo thang điểm 10. Mọi nhận xét viết NGẮN GỌN nhưng ĐỦ Ý: đi thẳng vào điểm chính, không lặp lại cùng một ý ở nhiều mục, nhưng vẫn đủ điểm mạnh, lỗi chính kèm dẫn chứng và hướng khắc phục:
1. Chấm từng ý: với mỗi ý / bước / luận điểm trong bài làm, ghi nội dung ý, trạng thái đúng – thiếu – sai – chưa làm, điểm đạt được trên điểm tối đa của ý đó và nhận xét đúng 1 câu ngắn, cụ thể, có dẫn chứng trích từ bài làm.
2. Bắt mạch lỗi sai: chỉ ra tối đa 3 lỗi chính thuộc nhóm kiến thức, tính toán – kỹ năng, trình bày, lập luận hoặc diễn đạt (tùy môn); mỗi lỗi mô tả 1 câu kèm dẫn chứng trích nguyên văn từ bài làm, ghi số lần lặp lại nếu lỗi lặp nhiều lần, và cách sửa đúng trong 1 câu ngắn.
3. Nêu 2–3 điểm sáng thật sự có trong bài làm, mỗi điểm 1 dòng ngắn, cụ thể.
4. Viết nhận xét gửi học sinh 3–4 câu ngắn gọn đủ ý, xưng hô "cô – em": làm tốt ở đâu, lỗi chính ở đâu, cần sửa thế nào, kèm một lời động viên ngắn. Không lặp lại nội dung bảng điểm chi tiết.
5. Đề ra 2–3 mục tiêu ngắn cho tuần tới, mỗi mục 1 dòng, bám đúng lỗi vừa mắc.
6. Sinh 2–3 bài tập khắc phục riêng cho học sinh này, tương tự nhưng nhắm đúng vào lỗi vừa mắc, kèm đáp án hoặc gợi ý chấm ngắn gọn.`;
}

// ---------------------------------------------------------------------------
// Kiểu dữ liệu nội bộ
// ---------------------------------------------------------------------------

interface PendingImage {
  id: string;
  dataBase64: string;
  mimeType: string;
  originalDataBase64?: string;
  originalMimeType?: string;
  edited?: boolean;
}

interface HistoryEntry {
  id: string;
  createdAt: string;
  studentName: string;
  subject: string;
  level: string;
  questionText: string;
  rubric: string;
  gradingSeconds: number | null;
  result: GradingResult;
  /** Nhãn đợt khi phiếu được chấm bằng chế độ "Chấm hàng loạt". */
  batchLabel?: string;
}

/** Một học sinh trong hàng chờ chấm hàng loạt. */
interface BatchItem {
  id: string;
  name: string;
  images: PendingImage[];
  status: "pending" | "grading" | "done" | "error";
  errorMsg?: string;
  scoreText?: string;
  entryId?: string;
  batchLabel?: string;
}

function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistoryEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // localStorage đầy hoặc bị chặn: lịch sử chỉ là tiện ích, không chặn chấm.
  }
}

// ---------------------------------------------------------------------------
// Đồng bộ lịch sử lên mây (Vercel Blob qua /api/history): đổi máy / đổi trình
// duyệt vẫn thấy phiếu cũ. Mọi lỗi mạng đều nuốt im lặng — localStorage vẫn
// là bản đệm tại máy, đồng bộ hỏng không bao giờ chặn chấm hay làm mất phiếu.
// ---------------------------------------------------------------------------

async function cloudFetchHistory(): Promise<HistoryEntry[] | null> {
  try {
    const resp = await fetch("/api/history");
    if (!resp.ok) return null;
    const data = (await resp.json()) as { entries?: unknown };
    if (!Array.isArray(data.entries)) return null;
    return data.entries.filter(
      (e): e is HistoryEntry =>
        !!e &&
        typeof e === "object" &&
        typeof (e as HistoryEntry).id === "string" &&
        typeof (e as HistoryEntry).createdAt === "string",
    );
  } catch {
    return null;
  }
}

async function cloudSaveEntry(entry: HistoryEntry): Promise<void> {
  try {
    await fetch("/api/history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
  } catch {
    // Bỏ qua: phiếu vẫn còn trong localStorage của máy này.
  }
}

async function cloudDeleteEntry(id: string): Promise<void> {
  try {
    await fetch(`/api/history?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  } catch {
    // Bỏ qua: xoá trên mây hỏng không chặn thao tác tại máy.
  }
}

function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Xử lý ảnh phía trình duyệt: nén trước khi gửi cho Gemini (cạnh dài tối đa
// 1600px, JPEG chất lượng 0.8) để chấm nhanh và tốn ít hạn mức; xoay ảnh.
// ---------------------------------------------------------------------------

function fileToBase64Fallback(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({
        dataBase64: url.slice(url.indexOf(",") + 1),
        mimeType: file.type || "image/jpeg",
      });
    };
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

async function processFile(
  file: File,
): Promise<{ dataBase64: string; mimeType: string } | { error: string }> {
  try {
    const bmp = await createImageBitmap(file);
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("canvas unavailable");
    cx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    return {
      dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1),
      mimeType: "image/jpeg",
    };
  } catch {
    if (file.type === "image/jpeg" || file.type === "image/png") {
      return fileToBase64Fallback(file);
    }
    return {
      error: `Ảnh "${file.name}" chưa đọc được (định dạng lạ). Cô chụp lại hoặc lưu ảnh dưới dạng JPEG/PNG nhé.`,
    };
  }
}

async function rotateImage(
  img: PendingImage,
  dir: 1 | -1,
): Promise<PendingImage> {
  const el = new Image();
  el.src = `data:${img.mimeType};base64,${img.dataBase64}`;
  await el.decode();
  const canvas = document.createElement("canvas");
  canvas.width = el.naturalHeight;
  canvas.height = el.naturalWidth;
  const cx = canvas.getContext("2d");
  if (!cx) return img;
  cx.translate(canvas.width / 2, canvas.height / 2);
  cx.rotate((dir * Math.PI) / 2);
  cx.drawImage(el, -el.naturalWidth / 2, -el.naturalHeight / 2);
  const mime = img.mimeType === "image/png" ? "image/png" : "image/jpeg";
  const dataUrl = canvas.toDataURL(mime, 0.88);
  return {
    ...img,
    dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1),
    mimeType: mime,
    originalDataBase64: img.originalDataBase64 ?? img.dataBase64,
    originalMimeType: img.originalMimeType ?? img.mimeType,
  };
}

// ---------------------------------------------------------------------------
// Khối chọn ảnh dùng chung (đề bài / bài làm): xem trước, sửa ảnh, xoay, xoá.
// ---------------------------------------------------------------------------

function ImagePicker(props: {
  title: string;
  hint: string;
  images: PendingImage[];
  max: number;
  onAdd: (files: FileList | null) => void;
  onEdit: (img: PendingImage) => void;
  onRotate: (id: string, dir: 1 | -1) => void;
  onRemove: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { images, max } = props;
  return (
    <div className="field">
      <label>
        {props.title}{" "}
        <span className="hint">
          ({images.length}/{max} ảnh — {props.hint})
        </span>
      </label>
      <button
        type="button"
        className="add-img"
        disabled={images.length >= max}
        onClick={() => inputRef.current?.click()}
      >
        📷 Thêm ảnh (chụp hoặc chọn từ máy)
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          props.onAdd(e.target.files);
          e.target.value = "";
        }}
      />
      {images.length > 0 && (
        <div className="img-grid">
          {images.map((img, i) => (
            <div className="img-cell" key={img.id}>
              <span className="idx">{i + 1}</span>
              {img.edited && <span className="edited-badge">Đã chỉnh</span>}
              <button
                type="button"
                className="img-thumb-btn"
                title="Bấm để cắt / làm rõ chữ trước khi chấm"
                aria-label={`Chỉnh sửa ảnh ${i + 1}`}
                onClick={() => props.onEdit(img)}
              >
                <img
                  src={`data:${img.mimeType};base64,${img.dataBase64}`}
                  alt={`Ảnh ${i + 1}`}
                />
              </button>
              <div className="img-actions">
                <button
                  type="button"
                  className="img-edit-btn"
                  title="Cắt vùng chính / làm rõ chữ / che phần thừa"
                  aria-label={`Sửa ảnh ${i + 1}`}
                  onClick={() => props.onEdit(img)}
                >
                  ✏️ Sửa
                </button>
                <button
                  type="button"
                  title="Xoay trái"
                  aria-label={`Xoay trái ảnh ${i + 1}`}
                  onClick={() => props.onRotate(img.id, -1)}
                >
                  ⟲
                </button>
                <button
                  type="button"
                  title="Xoay phải"
                  aria-label={`Xoay phải ảnh ${i + 1}`}
                  onClick={() => props.onRotate(img.id, 1)}
                >
                  ⟳
                </button>
                <button
                  type="button"
                  title="Xoá ảnh"
                  aria-label={`Xoá ảnh ${i + 1}`}
                  onClick={() => props.onRemove(img.id)}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Báo cáo kết quả — bản GỌN: header, vòng điểm + xếp loại, bảng điểm chi
// tiết, điểm sáng, cần luyện thêm, mục tiêu tuần tới, nhận xét học sinh.
// (Không có bất kỳ phần nào gửi phụ huynh.)
// ---------------------------------------------------------------------------

function scoreToneClass(score: number, maxScore: number): string {
  if (maxScore > 0 && score >= maxScore) return "pts-good";
  if (score > 0) return "pts-partial";
  return "pts-bad";
}

function ScoreCircle({ total, max }: { total: number; max: number }) {
  const pct = max > 0 ? Math.min(1, Math.max(0, total / max)) : 0;
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <div className="score-circle" aria-label={`Điểm ${fmtScore(total)} trên ${fmtScore(max)}`}>
      <svg viewBox="0 0 104 104">
        <defs>
          <linearGradient id="scoreRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#9d174d" />
            <stop offset="100%" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <circle cx="52" cy="52" r={R} fill="none" stroke="#f3d7e3" strokeWidth="9" />
        <circle
          cx="52"
          cy="52"
          r={R}
          fill="none"
          stroke="url(#scoreRingGrad)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - pct)}
        />
      </svg>
      <div className="score-num">
        <b>{fmtScore(total)}</b>
        <span>/ {fmtScore(max)} điểm</span>
      </div>
    </div>
  );
}

function ReportView({ entry }: { entry: HistoryEntry }) {
  const r = entry.result;
  const rank = classify(r.totalScore, r.maxScore);
  const useRubric = r.rubricAssessment.length > 0;
  return (
    <article className="card report">
      <div className="report-banner">
        <div className="report-head">
          <span>
            {entry.subject} · {entry.level}
          </span>
          <span className="teacher-pill">
            Giáo viên: <b>{TEACHER_NAME}</b>
          </span>
        </div>
        <h2 className="report-title">BÁO CÁO KẾT QUẢ BÀI LÀM</h2>
        <p className="report-student">
          Học sinh: <b>{entry.studentName || "—"}</b> · Ngày chấm:{" "}
          {fmtDateOnly(entry.createdAt)}
        </p>
      </div>

      <div className="report-body">
        <div className="score-row">
          <ScoreCircle total={r.totalScore} max={r.maxScore} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <span className="rank-chip">XẾP LOẠI: {rank}</span>
            <p className="summary-text">
              <MathText text={r.summary} />
            </p>
          </div>
        </div>

        <h3 className="sec">📋 Bảng điểm chi tiết</h3>
        <div className="table-wrap">
          <table className="detail">
            <thead>
              <tr>
                <th className="idx-col">#</th>
                <th>{useRubric ? "Tiêu chí" : "Ý / bước làm"}</th>
                <th>Nhận xét</th>
                <th className="pts">Điểm</th>
              </tr>
            </thead>
            <tbody>
              {useRubric
                ? r.rubricAssessment.map((c, i) => (
                    <tr key={i}>
                      <td className="idx-col">{i + 1}</td>
                      <td>
                        <MathText text={c.criterion} />
                      </td>
                      <td>
                        <MathText text={c.comment} />
                      </td>
                      <td className={`pts ${scoreToneClass(c.score, c.maxScore)}`}>
                        {fmtScore(c.score)} / {fmtScore(c.maxScore)}
                      </td>
                    </tr>
                  ))
                : r.steps.map((s, i) => (
                    <tr key={i}>
                      <td className="idx-col">{i + 1}</td>
                      <td>
                        <MathText text={s.content} />
                        <br />
                        <span className={`status-chip status-${s.status}`}>
                          {STATUS_LABELS[s.status] ?? s.status}
                        </span>
                      </td>
                      <td>
                        <MathText text={s.comment} />
                      </td>
                      <td className={`pts ${scoreToneClass(s.score, s.maxScore)}`}>
                        {fmtScore(s.score)} / {fmtScore(s.maxScore)}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>

        {r.strengths.length > 0 && (
          <div className="callout callout-good">
            <h3 className="sec">⭐ Điểm sáng</h3>
            <ul className="plain-list">
              {r.strengths.map((s, i) => (
                <li key={i}>
                  <MathText text={s} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {r.errors.length > 0 && (
          <div className="callout callout-warn">
            <h3 className="sec">🔧 Cần luyện thêm</h3>
            <ul className="plain-list">
              {r.errors.map((e, i) => (
                <li key={i}>
                  <span className="err-type">
                    {ERROR_TYPE_LABELS[e.type] ?? "Lỗi"}:
                  </span>{" "}
                  <MathText text={e.description} />
                  <br />
                  <span className="err-fix">
                    → Cách sửa: <MathText text={e.fix} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {r.goals.length > 0 && (
          <div className="callout callout-goal">
            <h3 className="sec">🎯 Mục tiêu tuần tới</h3>
            <ul className="plain-list">
              {r.goals.map((g, i) => (
                <li key={i}>
                  <MathText text={g} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="callout-feedback">
          <h3 className="sec">💬 Nhận xét cho học sinh</h3>
          <p className="feedback-text">
            <MathText text={r.feedback} />
          </p>
          <p className="feedback-sign">— Cô {TEACHER_NAME}</p>
        </div>

        {r.transcription.trim() && (
          <details className="transcript screen-only">
            <summary>Xem nội dung bài làm đã chép lại</summary>
            <pre>
              <MathText text={r.transcription} />
            </pre>
          </details>
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Phiếu bài tập riêng — xem trước trên màn hình / dùng cho vùng in.
// ---------------------------------------------------------------------------

function ExerciseView({
  entry,
  includeAnswers,
}: {
  entry: HistoryEntry;
  includeAnswers: boolean;
}) {
  const r = entry.result;
  return (
    <article className="card exercise-view">
      <div className="report-banner">
        <div className="report-head">
          <span>
            {entry.subject} · {entry.level}
          </span>
          <span className="teacher-pill">
            Giáo viên: <b>{TEACHER_NAME}</b>
          </span>
        </div>
        <h2 className="report-title">PHIẾU BÀI TẬP LUYỆN THÊM</h2>
        <p className="report-student">
          Học sinh: <b>{entry.studentName || ".............................."}</b>{" "}
          · Ngày: {fmtDateOnly(entry.createdAt)}
        </p>
      </div>
      <div className="exercise-body">
        <p className="exercise-note">
          Con làm các bài dưới đây để khắc phục đúng những lỗi trong bài vừa
          chấm, trình bày cẩn thận vào phần dòng chấm nhé.
        </p>
        {r.exercises.map((ex, i) => (
          <div className="ex-item" key={i}>
            <p style={{ margin: 0 }}>
              <span className="ex-num">Bài {i + 1}</span>
              <MathText text={stripExercisePrefix(ex.question)} />
            </p>
            <div className="write-lines">
              <div />
              <div />
              <div />
              <div />
            </div>
          </div>
        ))}
        {includeAnswers && r.exercises.length > 0 && (
          <div className="answers-box">
            <h3 className="sec" style={{ marginTop: 0 }}>
              Đáp án / gợi ý (phần của giáo viên)
            </h3>
            {r.exercises.map((ex, i) => (
              <p key={i} style={{ margin: "4px 0" }}>
                <b>Bài {i + 1}:</b> <MathText text={stripExercisePrefix(ex.answer)} />
              </p>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Bảng tổng kết cả lớp / theo đợt: gom nhiều phiếu đã chọn trong Lịch sử
// thành một bảng (STT, học sinh, lớp, điểm, lỗi chính, nhận xét ngắn) để
// xuất CSV cho Excel hoặc in ra giấy.
// ---------------------------------------------------------------------------

function sortedForSummary(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) =>
    (a.studentName || "￿").localeCompare(b.studentName || "￿", "vi"),
  );
}

function mainErrorsText(entry: HistoryEntry): string {
  return entry.result.errors
    .map((e) => e.description)
    .filter(Boolean)
    .join("; ");
}

function SummaryView({ entries }: { entries: HistoryEntry[] }) {
  const rows = sortedForSummary(entries);
  const labels = Array.from(
    new Set(entries.map((e) => e.batchLabel).filter(Boolean)),
  );
  return (
    <article className="card report">
      <div className="report-banner">
        <div className="report-head">
          <span>
            {entries[0]?.subject ?? ""} · {entries[0]?.level ?? ""}
          </span>
          <span className="teacher-pill">
            Giáo viên: <b>{TEACHER_NAME}</b>
          </span>
        </div>
        <h2 className="report-title">BẢNG TỔNG KẾT KẾT QUẢ CHẤM BÀI</h2>
        <p className="report-student">
          {labels.length === 1 && (
            <>
              Đợt: <b>{labels[0]}</b> ·{" "}
            </>
          )}
          Số phiếu: <b>{entries.length}</b> · Ngày xuất:{" "}
          {fmtDateOnly(new Date().toISOString())}
        </p>
      </div>
      <div className="report-body">
        <div className="table-wrap">
          <table className="detail">
            <thead>
              <tr>
                <th className="idx-col">STT</th>
                <th>Học sinh</th>
                <th>Lớp</th>
                <th className="pts">Tổng điểm</th>
                <th className="pts">Điểm tối đa</th>
                <th>Lỗi chính</th>
                <th>Nhận xét ngắn</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h, i) => (
                <tr key={h.id}>
                  <td className="idx-col">{i + 1}</td>
                  <td>
                    <b>{h.studentName || "Học sinh (chưa ghi tên)"}</b>
                  </td>
                  <td>{h.level}</td>
                  <td className="pts">{fmtScore(h.result.totalScore)}</td>
                  <td className="pts">{fmtScore(h.result.maxScore)}</td>
                  <td>{mainErrorsText(h) || "—"}</td>
                  <td>{h.result.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </article>
  );
}

function summaryCsv(entries: HistoryEntry[]): string {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    "STT,Học sinh,Lớp,Tổng điểm,Điểm tối đa,Lỗi chính,Nhận xét ngắn",
  ];
  sortedForSummary(entries).forEach((h, i) => {
    lines.push(
      [
        String(i + 1),
        h.studentName || "Học sinh (chưa ghi tên)",
        h.level,
        fmtScore(h.result.totalScore),
        fmtScore(h.result.maxScore),
        mainErrorsText(h),
        h.result.summary,
      ]
        .map(esc)
        .join(","),
    );
  });
  // BOM ở đầu file để Excel đọc đúng tiếng Việt.
  return "\uFEFF" + lines.join("\r\n");
}

function summaryHtml(entries: HistoryEntry[]): string {
  const rows = sortedForSummary(entries)
    .map(
      (h, i) =>
        `<tr><td>${i + 1}</td><td><b>${escHtml(h.studentName || "Học sinh (chưa ghi tên)")}</b></td><td>${escHtml(h.level)}</td><td>${fmtScore(h.result.totalScore)}</td><td>${fmtScore(h.result.maxScore)}</td><td>${escHtml(mainErrorsText(h) || "—")}</td><td>${escHtml(h.result.summary)}</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<title>Bảng tổng kết kết quả chấm bài</title>
<style>
  body { font-family: "Segoe UI", system-ui, sans-serif; color: #1f2430; margin: 24px; }
  h1 { font-size: 20px; text-align: center; margin: 0 0 6px; }
  p.meta { text-align: center; color: #555; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th, td { border: 1px solid #d8c3cf; padding: 7px 9px; text-align: left; vertical-align: top; }
  th { background: #9d174d; color: #fff; }
  td.pts, th.pts { text-align: center; white-space: nowrap; }
</style></head><body>
<h1>BẢNG TỔNG KẾT KẾT QUẢ CHẤM BÀI</h1>
<p class="meta">Giáo viên: ${TEACHER_NAME} · Số phiếu: ${entries.length} · Ngày xuất: ${fmtDateOnly(new Date().toISOString())}</p>
<table><thead><tr><th>STT</th><th>Học sinh</th><th>Lớp</th><th class="pts">Tổng điểm</th><th class="pts">Điểm tối đa</th><th>Lỗi chính</th><th>Nhận xét ngắn</th></tr></thead>
<tbody>${rows}</tbody></table>
</body></html>`;
}

// ---------------------------------------------------------------------------
// App chính
// ---------------------------------------------------------------------------

export function App() {
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [level, setLevel] = useState(LEVELS[2]);
  const [studentName, setStudentName] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [rubric, setRubric] = useState("");
  const [prompt, setPrompt] = useState(() =>
    defaultPrompt(SUBJECTS[0], LEVELS[2]),
  );
  const promptTouched = useRef(false);

  const [questionImages, setQuestionImages] = useState<PendingImage[]>([]);
  const [images, setImages] = useState<PendingImage[]>([]);

  const [grading, setGrading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);

  // Mở app: gộp lịch sử trên mây với lịch sử tại máy (trùng thì tính là một);
  // phiếu chỉ có tại máy được đẩy lên mây một lần để các máy khác cũng thấy.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cloud = await cloudFetchHistory();
      if (cancelled || !cloud) return;
      setHistory((prev) => {
        const cloudIds = new Set(cloud.map((e) => e.id));
        const localOnly = prev.filter((e) => !cloudIds.has(e.id));
        localOnly.forEach((e) => void cloudSaveEntry(e));
        const merged = [...cloud, ...localOnly].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        saveHistory(merged);
        return merged;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const [current, setCurrent] = useState<HistoryEntry | null>(null);
  const [showExercise, setShowExercise] = useState(false);
  const [includeAnswers, setIncludeAnswers] = useState(false);
  const [printTarget, setPrintTarget] = useState<
    "report" | "exercise" | "summary" | null
  >(null);
  // Phiếu được tick chọn trong Lịch sử để xuất bảng tổng kết cả lớp / theo đợt.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [exportingPdf, setExportingPdf] = useState<"report" | "exercise" | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);
  const [editingImage, setEditingImage] = useState<{
    listKey: "question" | "answer" | "batch";
    itemId?: string;
    image: PendingImage;
  } | null>(null);

  // Hàng chờ chấm hàng loạt (dùng chung đề / biểu điểm / lệnh AI ở trên).
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchLabel, setBatchLabel] = useState("");
  const batchStopRef = useRef(false);

  // Lệnh mẫu tự cập nhật theo môn / lớp chừng nào cô chưa sửa tay.
  useEffect(() => {
    if (!promptTouched.current) {
      setPrompt(defaultPrompt(subject, level));
    }
  }, [subject, level]);

  // Đồng hồ đếm giây trong lúc chờ Gemini chấm.
  useEffect(() => {
    if (!grading) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [grading]);

  // Sau khi in xong thì gỡ trạng thái vùng in.
  useEffect(() => {
    const clear = () => {
      delete document.body.dataset.print;
      setPrintTarget(null);
    };
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  async function addImages(
    files: FileList | null,
    list: PendingImage[],
    setList: (v: PendingImage[]) => void,
    max: number,
    label: string,
  ) {
    if (!files || files.length === 0) return;
    const room = max - list.length;
    if (room <= 0) {
      setError(`Đã đủ tối đa ${max} ảnh ${label}.`);
      return;
    }
    const picked = Array.from(files).slice(0, room);
    const added: PendingImage[] = [];
    for (const file of picked) {
      const processed = await processFile(file);
      if ("error" in processed) {
        setError(processed.error);
        continue;
      }
      added.push({ id: newId(), ...processed });
    }
    if (added.length > 0) {
      setError(null);
      setList([...list, ...added]);
    }
  }

  async function rotateIn(
    list: PendingImage[],
    setList: (v: PendingImage[]) => void,
    id: string,
    dir: 1 | -1,
  ) {
    const img = list.find((i) => i.id === id);
    if (!img) return;
    try {
      const rotated = await rotateImage(img, dir);
      setList(list.map((i) => (i.id === id ? rotated : i)));
    } catch {
      setError("Chưa xoay được ảnh này, cô thử lại nhé.");
    }
  }

  async function handleGrade() {
    setError(null);
    if (images.length === 0) {
      setError("Cô thêm ít nhất 1 ảnh bài làm của học sinh trước khi chấm nhé.");
      return;
    }
    if (prompt.trim().length < 10) {
      setError("Ô lệnh AI đang quá ngắn — cô bấm “Dùng lệnh mẫu” để nạp lệnh mẫu rồi chấm nhé.");
      return;
    }
    setGrading(true);
    const startedAt = Date.now();
    try {
      const result = await gradeSubmission({
        studentName: studentName.trim() || undefined,
        subject,
        level,
        prompt: prompt.trim(),
        questionText: questionText.trim() || undefined,
        rubric: rubric.trim() || undefined,
        questionImages: questionImages.map((i) => ({
          dataBase64: i.dataBase64,
          mimeType: i.mimeType,
        })),
        images: images.map((i) => ({
          dataBase64: i.dataBase64,
          mimeType: i.mimeType,
        })),
      });
      const entry: HistoryEntry = {
        id: newId(),
        createdAt: new Date().toISOString(),
        studentName: studentName.trim(),
        subject,
        level,
        questionText: questionText.trim(),
        rubric: rubric.trim(),
        gradingSeconds: Math.round((Date.now() - startedAt) / 100) / 10,
        result,
      };
      const next = [entry, ...history];
      setHistory(next);
      saveHistory(next);
      void cloudSaveEntry(entry);
      setCurrent(entry);
      setShowExercise(false);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Chưa chấm được bài này. Cô kiểm tra lại ảnh rồi bấm chấm lại nhé.",
      );
    } finally {
      setGrading(false);
    }
  }

  // ------------------------- Chấm hàng loạt -------------------------

  function updateBatchItem(id: string, patch: Partial<BatchItem>) {
    setBatchItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    );
  }

  async function gradeBatchItem(item: BatchItem, label: string): Promise<void> {
    if (item.images.length === 0) {
      updateBatchItem(item.id, {
        status: "error",
        errorMsg: "Chưa có ảnh bài làm.",
      });
      return;
    }
    updateBatchItem(item.id, {
      status: "grading",
      errorMsg: undefined,
      batchLabel: label,
    });
    const startedAt = Date.now();
    try {
      const result = await gradeSubmission({
        studentName: item.name.trim() || undefined,
        subject,
        level,
        prompt: prompt.trim(),
        questionText: questionText.trim() || undefined,
        rubric: rubric.trim() || undefined,
        questionImages: questionImages.map((i) => ({
          dataBase64: i.dataBase64,
          mimeType: i.mimeType,
        })),
        images: item.images.map((i) => ({
          dataBase64: i.dataBase64,
          mimeType: i.mimeType,
        })),
      });
      const entry: HistoryEntry = {
        id: newId(),
        createdAt: new Date().toISOString(),
        studentName: item.name.trim(),
        subject,
        level,
        questionText: questionText.trim(),
        rubric: rubric.trim(),
        gradingSeconds: Math.round((Date.now() - startedAt) / 100) / 10,
        result,
        batchLabel: label,
      };
      setHistory((prev) => {
        const next = [entry, ...prev];
        saveHistory(next);
        return next;
      });
      void cloudSaveEntry(entry);
      updateBatchItem(item.id, {
        status: "done",
        entryId: entry.id,
        scoreText: `${fmtScore(result.totalScore)}/${fmtScore(result.maxScore)}`,
        errorMsg: undefined,
      });
    } catch (e) {
      updateBatchItem(item.id, {
        status: "error",
        errorMsg:
          e instanceof Error ? e.message : "Chưa chấm được bài này.",
      });
    }
  }

  async function runBatch() {
    if (batchRunning) return;
    if (prompt.trim().length < 10) {
      setError(
        "Ô lệnh AI đang quá ngắn — cô bấm “Dùng lệnh mẫu” để nạp lệnh mẫu rồi chấm nhé.",
      );
      return;
    }
    const label = `Đợt ${fmtDateOnly(new Date().toISOString())} — ${level}`;
    setBatchLabel(label);
    batchStopRef.current = false;
    setBatchRunning(true);
    try {
      // Chấm lần lượt từng em; lỗi ở một em chỉ ghi vào dòng của em đó.
      for (const item of batchItems) {
        if (batchStopRef.current) break;
        if (item.status === "done") continue;
        await gradeBatchItem(item, label);
      }
    } finally {
      setBatchRunning(false);
    }
  }

  async function retryBatchItem(item: BatchItem) {
    if (batchRunning) return;
    const label =
      item.batchLabel ||
      batchLabel ||
      `Đợt ${fmtDateOnly(new Date().toISOString())} — ${level}`;
    await gradeBatchItem(item, label);
  }

  function deleteEntry(id: string) {
    if (!window.confirm("Xoá phiếu chấm này khỏi lịch sử?")) return;
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    saveHistory(next);
    void cloudDeleteEntry(id);
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
    if (current?.id === id) setCurrent(null);
  }

  // ------------------- Chọn phiếu xuất bảng tổng kết -------------------

  const selectedEntries = history.filter((h) => selectedIds.has(h.id));
  const batchLabels = Array.from(
    new Set(
      history
        .map((h) => h.batchLabel)
        .filter((x): x is string => typeof x === "string" && x.length > 0),
    ),
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectBatch(label: string) {
    setSelectedIds(
      new Set(
        history.filter((h) => h.batchLabel === label).map((h) => h.id),
      ),
    );
  }

  function exportSummaryCsv() {
    if (selectedEntries.length === 0) return;
    downloadTextFile(
      `Bang tong ket - ${fmtDateOnly(new Date().toISOString())}.csv`,
      summaryCsv(selectedEntries),
      "text/csv;charset=utf-8",
    );
  }

  async function downloadPdf(target: "report" | "exercise") {
    if (!current || !currentMeta || exportingPdf) return;
    setExportError(null);
    setExportingPdf(target);
    try {
      const baseName = formatReportFilenameBase(currentMeta);
      if (target === "report") {
        const { css, sections } = reportPrintSections(
          currentMeta,
          current.result,
          includeAnswers,
        );
        await exportReportPdf({
          filename: `${baseName}.pdf`,
          css,
          sections,
        });
      } else {
        const { css, sections } = exercisePrintSections(
          currentMeta,
          current.result,
          includeAnswers,
        );
        await exportReportPdf({
          filename: `Phiếu bài tập - ${baseName}.pdf`,
          css,
          sections,
        });
      }
    } catch (e) {
      setExportError(
        e instanceof Error
          ? `Chưa tạo được file PDF: ${e.message}`
          : "Chưa tạo được file PDF, cô thử lại hoặc dùng nút Tải HTML nhé.",
      );
    } finally {
      setExportingPdf(null);
    }
  }

  function printWith(target: "report" | "exercise" | "summary") {
    setExportError(null);
    if (target === "summary") {
      if (selectedEntries.length === 0) return;
      if (isInIframe()) {
        // Trong khung nhúng không gọi được hộp in: tải bản HTML của bảng.
        downloadTextFile(
          `Bang tong ket - ${fmtDateOnly(new Date().toISOString())}.html`,
          summaryHtml(selectedEntries),
        );
        return;
      }
      document.body.dataset.print = target;
      setPrintTarget(target);
      window.print();
      return;
    }
    if (isInIframe()) {
      void downloadPdf(target);
      return;
    }
    document.body.dataset.print = target;
    setPrintTarget(target);
    window.print();
  }

  const currentMeta: GradingMeta | null = current
    ? {
        studentName: current.studentName,
        subject: current.subject,
        level: current.level,
        createdAt: current.createdAt,
      }
    : null;

  return (
    <>
      <div className="app screen-only">
        <header className="app-header">
          <h1>✏️ Chấm điểm tự luận tự động</h1>
          <p>
            Chấm bài từ ảnh chụp bằng AI Gemini — Giáo viên: {TEACHER_NAME}
          </p>
        </header>

        <div className="layout">
          {/* ------------------------- Cột nhập liệu ------------------------- */}
          <div className="form-col">
            <section className="card">
              <h2>1 · Thông tin bài chấm</h2>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="subject">Môn học</label>
                  <select
                    id="subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="level">Lớp</label>
                  <select
                    id="level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                  >
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="student">
                  Tên học sinh <span className="hint">(không bắt buộc)</span>
                </label>
                <input
                  id="student"
                  type="text"
                  value={studentName}
                  maxLength={80}
                  placeholder="Ví dụ: Nguyễn Văn A"
                  onChange={(e) => setStudentName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="question">
                  Đề bài <span className="hint">(gõ / dán chữ, nếu có)</span>
                </label>
                <textarea
                  id="question"
                  rows={4}
                  value={questionText}
                  maxLength={4000}
                  placeholder="Dán nội dung đề bài vào đây, hoặc chụp ảnh đề ở mục dưới…"
                  onChange={(e) => setQuestionText(e.target.value)}
                />
              </div>
              <ImagePicker
                title="Ảnh đề bài"
                hint="bấm ✏️ Sửa để cắt vùng đề / làm rõ chữ"
                images={questionImages}
                max={MAX_QUESTION_IMAGES}
                onAdd={(f) =>
                  void addImages(
                    f,
                    questionImages,
                    setQuestionImages,
                    MAX_QUESTION_IMAGES,
                    "đề bài",
                  )
                }
                onEdit={(img) =>
                  setEditingImage({ listKey: "question", image: img })
                }
                onRotate={(id, dir) =>
                  void rotateIn(questionImages, setQuestionImages, id, dir)
                }
                onRemove={(id) =>
                  setQuestionImages(questionImages.filter((i) => i.id !== id))
                }
              />
              <div className="field">
                <label htmlFor="rubric">
                  Biểu điểm / đáp án chuẩn{" "}
                  <span className="hint">(không bắt buộc — có thì AI chấm bám sát biểu điểm)</span>
                </label>
                <textarea
                  id="rubric"
                  rows={5}
                  value={rubric}
                  maxLength={6000}
                  placeholder={
                    "Ví dụ:\nCâu 1 (4 điểm): ý a 2 điểm, ý b 2 điểm…\nCâu 2 (6 điểm): …"
                  }
                  onChange={(e) => setRubric(e.target.value)}
                />
              </div>
            </section>

            <section className="card">
              <h2>2 · Ảnh bài làm của học sinh</h2>
              <ImagePicker
                title="Ảnh bài làm"
                hint="bấm ✏️ Sửa để cắt vùng bài / làm rõ chữ"
                images={images}
                max={MAX_ANSWER_IMAGES}
                onAdd={(f) =>
                  void addImages(f, images, setImages, MAX_ANSWER_IMAGES, "bài làm")
                }
                onEdit={(img) =>
                  setEditingImage({ listKey: "answer", image: img })
                }
                onRotate={(id, dir) => void rotateIn(images, setImages, id, dir)}
                onRemove={(id) => setImages(images.filter((i) => i.id !== id))}
              />
              <div className="field">
                <label htmlFor="prompt">
                  Lệnh AI tùy chỉnh{" "}
                  <span className="hint">(đã có lệnh mẫu sẵn, cô sửa nếu muốn)</span>
                </label>
                <textarea
                  id="prompt"
                  rows={9}
                  value={prompt}
                  maxLength={4000}
                  onChange={(e) => {
                    promptTouched.current = true;
                    setPrompt(e.target.value);
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  promptTouched.current = false;
                  setPrompt(defaultPrompt(subject, level));
                }}
              >
                ↺ Dùng lệnh mẫu
              </button>

              {error && <div className="error-box">{error}</div>}

              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={grading}
                  onClick={() => void handleGrade()}
                >
                  {grading ? (
                    <>
                      <span className="spinner" /> Đang chấm… ({elapsed} giây)
                    </>
                  ) : (
                    <>✨ Chấm bài ngay</>
                  )}
                </button>
              </div>
              <p className="hint" style={{ fontSize: 12.5, color: "var(--dim)", margin: "10px 0 0", lineHeight: 1.5 }}>
                Ảnh được nén ngay trên máy (cạnh dài tối đa 1600px) trước khi
                gửi cho Gemini nên chấm nhanh và tốn ít hạn mức. Kết quả là bản
                nháp AI — cô kiểm tra lại trước khi ghi điểm chính thức nhé.
              </p>
            </section>

            <section className="card">
              <h2>3 · Chấm hàng loạt</h2>
              <p
                className="hint"
                style={{ fontSize: 12.5, color: "var(--dim)", margin: "0 0 10px", lineHeight: 1.5 }}
              >
                Dùng chung Môn / Lớp / Đề bài / Ảnh đề / Biểu điểm / Lệnh AI ở
                hai mục trên cho cả đợt. Thêm từng học sinh kèm ảnh bài làm
                rồi bấm “Chấm tất cả” — app chấm lần lượt từng em, một em lỗi
                không làm dừng cả đợt. Mỗi phiếu xong được lưu vào Lịch sử
                kèm nhãn đợt để xuất bảng tổng kết theo đợt.
              </p>
              {batchItems.map((item, idx) => (
                <div className="batch-row" key={item.id}>
                  <div className="field">
                    <label htmlFor={`batch-name-${item.id}`}>
                      Học sinh {idx + 1}
                    </label>
                    <input
                      id={`batch-name-${item.id}`}
                      type="text"
                      value={item.name}
                      maxLength={80}
                      placeholder="Tên học sinh"
                      disabled={batchRunning}
                      onChange={(e) =>
                        updateBatchItem(item.id, { name: e.target.value })
                      }
                    />
                  </div>
                  <ImagePicker
                    title="Ảnh bài làm"
                    hint="bấm ✏️ Sửa để cắt vùng bài / làm rõ chữ"
                    images={item.images}
                    max={MAX_ANSWER_IMAGES}
                    onAdd={(f) =>
                      void addImages(
                        f,
                        item.images,
                        (v) => updateBatchItem(item.id, { images: v }),
                        MAX_ANSWER_IMAGES,
                        "bài làm",
                      )
                    }
                    onEdit={(img) =>
                      setEditingImage({
                        listKey: "batch",
                        itemId: item.id,
                        image: img,
                      })
                    }
                    onRotate={(id, dir) =>
                      void rotateIn(
                        item.images,
                        (v) => updateBatchItem(item.id, { images: v }),
                        id,
                        dir,
                      )
                    }
                    onRemove={(id) =>
                      updateBatchItem(item.id, {
                        images: item.images.filter((i) => i.id !== id),
                      })
                    }
                  />
                  <div className="batch-status">
                    {item.status === "pending" && <span>⏳ Chờ chấm</span>}
                    {item.status === "grading" && (
                      <span>
                        <span className="spinner" /> Đang chấm…
                      </span>
                    )}
                    {item.status === "done" && (
                      <span>✅ Xong — {item.scoreText} điểm</span>
                    )}
                    {item.status === "error" && (
                      <span className="batch-error">❌ {item.errorMsg}</span>
                    )}
                    <span className="batch-actions">
                      {item.status === "error" && !batchRunning && (
                        <button
                          type="button"
                          className="btn btn-small"
                          onClick={() => void retryBatchItem(item)}
                        >
                          ↻ Chấm lại em này
                        </button>
                      )}
                      {!batchRunning && (
                        <button
                          type="button"
                          className="btn btn-small btn-danger"
                          onClick={() =>
                            setBatchItems((prev) =>
                              prev.filter((it) => it.id !== item.id),
                            )
                          }
                        >
                          ✕ Bỏ em này
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              ))}
              <div className="action-row">
                <button
                  type="button"
                  className="btn"
                  disabled={batchRunning}
                  onClick={() =>
                    setBatchItems((prev) => [
                      ...prev,
                      { id: newId(), name: "", images: [], status: "pending" },
                    ])
                  }
                >
                  ➕ Thêm học sinh
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={batchRunning || batchItems.length === 0}
                  onClick={() => void runBatch()}
                >
                  {batchRunning ? (
                    <>
                      <span className="spinner" /> Đang chấm đợt… (
                      {batchItems.filter((i) => i.status === "done").length}/
                      {batchItems.length} em xong)
                    </>
                  ) : (
                    <>✨ Chấm tất cả ({batchItems.length} em)</>
                  )}
                </button>
                {batchRunning && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      batchStopRef.current = true;
                    }}
                  >
                    ⏹ Dừng
                  </button>
                )}
              </div>
              {batchLabel && (
                <p
                  className="hint"
                  style={{ fontSize: 12.5, color: "var(--dim)", margin: "10px 0 0", lineHeight: 1.5 }}
                >
                  Nhãn đợt gần nhất: {batchLabel}
                </p>
              )}
            </section>
          </div>

          {/* ------------------------- Cột kết quả ------------------------- */}
          <div>
            {current && currentMeta ? (
              <>
                {showExercise ? (
                  <ExerciseView entry={current} includeAnswers={includeAnswers} />
                ) : (
                  <ReportView entry={current} />
                )}

                <section className="card">
                  <h2>Xuất phiếu</h2>
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={includeAnswers}
                      onChange={(e) => setIncludeAnswers(e.target.checked)}
                    />
                    Kèm đáp án / gợi ý ở cuối phiếu bài tập (phần của giáo viên)
                  </label>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-accent"
                      onClick={() => setShowExercise(false)}
                    >
                      📄 Xem báo cáo
                    </button>
                    <button
                      type="button"
                      className="btn btn-accent"
                      onClick={() => setShowExercise(true)}
                    >
                      🏋️ Xem phiếu bài tập
                    </button>
                  </div>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn"
                      disabled={exportingPdf !== null}
                      onClick={() => printWith("report")}
                    >
                      {exportingPdf === "report"
                        ? "⏳ Đang tạo PDF (Báo cáo + Phiếu bài tập)…"
                        : "🖨️ In / Lưu PDF (Báo cáo + Phiếu bài tập)"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportingPdf !== null}
                      onClick={() => void downloadPdf("report")}
                    >
                      {exportingPdf === "report"
                        ? "⏳ Đang tạo PDF…"
                        : "⬇️ Tải file PDF (Báo cáo + Phiếu bài tập)"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportingPdf !== null}
                      onClick={() => printWith("exercise")}
                    >
                      {exportingPdf === "exercise"
                        ? "⏳ Đang tạo PDF phiếu bài tập…"
                        : "🖨️ In riêng phiếu bài tập"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportingPdf !== null}
                      onClick={() => void downloadPdf("exercise")}
                    >
                      {exportingPdf === "exercise"
                        ? "⏳ Đang tạo PDF…"
                        : "⬇️ Tải PDF riêng phiếu bài tập"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        downloadTextFile(
                          `${formatReportFilenameBase(currentMeta)}.html`,
                          reportHtml(
                            currentMeta,
                            current.result,
                            includeAnswers,
                          ),
                        )
                      }
                    >
                      ⬇️ Tải HTML (Báo cáo + Phiếu bài tập)
                    </button>
                  </div>
                  {exportError && <div className="error-box">{exportError}</div>}
                  <p style={{ fontSize: 12.5, color: "var(--dim)", margin: "10px 0 0", lineHeight: 1.5 }}>
                    Mẹo: bấm trực tiếp nút “In / Lưu PDF” hoặc “Tải file PDF” để
                    xuất file PDF chuẩn A4 (báo cáo và phiếu bài tập tách trang
                    riêng trong cùng một file, chỉ đánh số trang ở chân trang).
                  </p>
                </section>
              </>
            ) : (
              <section className="card">
                <h2>Kết quả chấm sẽ hiện ở đây</h2>
                <div className="note-box">
                  Cô điền thông tin, thêm ảnh bài làm ở cột bên trái rồi bấm
                  “Chấm bài ngay”. Báo cáo gồm: điểm từng ý theo biểu điểm,
                  điểm sáng, lỗi chính kèm cách sửa, mục tiêu tuần tới, nhận
                  xét ngắn gọn cho học sinh và phiếu bài tập riêng khắc phục
                  lỗi.
                </div>
              </section>
            )}

            <section className="card">
              <h2>🕘 Lịch sử chấm ({history.length})</h2>
              {history.length > 0 && (
                <div className="summary-bar">
                  <span>
                    Đã chọn <b>{selectedIds.size}</b> phiếu để xuất bảng tổng
                    kết:
                  </span>
                  {batchLabels.map((label) => (
                    <button
                      key={label}
                      type="button"
                      className="btn btn-small"
                      onClick={() => selectBatch(label)}
                    >
                      🏷️ Chọn tất cả trong {label}
                    </button>
                  ))}
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => setSelectedIds(new Set())}
                      >
                        Bỏ chọn
                      </button>
                      <button
                        type="button"
                        className="btn btn-small btn-accent"
                        onClick={exportSummaryCsv}
                      >
                        ⬇️ Xuất CSV (Excel)
                      </button>
                      <button
                        type="button"
                        className="btn btn-small btn-accent"
                        onClick={() => printWith("summary")}
                      >
                        🖨️ In bảng tổng kết
                      </button>
                    </>
                  )}
                </div>
              )}
              {history.length === 0 ? (
                <p style={{ fontSize: 13.5, color: "var(--dim)", margin: 0 }}>
                  Chưa có phiếu chấm nào. Lịch sử được đồng bộ lên mây —
                  đổi máy / đổi trình duyệt vẫn thấy đủ phiếu cũ.
                </p>
              ) : (
                history.map((h) => (
                  <div key={h.id} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                    <label
                      className="history-check"
                      title="Chọn phiếu này để xuất bảng tổng kết"
                    >
                      <input
                        type="checkbox"
                        checked={selectedIds.has(h.id)}
                        onChange={() => toggleSelect(h.id)}
                        aria-label="Chọn phiếu này để xuất bảng tổng kết"
                      />
                    </label>
                    <button
                      type="button"
                      className={`history-item${current?.id === h.id ? " active" : ""}`}
                      onClick={() => {
                        setCurrent(h);
                        setShowExercise(false);
                      }}
                    >
                      <span className="h-main">
                        <span className="h-name">
                          {h.studentName || "Học sinh (chưa ghi tên)"}
                        </span>
                        <br />
                        <span className="h-sub">
                          {h.subject} · {h.level} · {fmtDate(h.createdAt)}
                          {h.batchLabel ? ` · 🏷️ ${h.batchLabel}` : ""}
                        </span>
                      </span>
                      <span className="h-score">
                        {fmtScore(h.result.totalScore)}/{fmtScore(h.result.maxScore)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="history-del"
                      title="Xoá phiếu này"
                      aria-label="Xoá phiếu này khỏi lịch sử"
                      onClick={() => deleteEntry(h.id)}
                    >
                      🗑️
                    </button>
                  </div>
                ))
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Vùng in riêng: chỉ vùng đang được chọn mới hiện khi in (CSS A4). */}
      {current && (
        <>
          <div
            className={`print-sheet print-sheet-report${printTarget === "report" ? " active" : ""}`}
          >
            <ReportView entry={current} />
            {current.result.exercises.length > 0 && (
              <div className="print-page-break">
                <ExerciseView entry={current} includeAnswers={includeAnswers} />
              </div>
            )}
          </div>
          <div
            className={`print-sheet print-sheet-exercise${printTarget === "exercise" ? " active" : ""}`}
          >
            <ExerciseView entry={current} includeAnswers={includeAnswers} />
          </div>
        </>
      )}

      {/* Vùng in bảng tổng kết: hiện khi bấm "In bảng tổng kết". */}
      <div
        className={`print-sheet print-sheet-summary${printTarget === "summary" ? " active" : ""}`}
      >
        {selectedEntries.length > 0 && (
          <SummaryView entries={selectedEntries} />
        )}
      </div>

      {editingImage && (
        <ImageEditorModal
          image={editingImage.image}
          title={
            editingImage.listKey === "question" ? "Ảnh đề bài" : "Ảnh bài làm"
          }
          onCancel={() => setEditingImage(null)}
          onApply={(updated) => {
            if (editingImage.listKey === "question") {
              setQuestionImages((prev) =>
                prev.map((img) => (img.id === updated.id ? updated : img)),
              );
            } else if (editingImage.listKey === "answer") {
              setImages((prev) =>
                prev.map((img) => (img.id === updated.id ? updated : img)),
              );
            } else if (editingImage.itemId) {
              const itemId = editingImage.itemId;
              setBatchItems((prev) =>
                prev.map((it) =>
                  it.id === itemId
                    ? {
                        ...it,
                        images: it.images.map((img) =>
                          img.id === updated.id ? updated : img,
                        ),
                      }
                    : it,
                ),
              );
            }
            setEditingImage(null);
          }}
        />
      )}
    </>
  );
}
