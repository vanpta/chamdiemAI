// ============================================================================
// App.tsx — Giao diện app "Chấm điểm tự luận tự động — Cô Ánh Vân".
//
// Luồng chính: nhập thông tin + đề bài + biểu điểm (nếu có) + ảnh bài làm
// → Gemini chấm (src/gemini.ts) → báo cáo gọn + phiếu bài tập riêng
// → in / tải HTML, lưu vào Lịch sử (localStorage trên trình duyệt).
// Phiếu chấm KHÔNG có phần nhận xét / tin nhắn gửi phụ huynh (đã bỏ hẳn).
// ============================================================================

import { useEffect, useRef, useState } from "react";
import { gradeSubmission, type GradingResult } from "./gemini";
import {
  ERROR_TYPE_LABELS,
  STATUS_LABELS,
  TEACHER_NAME,
  classify,
  downloadTextFile,
  exerciseSheetHtml,
  fmtDate,
  fmtDateOnly,
  fmtScore,
  reportHtml,
  slugifyName,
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

function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("canvas unavailable");
    cx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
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
  };
}

// ---------------------------------------------------------------------------
// Khối chọn ảnh dùng chung (đề bài / bài làm): xem trước, xoay, xoá.
// ---------------------------------------------------------------------------

function ImagePicker(props: {
  title: string;
  hint: string;
  images: PendingImage[];
  max: number;
  onAdd: (files: FileList | null) => void;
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
              <img
                src={`data:${img.mimeType};base64,${img.dataBase64}`}
                alt={`Ảnh ${i + 1}`}
              />
              <div className="img-actions">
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

function ScoreCircle({ total, max }: { total: number; max: number }) {
  const pct = max > 0 ? Math.min(1, Math.max(0, total / max)) : 0;
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <div className="score-circle" aria-label={`Điểm ${fmtScore(total)} trên ${fmtScore(max)}`}>
      <svg viewBox="0 0 104 104">
        <circle cx="52" cy="52" r={R} fill="none" stroke="#f3d7e3" strokeWidth="9" />
        <circle
          cx="52"
          cy="52"
          r={R}
          fill="none"
          stroke="#be185d"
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
      <div className="report-head">
        <span>
          {entry.subject} · {entry.level}
        </span>
        <span>
          Giáo viên: <b>{TEACHER_NAME}</b>
        </span>
      </div>
      <h2 className="report-title">BÁO CÁO KẾT QUẢ BÀI LÀM</h2>
      <p className="report-student">
        Học sinh: <b>{entry.studentName || "—"}</b> · Ngày chấm:{" "}
        {fmtDateOnly(entry.createdAt)}
        {entry.gradingSeconds != null
          ? ` · Chấm trong ${entry.gradingSeconds.toLocaleString("vi-VN")} giây`
          : ""}
      </p>
      <div className="report-body">
        <div className="score-row">
          <ScoreCircle total={r.totalScore} max={r.maxScore} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <span className="rank-chip">XẾP LOẠI: {rank}</span>
            <p className="summary-text">{r.summary}</p>
          </div>
        </div>

        <h3 className="sec">Bảng điểm chi tiết</h3>
        <table className="detail">
          <thead>
            <tr>
              <th>{useRubric ? "Tiêu chí" : "Ý / bước làm"}</th>
              <th>Nhận xét</th>
              <th>Điểm</th>
            </tr>
          </thead>
          <tbody>
            {useRubric
              ? r.rubricAssessment.map((c, i) => (
                  <tr key={i}>
                    <td>{c.criterion}</td>
                    <td>{c.comment}</td>
                    <td className="pts">
                      {fmtScore(c.score)} / {fmtScore(c.maxScore)}
                    </td>
                  </tr>
                ))
              : r.steps.map((s, i) => (
                  <tr key={i}>
                    <td>
                      {s.content}
                      <br />
                      <span className={`status-chip status-${s.status}`}>
                        {STATUS_LABELS[s.status] ?? s.status}
                      </span>
                    </td>
                    <td>{s.comment}</td>
                    <td className="pts">
                      {fmtScore(s.score)} / {fmtScore(s.maxScore)}
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>

        {r.strengths.length > 0 && (
          <>
            <h3 className="sec">⭐ Điểm sáng</h3>
            <ul className="plain-list">
              {r.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </>
        )}

        {r.errors.length > 0 && (
          <>
            <h3 className="sec">🔧 Cần luyện thêm</h3>
            <ul className="plain-list">
              {r.errors.map((e, i) => (
                <li key={i}>
                  <span className="err-type">
                    {ERROR_TYPE_LABELS[e.type] ?? "Lỗi"}:
                  </span>{" "}
                  {e.description}
                  <br />→ Cách sửa: {e.fix}
                </li>
              ))}
            </ul>
          </>
        )}

        {r.goals.length > 0 && (
          <>
            <h3 className="sec">🎯 Mục tiêu tuần tới</h3>
            <ul className="plain-list">
              {r.goals.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          </>
        )}

        <h3 className="sec">💬 Nhận xét cho học sinh</h3>
        <p className="feedback-text">{r.feedback}</p>

        {r.transcription.trim() && (
          <details className="transcript screen-only">
            <summary>Xem nội dung bài làm đã chép lại</summary>
            <pre>{r.transcription}</pre>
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
      <div className="report-head">
        <span>
          {entry.subject} · {entry.level}
        </span>
        <span>
          Giáo viên: <b>{TEACHER_NAME}</b>
        </span>
      </div>
      <h1>PHIẾU BÀI TẬP LUYỆN THÊM</h1>
      <p className="report-student">
        Học sinh: <b>{entry.studentName || ".............................."}</b>{" "}
        · Ngày: {fmtDateOnly(entry.createdAt)}
      </p>
      <p style={{ fontSize: 14.5, margin: "0 0 4px" }}>
        Con làm các bài dưới đây để khắc phục đúng những lỗi trong bài vừa
        chấm, trình bày cẩn thận vào phần dòng chấm nhé.
      </p>
      {r.exercises.map((ex, i) => (
        <div className="ex-item" key={i}>
          <p style={{ margin: 0 }}>
            <b>Bài {i + 1}.</b> {ex.question}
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
              <b>Bài {i + 1}:</b> {ex.answer}
            </p>
          ))}
        </div>
      )}
    </article>
  );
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
  const [current, setCurrent] = useState<HistoryEntry | null>(null);
  const [showExercise, setShowExercise] = useState(false);
  const [includeAnswers, setIncludeAnswers] = useState(false);
  const [printTarget, setPrintTarget] = useState<"report" | "exercise" | null>(
    null,
  );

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
    const clear = () => setPrintTarget(null);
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

  function deleteEntry(id: string) {
    if (!window.confirm("Xoá phiếu chấm này khỏi lịch sử?")) return;
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    saveHistory(next);
    if (current?.id === id) setCurrent(null);
  }

  function printWith(target: "report" | "exercise") {
    setPrintTarget(target);
    // Đợi React gắn class "active" cho vùng in rồi mới mở hộp thoại in.
    setTimeout(() => window.print(), 80);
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
                hint="chụp tờ đề nếu đề dài / có hình"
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
                hint="ảnh rõ nét, đủ sáng thì chấm càng chính xác"
                images={images}
                max={MAX_ANSWER_IMAGES}
                onAdd={(f) =>
                  void addImages(f, images, setImages, MAX_ANSWER_IMAGES, "bài làm")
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
                      onClick={() => printWith("report")}
                    >
                      🖨️ In báo cáo
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        downloadTextFile(
                          `bao-cao-${slugifyName(current.studentName)}.html`,
                          reportHtml(currentMeta, current.result),
                        )
                      }
                    >
                      ⬇️ Tải file HTML báo cáo
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => printWith("exercise")}
                    >
                      🖨️ In phiếu bài tập riêng
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        downloadTextFile(
                          `phieu-bai-tap-${slugifyName(current.studentName)}.html`,
                          exerciseSheetHtml(
                            currentMeta,
                            current.result,
                            includeAnswers,
                          ),
                        )
                      }
                    >
                      ⬇️ Tải file HTML phiếu bài tập
                    </button>
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--dim)", margin: "10px 0 0", lineHeight: 1.5 }}>
                    Mẹo: trong hộp thoại in, chọn “Lưu dưới dạng PDF” (Save as
                    PDF) để lưu báo cáo / phiếu thành file PDF chuẩn A4.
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
              {history.length === 0 ? (
                <p style={{ fontSize: 13.5, color: "var(--dim)", margin: 0 }}>
                  Chưa có phiếu chấm nào. Lịch sử lưu ngay trên trình duyệt
                  của máy đang dùng — đổi máy / đổi trình duyệt sẽ không thấy
                  lịch sử cũ.
                </p>
              ) : (
                history.map((h) => (
                  <div key={h.id} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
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

      {/* Vùng in riêng: chỉ vùng đang "active" mới hiện khi in (CSS A4). */}
      {current && (
        <>
          <div className={`print-sheet${printTarget === "report" ? " active" : ""}`}>
            <ReportView entry={current} />
          </div>
          <div className={`print-sheet${printTarget === "exercise" ? " active" : ""}`}>
            <ExerciseView entry={current} includeAnswers={includeAnswers} />
          </div>
        </>
      )}
    </>
  );
}
