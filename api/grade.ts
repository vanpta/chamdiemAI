import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

export interface InlineImage {
  dataBase64: string;
  mimeType: string;
}

export interface GradeInput {
  studentName?: string;
  subject: string;
  level: string;
  prompt: string;
  questionText?: string;
  rubric?: string;
  questionImages: InlineImage[];
  images: InlineImage[];
}

export interface GradingStep {
  content: string;
  status: "correct" | "partial" | "wrong" | "missing";
  score: number;
  maxScore: number;
  comment: string;
}

export interface RubricCriterion {
  criterion: string;
  score: number;
  maxScore: number;
  comment: string;
}

export interface GradingError {
  type:
    | "knowledge"
    | "calculation"
    | "presentation"
    | "reasoning"
    | "language"
    | "other";
  description: string;
  fix: string;
}

export interface Exercise {
  question: string;
  answer: string;
}

export interface GradingResult {
  transcription: string;
  summary: string;
  totalScore: number;
  maxScore: number;
  steps: GradingStep[];
  rubricAssessment: RubricCriterion[];
  errors: GradingError[];
  strengths: string[];
  goals: string[];
  feedback: string;
  exercises: Exercise[];
}

const GEMINI_MODEL = "gemini-4-hydrogen";
const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";
const PRIMARY_TIMEOUT_MS = 22_000;
const FALLBACK_TIMEOUT_MS = 22_000;

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    transcription: {
      type: Type.STRING,
      description:
        "Tóm lược ngắn gọn nội dung bài làm của học sinh theo từng ý/bài (chép nguyên văn những câu hoặc phép tính quan trọng; chỗ không đọc rõ ghi [không đọc rõ]).",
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
            description:
              "correct=đúng, partial=thiếu ý, wrong=sai, missing=chưa làm.",
          },
          score: { type: Type.NUMBER, description: "Điểm đạt của ý này." },
          maxScore: {
            type: Type.NUMBER,
            description: "Điểm tối đa của ý này.",
          },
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
              'Mô tả lỗi trong 1 câu, kèm dẫn chứng trích nguyên văn từ bài làm (đặt trong dấu ngoặc kép) và số lần lặp nếu lỗi lặp nhiều lần.',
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
      description:
        "2–3 điểm sáng thật sự có trong bài, mỗi ý 1 dòng ngắn, cụ thể.",
    },
    goals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "2–3 mục tiêu cho tuần tới, mỗi mục 1 dòng, bám đúng lỗi vừa mắc.",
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
          question: {
            type: Type.STRING,
            description:
              'Nội dung đề bài tập (viết thẳng yêu cầu đề, KHÔNG tự thêm tiền tố "Bài 1:", "Bài tập 1:", "Câu 1:" ở đầu vì giao diện đã tự đánh số).',
          },
          answer: {
            type: Type.STRING,
            description:
              'Đáp án hoặc gợi ý chấm ngắn gọn cho giáo viên (KHÔNG tự thêm "Bài 1:" ở đầu).',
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
      : "- Không có ảnh đề bài: nếu bài làm có chép đề, hãy dựa vào đó; nếu không, ghi chú rõ trong phần tóm lược bài làm rằng chấm theo nội dung bài làm vì chưa có đề.",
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
    "YÊU CẦU VIẾT NGẮN GỌN NHƯNG ĐỦ Ý (bắt buộc, ưu tiên cao nhất về văn phong): mọi nhận xét viết ngắn, đi thẳng vào ý chính, KHÔNG lặp lại cùng một ý ở nhiều mục khác nhau, nhưng tuyệt đối không cắt mất ý chính — vẫn phải đủ: điểm mạnh cụ thể, lỗi chính kèm dẫn chứng, hướng khắc phục. Cụ thể: transcription tóm lược gọn theo từng ý/bài và trích nguyên văn các phép tính/câu quan trọng (tối đa ~120 từ). summary đúng 2 câu. comment trong steps và rubricAssessment: mỗi ý đúng 1 câu, có dẫn chứng trích từ bài làm. errors: tối đa 3 lỗi chính; description 1 câu kèm dẫn chứng trích nguyên văn (trong dấu ngoặc kép) và số lần lặp nếu lặp nhiều lần; fix 1 câu ngắn rõ cách sửa. strengths: 2–3 ý, mỗi ý 1 dòng ngắn, cụ thể, không khen chung chung. goals: 2–3 mục tiêu ngắn, mỗi mục 1 dòng, bám đúng lỗi vừa chấm. feedback gửi học sinh: 3–4 câu ngắn — làm tốt ở đâu, lỗi chính ở đâu, cần sửa thế nào, kèm một lời động viên ngắn; không lặp lại nội dung bảng điểm chi tiết. exercises: 2–3 bài tập tương tự nhưng nhắm đúng lỗi vừa mắc, kèm đáp án / gợi ý chấm ngắn.",
    "",
    "TUYỆT ĐỐI KHÔNG viết nhận xét, thư hay tin nhắn gửi phụ huynh trong bất kỳ mục nào của kết quả.",
    "",
    "ĐỊNH DẠNG CÔNG THỨC TOÁN HỌC CHUẨN SÁCH GIÁO KHOA (bắt buộc khi bài có biểu thức toán/lí/hóa): mọi biểu thức hoặc công thức toán học (lũy thừa, căn thức, phân số, phương trình, góc, vectơ, hệ phương trình) phải đặt trọn vẹn trong cặp dấu $...$ theo chuẩn LaTeX — ví dụ: $2^3$, $x^{n+1}$, $\\sqrt{x + 1}$, $\\sqrt[3]{27}$, $\\frac{3}{4}$, $\\frac{x + 1}{2}$, $\\widehat{ABC} = 90^\\circ$, $\\overrightarrow{AB}$, $\\begin{cases} x + y = 3 \\\\ x - y = 1 \\end{cases}$. Luôn dùng \\frac{tử}{mẫu} cho phân số (không viết dạng a/b trong công thức) và \\sqrt{biểu thức} cho căn thức. Riêng điểm số (ví dụ: 8/10) và ngày tháng (ví dụ: 05/12/2026) giữ nguyên dạng chữ thường, KHÔNG đặt trong $...$.",
    "",
    "Thứ tự ảnh: ĐỀ BÀI (nếu có) ở đầu, rồi các trang BÀI LÀM theo thứ tự. Đọc đề trước, chấm bài làm sau. Chỗ không đọc rõ ghi [không đọc rõ], không đoán. Điểm từng ý không vượt điểm tối đa của ý; tổng điểm bằng tổng điểm các ý.",
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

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

export function readErrorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function shortDetail(e: unknown): string {
  let msg = readErrorMessage(e).trim();
  for (let i = 0; i < 3; i++) {
    if (!msg.startsWith("{")) break;
    try {
      const parsed = JSON.parse(msg) as {
        error?: { code?: number; status?: string; message?: string } | string;
        message?: string;
      };
      if (parsed.error && typeof parsed.error === "object") {
        const inner = parsed.error.message ?? "";
        const prefix = [parsed.error.code, parsed.error.status]
          .filter(Boolean)
          .join(" ");
        msg = inner.startsWith("{")
          ? inner
          : prefix && inner
            ? `${prefix}: ${inner}`
            : inner || prefix || msg;
      } else if (typeof parsed.error === "string") {
        msg = parsed.error;
      } else if (typeof parsed.message === "string") {
        msg = parsed.message;
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  const clean = msg.replace(/\s+/g, " ").trim();
  return clean.length > 220 ? clean.slice(0, 217) + "..." : clean;
}

function isAuthError(msg: string): boolean {
  return /api[_ ]?key|401|403|PERMISSION/i.test(msg);
}

function isQuotaError(msg: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

function isRetryableError(msg: string): boolean {
  return /503|UNAVAILABLE|overloaded|404|NOT_FOUND|Failed to fetch|NetworkError|network|timeout|aborted|TimeoutError|AbortError/i.test(
    msg,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function authError(e: unknown): Error {
  return new Error(
    `Khóa API Gemini chưa đúng hoặc chưa được cấp quyền. Kiểm tra lại GEMINI_API_KEY trong Settings > Secrets (hoặc Environment Variables trên Vercel / file .env) rồi chấm lại nhé. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

function quotaError(e: unknown): Error {
  return new Error(
    `Đã hết hạn mức miễn phí của khóa API Gemini trong lúc này. Đợi một lát rồi chấm lại, hoặc xem phần hạn mức trong HUONG-DAN.md. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

function overloadError(e: unknown): Error {
  return new Error(
    `Máy chủ Gemini hiện đang quá tải tạm thời (503) ở mọi model dự phòng. Cô đợi vài phút rồi bấm chấm lại nhé. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

function genericError(e: unknown): Error {
  return new Error(
    `Chưa chấm được bài này. Chi tiết lỗi từ Gemini: ${shortDetail(e)}`,
  );
}

export async function gradeOnServer(
  input: GradeInput,
  onProgress?: () => void,
): Promise<GradingResult> {
  if (!Array.isArray(input?.images) || input.images.length === 0) {
    throw new Error("Chưa có ảnh bài làm nào để chấm.");
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Chưa có khóa API Gemini. Nếu chạy trong Google AI Studio, kiểm tra khóa trong Settings > Secrets. Nếu triển khai trên Vercel, vào Project Settings > Environment Variables để thêm GEMINI_API_KEY rồi Redeploy.",
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const parts: (
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  )[] = [{ text: buildPrompt(input) }];

  (input.questionImages ?? []).forEach((img, i) => {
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

  const callModel = async (
    model: string,
    timeoutMs: number,
  ): Promise<string> => {
    const config: {
      responseMimeType: string;
      responseSchema: typeof responseSchema;
      abortSignal: AbortSignal;
      thinkingConfig?: { thinkingLevel: ThinkingLevel };
    } = {
      responseMimeType: "application/json",
      responseSchema,
      abortSignal: AbortSignal.timeout(timeoutMs),
    };

    if (model === GEMINI_MODEL) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    const stream = await ai.models.generateContentStream({
      model,
      contents: [{ role: "user", parts }],
      config,
    });

    let fullText = "";
    for await (const chunk of stream) {
      if (chunk.text) {
        fullText += chunk.text;
        onProgress?.();
      }
    }
    return fullText;
  };

  // Hạn mức miễn phí của Gemini tính riêng cho từng model: một model hết
  // lượt (429) thì các model khác vẫn còn lượt. Hàm này lần lượt thử các
  // model phụ trước khi chịu báo hết hạn mức.
  const EXTRA_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
  ];
  const tryExtraModels = async (firstError: unknown): Promise<string> => {
    let lastError: unknown = firstError;
    for (const m of EXTRA_MODELS) {
      try {
        return await callModel(m, 15_000);
      } catch (eX) {
        const msgX = readErrorMessage(eX);
        console.warn(`[gradeOnServer] ${m} failed:`, shortDetail(eX));
        if (isAuthError(msgX)) throw authError(eX);
        lastError = eX;
      }
    }
    const lastMsg = readErrorMessage(lastError);
    if (isQuotaError(lastMsg)) throw quotaError(lastError);
    if (/503|UNAVAILABLE|overloaded/i.test(lastMsg)) throw overloadError(lastError);
    throw genericError(lastError);
  };

  let text: string;
  try {
    text = await callModel(GEMINI_MODEL, PRIMARY_TIMEOUT_MS);
  } catch (e) {
    const msg = readErrorMessage(e);
    console.warn(`[gradeOnServer] ${GEMINI_MODEL} failed:`, shortDetail(e));
    if (isAuthError(msg)) throw authError(e);
    if (isQuotaError(msg)) {
      // Model chính hết hạn mức: chuyển sang model dự phòng, rồi lần lượt
      // các model phụ (mỗi model có hạn mức riêng) trước khi báo hết lượt.
      try {
        text = await callModel(GEMINI_FALLBACK_MODEL, FALLBACK_TIMEOUT_MS);
      } catch (e2) {
        const msg2 = readErrorMessage(e2);
        console.warn(
          `[gradeOnServer] ${GEMINI_FALLBACK_MODEL} failed:`,
          shortDetail(e2),
        );
        if (isAuthError(msg2)) throw authError(e2);
        text = await tryExtraModels(e2);
      }
    } else if (!isRetryableError(msg)) {
      throw genericError(e);
    } else {
      // Chuyển ngay sang mô hình dự phòng tốc độ cao để tránh chờ lâu / hết giờ trên Vercel.
      try {
        text = await callModel(GEMINI_FALLBACK_MODEL, FALLBACK_TIMEOUT_MS);
      } catch (e2) {
        const msg2 = readErrorMessage(e2);
        console.warn(
          `[gradeOnServer] ${GEMINI_FALLBACK_MODEL} attempt 1 failed:`,
          shortDetail(e2),
        );
        if (isAuthError(msg2)) throw authError(e2);
        if (isQuotaError(msg2)) {
          text = await tryExtraModels(e2);
        } else if (!isRetryableError(msg2)) {
          throw new Error(
            `Chưa chấm được bài này. Chi tiết lỗi từ Gemini (${GEMINI_MODEL}: ${shortDetail(e)} | ${GEMINI_FALLBACK_MODEL}: ${shortDetail(e2)})`,
          );
        } else {
          await sleep(800);
          try {
            text = await callModel(GEMINI_FALLBACK_MODEL, 15_000);
          } catch (e3) {
            const msg3 = readErrorMessage(e3);
            console.warn(
              `[gradeOnServer] ${GEMINI_FALLBACK_MODEL} attempt 2 failed:`,
              shortDetail(e3),
            );
            if (isAuthError(msg3)) throw authError(e3);
            if (isQuotaError(msg3) || isRetryableError(msg3)) {
              // Hết hạn mức HOẶC quá tải 503 ở cả hai model chính: vẫn còn
              // các model phụ chưa thử — chuyển sang đó trước khi báo lỗi.
              text = await tryExtraModels(e3);
            } else {
              throw new Error(
                `Chưa chấm được bài này. Chi tiết lỗi từ Gemini (${GEMINI_MODEL}: ${shortDetail(e)} | ${GEMINI_FALLBACK_MODEL}: ${shortDetail(e3)})`,
              );
            }
          }
        }
      }
    }
  }

  if (!text.trim()) {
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

export interface ServerlessRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
}

export interface ServerlessResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  write?: (chunk: string) => boolean;
  end: (chunk?: string) => void;
  status?: (code: number) => ServerlessResponse;
  json?: (payload: unknown) => void;
}

function sendJson(
  res: ServerlessResponse,
  statusCode: number,
  payload: unknown,
): void {
  if (typeof res.status === "function") {
    const statusRes = res.status(statusCode);
    if (typeof statusRes?.json === "function") {
      statusRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string {
  if (!headers) return "";
  const val = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(val) ? val.join(",") : (val ?? "");
}

async function parseRequestBody(req: ServerlessRequest): Promise<GradeInput> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") {
      return JSON.parse(req.body) as GradeInput;
    }
    if (typeof req.body === "object") {
      return req.body as GradeInput;
    }
  }

  const iterator = req[Symbol.asyncIterator];
  if (!iterator) {
    throw new Error("Dữ liệu gửi lên không hợp lệ.");
  }
  const chunks: Uint8Array[] = [];
  const encoder = new TextEncoder();
  for await (const chunk of req as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
  }
  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const raw = new TextDecoder().decode(merged).trim();
  if (!raw) {
    throw new Error("Chưa có dữ liệu bài làm được gửi lên.");
  }
  return JSON.parse(raw) as GradeInput;
}

export async function handleGradeHttp(
  req: ServerlessRequest,
  res: ServerlessResponse,
): Promise<void> {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "POST, OPTIONS");
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    sendJson(res, 405, {
      error: "Phương thức không hợp lệ. Vui lòng gửi POST tới /api/grade.",
    });
    return;
  }

  const wantsStream =
    getHeader(req.headers, "accept").includes("application/x-ndjson") &&
    typeof res.write === "function";

  let input: GradeInput;
  try {
    input = await parseRequestBody(req);
  } catch (e) {
    sendJson(res, 400, { error: readErrorMessage(e) });
    return;
  }

  if (!Array.isArray(input?.images) || input.images.length === 0) {
    sendJson(res, 400, { error: "Chưa có ảnh bài làm nào để chấm." });
    return;
  }

  if (wantsStream && res.write) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.write('{"type":"status","step":"grading"}\n');

    let lastWriteAt = Date.now();
    const heartbeat = setInterval(() => {
      if (Date.now() - lastWriteAt >= 1800) {
        try {
          res.write?.('{"type":"ping"}\n');
          lastWriteAt = Date.now();
        } catch {
          // ignore broken pipe
        }
      }
    }, 1000);

    try {
      const result = await gradeOnServer(input, () => {
        if (Date.now() - lastWriteAt >= 1500) {
          try {
            res.write?.('{"type":"ping"}\n');
            lastWriteAt = Date.now();
          } catch {
            // ignore broken pipe
          }
        }
      });
      res.write(`${JSON.stringify({ type: "result", data: result })}\n`);
      res.end();
    } catch (e) {
      res.write(
        `${JSON.stringify({ type: "error", error: readErrorMessage(e) })}\n`,
      );
      res.end();
    } finally {
      clearInterval(heartbeat);
    }
    return;
  }

  try {
    const result = await gradeOnServer(input);
    sendJson(res, 200, result);
  } catch (e) {
    const msg = readErrorMessage(e);
    const status = msg.includes("Chưa có ảnh") ? 400 : 500;
    sendJson(res, status, { error: msg });
  }
}

export default handleGradeHttp;
