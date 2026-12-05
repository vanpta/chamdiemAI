// ============================================================================
// gemini.ts — Gọi Gemini (thư viện @google/genai) để chấm bài tự luận từ ảnh.
//
// Khóa API: Google AI Studio tự cấp qua process.env.GEMINI_API_KEY khi app
// chạy trong AI Studio Build. Khi chạy ngoài AI Studio, khóa nằm trong file
// .env ở gốc dự án (vite.config.ts đã nạp sẵn vào process.env.GEMINI_API_KEY).
// TUYỆT ĐỐI không dán khóa API trực tiếp vào file này để chia sẻ code.
// ============================================================================

import { GoogleGenAI, Type } from "@google/genai";

// ---------------------------------------------------------------------------
// Kiểu dữ liệu của phiếu chấm (khớp cấu trúc JSON Gemini bắt buộc phải trả).
// LƯU Ý: phiếu chấm KHÔNG có phần nhận xét / tin nhắn gửi phụ huynh — cô đã
// bỏ hẳn phần này. Đừng thêm lại.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Schema JSON bắt buộc Gemini phải trả về — nhờ vậy app không phải "đoán"
// cấu trúc kết quả và không vỡ khi mô hình trả lời tự do.
// ---------------------------------------------------------------------------

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    transcription: {
      type: Type.STRING,
      description:
        "Toàn văn bài làm của học sinh chép lại trung thực theo thứ tự các trang. Chỗ không đọc rõ ghi đúng cụm [không đọc rõ], không tự đoán.",
    },
    summary: {
      type: Type.STRING,
      description:
        "Tóm tắt đúng 2 câu ngắn: câu 1 nêu tổng điểm và mức làm bài; câu 2 nêu lỗi chính kèm dẫn chứng trích ngắn từ bài làm.",
    },
    totalScore: {
      type: Type.NUMBER,
      description: "Tổng điểm đạt được, bằng tổng điểm các ý đã chấm.",
    },
    maxScore: {
      type: Type.NUMBER,
      description:
        "Tổng điểm tối đa: bằng tổng điểm của biểu điểm nếu có biểu điểm, ngược lại là 10.",
    },
    steps: {
      type: Type.ARRAY,
      description:
        "Điểm từng ý / bước / luận điểm trong bài làm, bám sát cấu trúc biểu điểm nếu có.",
      items: {
        type: Type.OBJECT,
        properties: {
          content: { type: Type.STRING, description: "Nội dung ý / bước." },
          status: {
            type: Type.STRING,
            enum: ["correct", "partial", "wrong", "missing"],
            description: "correct=đúng, partial=thiếu ý, wrong=sai, missing=chưa làm.",
          },
          score: { type: Type.NUMBER, description: "Điểm đạt của ý này." },
          maxScore: { type: Type.NUMBER, description: "Điểm tối đa của ý này." },
          comment: {
            type: Type.STRING,
            description:
              "Nhận xét đúng 1 câu ngắn: đạt / thiếu / sai ở đâu, kèm dẫn chứng trích từ bài làm.",
          },
        },
        required: ["content", "status", "score", "maxScore", "comment"],
      },
    },
    rubricAssessment: {
      type: Type.ARRAY,
      description:
        "Điểm theo từng tiêu chí của biểu điểm giáo viên cung cấp. Để mảng rỗng nếu không có biểu điểm.",
      items: {
        type: Type.OBJECT,
        properties: {
          criterion: { type: Type.STRING, description: "Tên tiêu chí." },
          score: { type: Type.NUMBER },
          maxScore: { type: Type.NUMBER },
          comment: {
            type: Type.STRING,
            description:
              "Nhận xét đúng 1 câu ngắn kèm dẫn chứng trích từ bài làm.",
          },
        },
        required: ["criterion", "score", "maxScore", "comment"],
      },
    },
    errors: {
      type: Type.ARRAY,
      description: "Tối đa 3 lỗi chính của bài làm.",
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [
              "knowledge",
              "calculation",
              "presentation",
              "reasoning",
              "language",
              "other",
            ],
          },
          description: {
            type: Type.STRING,
            description:
              "Mô tả lỗi trong 1 câu, kèm dẫn chứng trích nguyên văn từ bài làm (đặt trong dấu ngoặc kép) và số lần lặp nếu lỗi lặp nhiều lần.",
          },
          fix: {
            type: Type.STRING,
            description: "Cách sửa đúng, 1 câu ngắn, rõ ràng.",
          },
        },
        required: ["type", "description", "fix"],
      },
    },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2–3 điểm sáng thật sự có trong bài, mỗi ý 1 dòng ngắn, cụ thể.",
    },
    goals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2–3 mục tiêu cho tuần tới, mỗi mục 1 dòng, bám đúng lỗi vừa mắc.",
    },
    feedback: {
      type: Type.STRING,
      description:
        "Nhận xét gửi học sinh, xưng hô cô – em, đúng 3–4 câu ngắn gọn đủ ý: làm tốt ở đâu, lỗi chính ở đâu, cần sửa thế nào, một lời động viên ngắn. Không lặp lại nội dung bảng điểm chi tiết.",
    },
    exercises: {
      type: Type.ARRAY,
      description: "2–3 bài tập riêng khắc phục đúng lỗi học sinh vừa mắc.",
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING, description: "Đề bài tập." },
          answer: {
            type: Type.STRING,
            description: "Đáp án hoặc gợi ý chấm ngắn gọn cho giáo viên.",
          },
        },
        required: ["question", "answer"],
      },
    },
  },
  required: [
    "transcription",
    "summary",
    "totalScore",
    "maxScore",
    "steps",
    "rubricAssessment",
    "errors",
    "strengths",
    "goals",
    "feedback",
    "exercises",
  ],
};

// ---------------------------------------------------------------------------
// Ghép lệnh chấm đầy đủ gửi cho Gemini: lệnh tùy chỉnh của giáo viên +
// thông tin bài chấm + biểu điểm (nếu có) + quy tắc viết ngắn gọn đủ ý.
// ---------------------------------------------------------------------------

function buildPrompt(input: GradeInput): string {
  const lines: (string | null)[] = [
    input.prompt,
    "",
    "THÔNG TIN BÀI CHẤM:",
    `- Môn học: ${input.subject}`,
    `- Cấp học / lớp: ${input.level}`,
    input.studentName ? `- Học sinh: ${input.studentName}` : null,
    input.questionText?.trim()
      ? `- Đề bài / câu hỏi: ${input.questionText.trim()}`
      : "- Không có đề bài dạng chữ kèm theo.",
    input.questionImages.length > 0
      ? `- Có ${input.questionImages.length} ẢNH ĐỀ BÀI đính kèm ở đầu (được giới thiệu bằng dòng chữ "ẢNH ĐỀ BÀI ..."): đọc kỹ đề trong các ảnh này và dùng làm căn cứ chính để chấm, kết hợp với đề bài dạng chữ nếu có. TUYỆT ĐỐI không nhầm ảnh đề bài với bài làm: chỉ chấm các ảnh được giới thiệu là "BÀI LÀM của học sinh".`
      : "- Không có ảnh đề bài: nếu bài làm có chép đề, hãy dựa vào đó; nếu không, ghi chú rõ trong phần chép lại rằng chấm theo nội dung bài làm vì chưa có đề.",
    "",
    ...(input.rubric?.trim()
      ? [
          "BIỂU ĐIỂM / ĐÁP ÁN CHUẨN DO GIÁO VIÊN CUNG CẤP (bắt buộc chấm đúng theo biểu điểm này):",
          input.rubric.trim(),
          "Chấm đúng theo từng tiêu chí / ý và mức điểm của biểu điểm; maxScore bằng tổng điểm của biểu điểm. rubricAssessment: mỗi phần tử là một tiêu chí (tên, điểm đạt, điểm tối đa, nhận xét) — nhận xét mỗi tiêu chí đúng 1 câu ngắn, có dẫn chứng trích từ bài làm. steps cũng bám sát cấu trúc biểu điểm, comment mỗi ý đúng 1 câu.",
        ]
      : [
          "Không có biểu điểm: chấm theo thang điểm 10 và cách phân bổ điểm hợp lí với đề bài và cấp học; rubricAssessment để mảng rỗng.",
        ]),
    "",
    "YÊU CẦU VIẾT NGẮN GỌN NHƯNG ĐỦ Ý (bắt buộc, ưu tiên cao nhất về văn phong): mọi nhận xét viết ngắn, đi thẳng vào ý chính, KHÔNG lặp lại cùng một ý ở nhiều mục khác nhau, nhưng tuyệt đối không cắt mất ý chính — vẫn phải đủ: điểm mạnh cụ thể, lỗi chính kèm dẫn chứng, hướng khắc phục. Cụ thể: summary đúng 2 câu. comment trong steps và rubricAssessment: mỗi ý đúng 1 câu, có dẫn chứng trích từ bài làm. errors: tối đa 3 lỗi chính; description 1 câu kèm dẫn chứng trích nguyên văn (trong dấu ngoặc kép) và số lần lặp nếu lặp nhiều lần; fix 1 câu ngắn rõ cách sửa. strengths: 2–3 ý, mỗi ý 1 dòng ngắn, cụ thể, không khen chung chung. goals: 2–3 mục tiêu ngắn, mỗi mục 1 dòng, bám đúng lỗi vừa chấm. feedback gửi học sinh: 3–4 câu ngắn — làm tốt ở đâu, lỗi chính ở đâu, cần sửa thế nào, kèm một lời động viên ngắn; không lặp lại nội dung bảng điểm chi tiết. exercises: 2–3 bài tập tương tự nhưng nhắm đúng lỗi vừa mắc, kèm đáp án / gợi ý chấm ngắn.",
    "",
    "TUYỆT ĐỐI KHÔNG viết nhận xét, thư hay tin nhắn gửi phụ huynh trong bất kỳ mục nào của kết quả.",
    "",
    "Thứ tự ảnh: ĐỀ BÀI (nếu có) ở đầu, rồi các trang BÀI LÀM theo thứ tự. Đọc đề trước, chấm bài làm sau. Chép lại trung thực; chỗ không đọc rõ ghi [không đọc rõ], không đoán. Điểm từng ý không vượt điểm tối đa của ý; tổng điểm bằng tổng điểm các ý.",
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Giữ các con số Gemini trả về luôn nhất quán (không âm, không vượt trần). */
function normalizeResult(raw: GradingResult): GradingResult {
  const maxScore = clamp(raw.maxScore || 10, 0.25, 1000);
  const steps = (raw.steps ?? []).map((s) => {
    const m = clamp(s.maxScore, 0, maxScore);
    return { ...s, maxScore: m, score: clamp(s.score, 0, m) };
  });
  const rubricAssessment = (raw.rubricAssessment ?? []).map((c) => {
    const m = clamp(c.maxScore, 0, maxScore);
    return { ...c, maxScore: m, score: clamp(c.score, 0, m) };
  });
  return {
    transcription: raw.transcription ?? "",
    summary: raw.summary ?? "",
    totalScore: clamp(raw.totalScore, 0, maxScore),
    maxScore,
    steps,
    rubricAssessment,
    errors: (raw.errors ?? []).slice(0, 3),
    strengths: (raw.strengths ?? []).slice(0, 3),
    goals: (raw.goals ?? []).slice(0, 3),
    feedback: raw.feedback ?? "",
    exercises: raw.exercises ?? [],
  };
}

// ---------------------------------------------------------------------------
// Hàm chấm chính: gửi ảnh + lệnh chấm cho Gemini, nhận JSON có cấu trúc.
// ---------------------------------------------------------------------------

/** Mô hình Gemini đọc ảnh tốt và nhanh; đổi tại đây nếu muốn dùng bản Pro. */
export const GEMINI_MODEL = "gemini-2.5-flash";

/** Model dự phòng khi model chính quá tải hoặc không tìm thấy. */
export const GEMINI_FALLBACK_MODEL = "gemini-2.0-flash";

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Rút gọn lỗi gốc để hiển thị cho người dùng (tối đa ~300 ký tự). */
function shortDetail(e: unknown): string {
  const msg = errorMessage(e).replace(/\s+/g, " ").trim();
  return msg.length > 300 ? msg.slice(0, 297) + "..." : msg;
}

function isAuthError(msg: string): boolean {
  return /api[_ ]?key|401|403|PERMISSION/i.test(msg);
}

function isQuotaError(msg: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

function isRetryableError(msg: string): boolean {
  return /503|UNAVAILABLE|overloaded|404|NOT_FOUND|Failed to fetch|NetworkError|network/i.test(
    msg,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function authError(e: unknown): Error {
  return new Error(
    `Khóa API Gemini chưa đúng hoặc chưa được cấp quyền. Kiểm tra lại khóa trong AI Studio / file .env rồi chấm lại nhé. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

function quotaError(e: unknown): Error {
  return new Error(
    `Đã hết hạn mức miễn phí của khóa API Gemini trong lúc này. Đợi một lát rồi chấm lại, hoặc xem phần hạn mức trong HUONG-DAN.md. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

function genericError(e: unknown): Error {
  return new Error(
    `Chưa chấm được bài này. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

export async function gradeSubmission(
  input: GradeInput,
): Promise<GradingResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Chưa có khóa API Gemini. Nếu đang chạy trong Google AI Studio, app sẽ tự được cấp khóa. Nếu chạy ngoài AI Studio, hãy tạo file .env chứa GEMINI_API_KEY (xem HUONG-DAN.md).",
    );
  }
  if (input.images.length === 0) {
    throw new Error("Chưa có ảnh bài làm nào để chấm.");
  }

  const ai = new GoogleGenAI({ apiKey });

  // Các phần gửi đi: dòng giới thiệu xen kẽ ảnh để Gemini phân biệt rõ
  // ảnh ĐỀ BÀI với ảnh BÀI LÀM của học sinh.
  // QUAN TRỌNG — định dạng Blob của @google/genai: inlineData phải là
  // { data: string, mimeType: string }. Trường dữ liệu tên là "data",
  // KHÔNG phải "dataBase64". InlineImage nội bộ của app dùng "dataBase64"
  // nên phải ánh xạ sang "data" ở đây; gửi thẳng img sẽ khiến part ảnh
  // chỉ còn mimeType mà không có dữ liệu → Gemini trả 400
  // "Unable to process input image" (INVALID_ARGUMENT) ở mọi lượt chấm.
  const parts: (
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  )[] = [{ text: buildPrompt(input) }];
  input.questionImages.forEach((img, i) => {
    parts.push({
      text: `ẢNH ĐỀ BÀI ${i + 1} (tờ đề giáo viên chụp/tải lên — đây là ĐỀ, KHÔNG phải bài làm của học sinh):`,
    });
    parts.push({
      inlineData: { data: img.dataBase64, mimeType: img.mimeType },
    });
  });
  input.images.forEach((img, i) => {
    parts.push({
      text: `Trang ${i + 1} của BÀI LÀM của học sinh (phần cần chấm):`,
    });
    parts.push({
      inlineData: { data: img.dataBase64, mimeType: img.mimeType },
    });
  });

  const callModel = async (model: string): Promise<string | undefined> => {
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts }],
      config: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema,
      },
    });
    return response.text;
  };

  let text: string | undefined;
  try {
    text = await callModel(GEMINI_MODEL);
  } catch (e) {
    const msg = errorMessage(e);
    // Lỗi khóa sai / hết hạn mức: thử lại vô ích, báo ngay kèm chi tiết gốc.
    if (isAuthError(msg)) throw authError(e);
    if (isQuotaError(msg)) throw quotaError(e);
    if (!isRetryableError(msg)) throw genericError(e);
    // Lỗi quá tải / không thấy model / mạng: thử lại 1 lần sau ~2 giây.
    await sleep(2000);
    try {
      text = await callModel(GEMINI_MODEL);
    } catch (e2) {
      const msg2 = errorMessage(e2);
      if (isAuthError(msg2)) throw authError(e2);
      if (isQuotaError(msg2)) throw quotaError(e2);
      // Vẫn lỗi: thử 1 lần với model dự phòng trước khi báo lỗi.
      try {
        text = await callModel(GEMINI_FALLBACK_MODEL);
      } catch (e3) {
        const msg3 = errorMessage(e3);
        if (isAuthError(msg3)) throw authError(e3);
        if (isQuotaError(msg3)) throw quotaError(e3);
        throw genericError(e3);
      }
    }
  }

  if (!text) {
    throw new Error(
      "Gemini trả về kết quả trống. Bạn bấm chấm lại giúp mình nhé.",
    );
  }
  try {
    return normalizeResult(JSON.parse(text) as GradingResult);
  } catch {
    throw new Error(
      "Gemini trả về kết quả chưa đúng cấu trúc phiếu chấm. Bạn bấm chấm lại giúp mình nhé.",
    );
  }
}
