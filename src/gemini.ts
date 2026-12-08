// ============================================================================
// gemini.ts — Kiểu dữ liệu phiếu chấm và hàm gọi API /api/grade phía server
// để chấm bài tự luận từ ảnh bằng Gemini.
// ============================================================================

export type StepStatus = "correct" | "partial" | "wrong" | "missing";

export type ErrorType =
  | "knowledge"
  | "calculation"
  | "presentation"
  | "reasoning"
  | "language"
  | "other";

export interface GradingStep {
  content: string;
  status: StepStatus;
  score: number;
  maxScore: number;
  /** Nhận xét đúng 1 câu, có dẫn chứng trích từ bài làm. */
  comment: string;
}

export interface RubricCriterion {
  criterion: string;
  score: number;
  maxScore: number;
  /** Nhận xét đúng 1 câu, có dẫn chứng trích từ bài làm. */
  comment: string;
}

export interface GradingError {
  type: ErrorType;
  description: string;
  fix: string;
}

export interface Exercise {
  question: string;
  answer: string;
}

export interface GradingResult {
  /** Toàn văn bài làm chép lại trung thực; chỗ không đọc rõ ghi [không đọc rõ]. */
  transcription: string;
  /** Tóm tắt 2 câu: tổng điểm + lỗi chính kèm dẫn chứng. */
  summary: string;
  totalScore: number;
  /** Tổng điểm tối đa: theo biểu điểm nếu có, mặc định thang 10. */
  maxScore: number;
  steps: GradingStep[];
  /** Chỉ có khi giáo viên cung cấp biểu điểm / đáp án chuẩn. */
  rubricAssessment: RubricCriterion[];
  /** Tối đa 3 lỗi chính. */
  errors: GradingError[];
  /** 2–3 điểm sáng. */
  strengths: string[];
  /** 2–3 mục tiêu tuần tới. */
  goals: string[];
  /** Nhận xét cho học sinh: 3–4 câu NGẮN GỌN ĐỦ Ý, xưng hô "cô – em". */
  feedback: string;
  /** Bài tập riêng khắc phục đúng lỗi vừa mắc. */
  exercises: Exercise[];
}

export interface InlineImage {
  dataBase64: string;
  mimeType: string;
}

export interface GradeInput {
  studentName?: string;
  subject: string;
  level: string;
  /** Lệnh AI tùy chỉnh của giáo viên (đã có lệnh mẫu sẵn trong form). */
  prompt: string;
  questionText?: string;
  rubric?: string;
  questionImages: InlineImage[];
  images: InlineImage[];
}

export async function gradeSubmission(
  input: GradeInput,
): Promise<GradingResult> {
  if (input.images.length === 0) {
    throw new Error("Chưa có ảnh bài làm nào để chấm.");
  }

  let response: Response;
  try {
    response = await fetch("/api/grade", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/x-ndjson, application/json",
      },
      body: JSON.stringify(input),
    });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Không kết nối được tới máy chủ chấm bài. Cô kiểm tra mạng rồi thử lại nhé. (${detail})`,
    );
  }

  const contentType = response.headers.get("content-type") || "";
  if (response.ok && contentType.includes("application/x-ndjson") && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalResult: GradingResult | null = null;

    const handleLine = (line: string) => {
      if (!line) return;
      const msg = JSON.parse(line) as
        | { type: "ping" | "status" }
        | { type: "result"; data: GradingResult }
        | { type: "error"; error: string };
      if (msg.type === "error") {
        throw new Error(msg.error);
      }
      if (msg.type === "result") {
        finalResult = msg.data;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        handleLine(line);
        newlineIdx = buffer.indexOf("\n");
      }
    }
    const tail = buffer.trim();
    if (tail) handleLine(tail);

    if (!finalResult || !("totalScore" in finalResult)) {
      throw new Error(
        "Máy chủ trả về kết quả chưa đúng cấu trúc phiếu chấm. Cô bấm chấm lại nhé.",
      );
    }
    return finalResult;
  }

  const payload = (await response.json().catch(() => null)) as
    | (GradingResult & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok) {
    if (response.status === 404 && !payload?.error) {
      throw new Error(
        "Không tìm thấy đường dẫn chấm bài (/api/grade — lỗi 404). Cô vui lòng tải lại trang hoặc kiểm tra cấu hình triển khai nhé.",
      );
    }
    if (response.status === 413 && !payload?.error) {
      throw new Error(
        "Tổng dung lượng ảnh hơi lớn cho một lần gửi (lỗi 413). Cô hãy giảm bớt số ảnh hoặc cắt gọn ảnh rồi chấm lại nhé.",
      );
    }
    if (response.status === 504 && !payload?.error) {
      throw new Error(
        "Máy chủ xử lý quá thời gian cho phép (lỗi 504). Cô thử chấm ít ảnh hơn trong một lần (1–3 ảnh rõ nét) rồi bấm chấm lại nhé.",
      );
    }
    throw new Error(
      payload?.error ||
        `Chưa chấm được bài này (mã lỗi ${response.status}). Cô thử lại nhé.`,
    );
  }

  if (!payload || !("totalScore" in payload)) {
    throw new Error(
      "Máy chủ trả về kết quả chưa đúng cấu trúc phiếu chấm. Cô bấm chấm lại nhé.",
    );
  }

  return payload;
}
