// ============================================================================
// math.ts — Bộ phân tích & dựng công thức toán học chuẩn sách giáo khoa:
//   - Phân số xếp dọc: tử số ở trên, gạch ngang, mẫu số ở dưới (căn giữa chuẩn)
//   - Căn thức có nét móc + gạch ngang liền mạch bao trùm toàn bộ biểu thức
//   - Số mũ / chỉ số dưới đúng vị trí, không hiển thị kí hiệu ^ hoặc _
//   - Góc (\widehat{ABC}), vectơ (\overrightarrow{AB}), hệ phương trình (\begin{cases})
//   - Ký tự biến số in nghiêng chuẩn serif (x, y, a, b...), số & hàm in đứng
// Hỗ trợ cả cú pháp LaTeX ($...$, \frac, \sqrt, ^{...}) lẫn dạng văn bản
// phổ thông (x^2, 2^(n+1), sqrt(...), √(...), (a+b)/c, a/b) mà không làm
// hỏng ngày tháng (05/12/2026) hay tỉ số điểm (8/10).
// ============================================================================

export type MathNode =
  | { type: "text"; value: string }
  | { type: "var"; value: string }
  | { type: "upright"; value: string }
  | { type: "sup"; exp: MathNode[] }
  | { type: "sub"; sub: MathNode[] }
  | { type: "frac"; num: MathNode[]; den: MathNode[] }
  | { type: "sqrt"; index?: MathNode[]; body: MathNode[] }
  | { type: "overline"; body: MathNode[] }
  | { type: "vec"; body: MathNode[]; dir?: "left" | "right" }
  | { type: "hat"; body: MathNode[] }
  | { type: "cases"; rows: MathNode[][] }
  | { type: "expr"; children: MathNode[] }
  | { type: "group"; children: MathNode[] };

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁺": "+",
  "⁻": "−",
  "⁼": "=",
  "⁽": "(",
  "⁾": ")",
  "ⁿ": "n",
  "ⁱ": "i",
};

const SUBSCRIPT_MAP: Record<string, string> = {
  "₀": "0",
  "₁": "1",
  "₂": "2",
  "₃": "3",
  "₄": "4",
  "₅": "5",
  "₆": "6",
  "₇": "7",
  "₈": "8",
  "₉": "9",
  "₊": "+",
  "₋": "−",
  "₌": "=",
  "₍": "(",
  "₎": ")",
};

const LATEX_SYMBOLS: Record<string, string> = {
  times: " × ",
  cdot: " · ",
  div: " : ",
  pm: " ± ",
  mp: " ∓ ",
  le: " ≤ ",
  leq: " ≤ ",
  leqslant: " ≤ ",
  ge: " ≥ ",
  geq: " ≥ ",
  geqslant: " ≥ ",
  ne: " ≠ ",
  neq: " ≠ ",
  approx: " ≈ ",
  cong: " ≅ ",
  equiv: " ≡ ",
  sim: " ~ ",
  simeq: " ≃ ",
  propto: " ∝ ",
  infty: "∞",
  pi: "π",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  Delta: "Δ",
  epsilon: "ε",
  varepsilon: "ε",
  theta: "θ",
  vartheta: "θ",
  lambda: "λ",
  mu: "μ",
  rho: "ρ",
  sigma: "σ",
  phi: "φ",
  varphi: "φ",
  omega: "ω",
  Omega: "Ω",
  angle: "∠",
  measuredangle: "∡",
  triangle: "△",
  perp: " ⊥ ",
  parallel: " ∥ ",
  in: " ∈ ",
  notin: " ∉ ",
  subset: " ⊂ ",
  subseteq: " ⊆ ",
  supset: " ⊃ ",
  supseteq: " ⊇ ",
  cup: " ∪ ",
  cap: " ∩ ",
  setminus: " \\ ",
  emptyset: "∅",
  varnothing: "∅",
  forall: "∀",
  exists: "∃",
  therefore: " ⇒ ",
  because: " ∵ ",
  Rightarrow: " ⇒ ",
  Leftarrow: " ⇐ ",
  Leftrightarrow: " ⇔ ",
  implies: " ⇒ ",
  iff: " ⇔ ",
  rightarrow: " → ",
  to: " → ",
  leftarrow: " ← ",
  leftrightarrow: " ↔ ",
  mapsto: " ↦ ",
  int: "∫",
  sum: "∑",
  prod: "∏",
  partial: "∂",
  nabla: "∇",
  circ: "°",
  degree: "°",
  prime: "′",
  dots: "…",
  ldots: "…",
  cdots: "⋯",
  vdots: "⋮",
  quad: "  ",
  qquad: "    ",
};

const LATEX_FUNCTIONS = new Set([
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "log",
  "ln",
  "lg",
  "lim",
  "max",
  "min",
  "sup",
  "inf",
  "gcd",
  "lcm",
  "det",
  "exp",
  "mod",
  "arg",
  "deg",
]);

const IGNORED_DIRECTIVES = new Set([
  "displaystyle",
  "textstyle",
  "scriptstyle",
  "scriptscriptstyle",
  "limits",
  "nolimits",
  "big",
  "Big",
  "bigg",
  "Bigg",
]);

/**
 * Khôi phục một số lệnh LaTeX bị lỗi escape trong JSON (ví dụ AI viết `\frac`
 * thay vì `\\frac` khiến JSON.parse biến `\f` thành `\x0c`).
 */
function recoverEscapedLatex(input: string): string {
  return input
    .replace(/\x0c(rac|orall)\b/g, "\\f$1")
    .replace(/\x08(ar|eta|egin|inom)\b/g, "\\b$1")
    .replace(/\r(ight|ho)\b/g, "\\r$1")
    .replace(/\t(frac|imes|ext|heta|riangle|an\b|o\b)/g, "\\t$1");
}

function readBalanced(
  str: string,
  start: number,
  openChar: string,
  closeChar: string,
): { content: string; nextIndex: number } | null {
  if (str[start] !== openChar) return null;
  let depth = 0;
  for (let i = start; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) {
      i++;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return { content: str.slice(start + 1, i), nextIndex: i + 1 };
      }
    }
  }
  return null;
}

function skipSpaces(str: string, idx: number): number {
  while (idx < str.length && (str[idx] === " " || str[idx] === "\t")) idx++;
  return idx;
}

function readLatexArg(
  str: string,
  start: number,
): { content: string; nextIndex: number } | null {
  const i = skipSpaces(str, start);
  if (i >= str.length) return null;
  if (str[i] === "{") return readBalanced(str, i, "{", "}");
  if (str[i] === "(") return readBalanced(str, i, "(", ")");
  if (str[i] === "\\") {
    const m = str.slice(i).match(/^\\[a-zA-Z]+/);
    if (m) return { content: m[0], nextIndex: i + m[0].length };
  }
  return { content: str[i], nextIndex: i + 1 };
}

function readScriptContent(
  str: string,
  start: number,
): { content: string; nextIndex: number } | null {
  const i = skipSpaces(str, start);
  if (i >= str.length) return null;
  if (str[i] === "{") return readBalanced(str, i, "{", "}");
  if (str[i] === "(") return readBalanced(str, i, "(", ")");
  if (str[i] === "\\") {
    const m = str.slice(i).match(/^\\[a-zA-Z]+/);
    if (m) return { content: m[0], nextIndex: i + m[0].length };
  }
  const m = str.slice(i).match(/^(?:-?\d+(?:[.,]\d+)?|[a-zA-Z])/);
  if (m) return { content: m[0], nextIndex: i + m[0].length };
  return null;
}

function pushText(nodes: MathNode[], value: string) {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.value += value;
  } else {
    nodes.push({ type: "text", value });
  }
}

function unwrapOuterGroup(node: MathNode): MathNode[] {
  if (node.type === "group") return node.children;
  return [node];
}

function isSimpleMathGroupContent(content: string): boolean {
  if (!content.trim() || content.length > 90) return false;
  if (/[\n]/.test(content)) return false;
  // Tránh nhận nhầm cụm chú thích tiếng Việt trong ngoặc thành tử/mẫu phân số.
  if (
    /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]{2,}/i.test(
      content,
    )
  ) {
    return false;
  }
  return /[0-9a-zA-Z\\√∛∜]/.test(content);
}

/** Đọc `\begin{cases} ... \end{cases}` trả về từng dòng biểu thức. */
function readBeginCases(
  str: string,
  start: number,
): { rows: string[]; nextIndex: number } | null {
  const prefix = "\\begin{cases}";
  if (!str.startsWith(prefix, start)) return null;
  const endTag = "\\end{cases}";
  let i = start + prefix.length;
  let depth = 1;
  while (i < str.length) {
    if (str.startsWith(prefix, i)) {
      depth++;
      i += prefix.length;
      continue;
    }
    if (str.startsWith(endTag, i)) {
      depth--;
      if (depth === 0) {
        const body = str.slice(start + prefix.length, i);
        const rows = splitCasesRows(body);
        return { rows, nextIndex: i + endTag.length };
      }
      i += endTag.length;
      continue;
    }
    i++;
  }
  return null;
}

function splitCasesRows(body: string): string[] {
  const rows: string[] = [];
  let current = "";
  let braceDepth = 0;
  let nestedCases = 0;
  for (let i = 0; i < body.length; i++) {
    if (body.startsWith("\\begin{cases}", i)) nestedCases++;
    else if (body.startsWith("\\end{cases}", i) && nestedCases > 0) nestedCases--;

    const ch = body[i];
    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    if (
      braceDepth === 0 &&
      nestedCases === 0 &&
      ch === "\\" &&
      body[i + 1] === "\\"
    ) {
      if (current.trim()) rows.push(current.trim());
      current = "";
      i++;
      continue;
    }
    current += ch;
  }
  if (current.trim()) rows.push(current.trim());
  return rows;
}

/** Đọc căn thức dạng `sqrt(...)`, `√(...)`, `√{...}`, `√x`, `∛...`, `∜...`. */
function tryReadPlainRoot(
  str: string,
  pos: number,
  formatMath: boolean,
): { node: MathNode; nextIndex: number } | null {
  if (str.startsWith("sqrt(", pos) || str.startsWith("√(", pos) || str.startsWith("√{", pos)) {
    const openIdx = str[pos] === "√" ? pos + 1 : pos + 4;
    const openChar = str[openIdx];
    const closeChar = openChar === "{" ? "}" : ")";
    const arg = readBalanced(str, openIdx, openChar, closeChar);
    if (arg) {
      return {
        node: { type: "sqrt", body: parseMathExpr(arg.content, formatMath) },
        nextIndex: arg.nextIndex,
      };
    }
  }

  const ch = str[pos];
  if (ch === "√" || ch === "∛" || ch === "∜") {
    const indexNodes: MathNode[] | undefined =
      ch === "∛"
        ? [{ type: "text", value: "3" }]
        : ch === "∜"
          ? [{ type: "text", value: "4" }]
          : undefined;
    const after = pos + 1;
    if (str[after] === "(" || str[after] === "{") {
      const closeChar = str[after] === "{" ? "}" : ")";
      const arg = readBalanced(str, after, str[after], closeChar);
      if (arg) {
        return {
          node: {
            type: "sqrt",
            index: indexNodes,
            body: parseMathExpr(arg.content, formatMath),
          },
          nextIndex: arg.nextIndex,
        };
      }
    }
    const m = str.slice(after).match(/^(?:\d+(?:[.,]\d+)?|[a-zA-Z](?:_(?:\{[^}]+\}|\d+))?)/);
    if (m) {
      return {
        node: {
          type: "sqrt",
          index: indexNodes,
          body: parseMathExpr(m[0], formatMath),
        },
        nextIndex: after + m[0].length,
      };
    }
  }
  return null;
}

/** Đọc mẫu số đứng ngay sau `/` trong chế độ toán học. */
function tryReadDenominator(
  str: string,
  denStart: number,
  formatMath: boolean,
): { nodes: MathNode[]; nextIndex: number } | null {
  if (denStart >= str.length) return null;

  if (str[denStart] === "(") {
    const grp = readBalanced(str, denStart, "(", ")");
    if (grp) {
      return { nodes: parseMathExpr(grp.content, formatMath), nextIndex: grp.nextIndex };
    }
  }
  if (str[denStart] === "{") {
    const grp = readBalanced(str, denStart, "{", "}");
    if (grp) {
      return { nodes: parseMathExpr(grp.content, formatMath), nextIndex: grp.nextIndex };
    }
  }
  if (str.startsWith("\\sqrt", denStart)) {
    let pos = skipSpaces(str, denStart + 5);
    let indexNodes: MathNode[] | undefined;
    if (str[pos] === "[") {
      const idxArg = readBalanced(str, pos, "[", "]");
      if (idxArg) {
        indexNodes = parseMathExpr(idxArg.content, formatMath);
        pos = idxArg.nextIndex;
      }
    }
    const bodyArg = readLatexArg(str, pos);
    if (bodyArg) {
      return {
        nodes: [
          {
            type: "sqrt",
            index: indexNodes,
            body: parseMathExpr(bodyArg.content, formatMath),
          },
        ],
        nextIndex: bodyArg.nextIndex,
      };
    }
  }
  const plainRoot = tryReadPlainRoot(str, denStart, formatMath);
  if (plainRoot) {
    return { nodes: [plainRoot.node], nextIndex: plainRoot.nextIndex };
  }

  // Hệ số đứng trước căn thức, ví dụ: 2\sqrt{3}, 2√3, 3\pi
  const coeffRootMatch = str
    .slice(denStart)
    .match(/^(\d+(?:[.,]\d+)?)\s*(?=\\sqrt|sqrt\(|[√∛∜]|\\pi\b)/);
  if (coeffRootMatch) {
    const coeffEnd = denStart + coeffRootMatch[0].length;
    if (str.startsWith("\\pi", coeffEnd)) {
      return {
        nodes: parseMathExpr(coeffRootMatch[1] + "\\pi", formatMath),
        nextIndex: coeffEnd + 3,
      };
    }
    const tail = tryReadDenominator(str, coeffEnd, formatMath);
    if (tail) {
      return {
        nodes: [...parseMathExpr(coeffRootMatch[1], formatMath), ...tail.nodes],
        nextIndex: tail.nextIndex,
      };
    }
  }

  if (str.startsWith("\\pi", denStart) || str.startsWith("\\Delta", denStart)) {
    const cmd = str.startsWith("\\pi", denStart) ? "\\pi" : "\\Delta";
    return { nodes: parseMathExpr(cmd, formatMath), nextIndex: denStart + cmd.length };
  }

  const termMatch = str
    .slice(denStart)
    .match(
      /^(?:[a-zA-Z0-9πΔ]+(?:[.,]\d+)?(?:_(?:\{[^}]*\}|\([^)]*\)|\d+|[a-zA-Z]))?(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?)/,
    );
  if (termMatch) {
    return {
      nodes: parseMathExpr(termMatch[0], formatMath),
      nextIndex: denStart + termMatch[0].length,
    };
  }
  return null;
}

/**
 * Rút phần tử số đứng ngay trước dấu `/` từ danh sách `nodes` đang dựng.
 * Hỗ trợ: `(a+b)`, `{...}`, `a^2`, `a_1`, `a_1^2`, `\sqrt{x}`, `2\sqrt{3}`, `3x`, `π`.
 */
function extractNumeratorBeforeSlash(nodes: MathNode[]): MathNode[] | null {
  if (nodes.length === 0) return null;
  const last = nodes[nodes.length - 1];

  if (last.type === "group") {
    const popped = nodes.pop()!;
    const inner = unwrapOuterGroup(popped);
    const firstInner = inner[0];
    const lastInner = inner[inner.length - 1];
    if (
      inner.length >= 2 &&
      firstInner?.type === "text" &&
      firstInner.value === "(" &&
      lastInner?.type === "text" &&
      lastInner.value === ")"
    ) {
      return inner.slice(1, -1);
    }
    return inner;
  }

  if (last.type === "sqrt" || last.type === "overline" || last.type === "vec" || last.type === "hat") {
    const rootNode = nodes.pop()!;
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type === "text") {
      const trimmed = prev.value.replace(/\s+$/, "");
      const coeffMatch = trimmed.match(/([0-9a-zA-Z.,]+)$/);
      if (coeffMatch) {
        prev.value = trimmed.slice(0, trimmed.length - coeffMatch[1].length);
        if (!prev.value) nodes.pop();
        return [{ type: "text", value: coeffMatch[1] }, rootNode];
      }
    }
    return [rootNode];
  }

  if (last.type === "sup" || last.type === "sub") {
    const collected: MathNode[] = [nodes.pop()!];
    while (
      nodes.length > 0 &&
      (nodes[nodes.length - 1].type === "sup" || nodes[nodes.length - 1].type === "sub")
    ) {
      collected.unshift(nodes.pop()!);
    }
    const base = nodes[nodes.length - 1];
    if (base && base.type === "text") {
      const m = base.value.match(/([a-zA-Z0-9πΔ.,]+)$/);
      if (m) {
        base.value = base.value.slice(0, base.value.length - m[1].length);
        if (!base.value) nodes.pop();
        return [{ type: "text", value: m[1] }, ...collected];
      }
    } else if (base && (base.type === "var" || base.type === "sqrt")) {
      return [nodes.pop()!, ...collected];
    }
    nodes.push(...collected);
    return null;
  }

  if (last.type === "text") {
    const trimmedEnd = last.value.replace(/\s+$/, "");
    const m = trimmedEnd.match(/([a-zA-Z0-9πΔ]+(?:[.,]\d+)?)$/);
    if (m) {
      last.value = trimmedEnd.slice(0, trimmedEnd.length - m[1].length);
      if (!last.value) nodes.pop();
      return [{ type: "text", value: m[1] }];
    }
  }

  return null;
}

const MATH_UPRIGHT_WORDS = new Set([
  "cm",
  "dm",
  "mm",
  "km",
  "hm",
  "dam",
  "kg",
  "hg",
  "dag",
  "mg",
  "gam",
  "ml",
  "mL",
  "dl",
  "lit",
  "mol",
  "rad",
  "deg",
  "Hz",
  "kHz",
  "MHz",
  "kW",
  "MW",
  "kWh",
  "eV",
  "va",
  "hay",
  "hoac",
  "voi",
  "khi",
  "neu",
  "thi",
  "suy",
  "ra",
  "ma",
  "la",
  "co",
  "khong",
  "dx",
  "dy",
  "dz",
  "dt",
  "du",
  "dv",
]);

/**
 * Định dạng text trong chế độ toán học chuẩn sách giáo khoa:
 *   - Dấu trừ ASCII `-` thành dấu trừ toán học `−` (`\u2212`)
 *   - Dấu `*` thành dấu nhân giữa dòng `·`
 *   - Biến đơn hoặc tích đại số chữ thường (`x`, `y`, `ac`, `xy`) thành node `var` (in nghiêng serif)
 *   - Tên hàm (`sin`, `cos`), đơn vị (`cm`, `kg`), đoạn thẳng viết hoa (`AB`, `ABC`), từ tiếng Việt thành `upright`
 */
function formatMathModeNodes(nodes: MathNode[]): MathNode[] {
  const out: MathNode[] = [];
  for (const node of nodes) {
    if (node.type !== "text") {
      out.push(node);
      continue;
    }
    const normalized = node.value
      .replace(/-/g, "−")
      .replace(/\*/g, " · ")
      .replace(/ {2,}/g, " ");
    const tokenRe = /[a-zA-ZÀ-ỹ]+|[^a-zA-ZÀ-ỹ]+/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(normalized)) !== null) {
      const seg = m[0];
      if (!/^[a-zA-ZÀ-ỹ]+$/.test(seg)) {
        pushText(out, seg);
      } else if (
        LATEX_FUNCTIONS.has(seg) ||
        MATH_UPRIGHT_WORDS.has(seg) ||
        /[À-ỹ]/.test(seg) ||
        /^[A-Z]{2,}$/.test(seg)
      ) {
        out.push({ type: "upright", value: seg });
      } else if (/^(?:[a-zA-Z]|[a-z]{2,3})$/.test(seg)) {
        out.push({ type: "var", value: seg });
      } else {
        out.push({ type: "upright", value: seg });
      }
    }
  }
  return out;
}

/**
 * Phân tích nội dung bên trong cặp dấu toán học ($...$, \(...\)) hoặc
 * biểu thức con (bên trong \frac, \sqrt, số mũ).
 */
export function parseMathExpr(input: string, formatMath = true): MathNode[] {
  const cleanInput = recoverEscapedLatex(input);
  const nodes: MathNode[] = [];
  let i = 0;

  while (i < cleanInput.length) {
    const ch = cleanInput[i];

    // Gom nhiều khoảng trắng liên tiếp
    if (ch === " " || ch === "\t") {
      while (i < cleanInput.length && (cleanInput[i] === " " || cleanInput[i] === "\t")) i++;
      pushText(nodes, " ");
      continue;
    }

    // \begin{cases} ... \end{cases}
    if (cleanInput.startsWith("\\begin{cases}", i)) {
      const casesRes = readBeginCases(cleanInput, i);
      if (casesRes) {
        nodes.push({
          type: "cases",
          rows: casesRes.rows.map((r) => parseMathExpr(r, formatMath)),
        });
        i = casesRes.nextIndex;
        continue;
      }
    }

    // \left và \right delimiters
    if (cleanInput.startsWith("\\left", i)) {
      i += 5;
      i = skipSpaces(cleanInput, i);
      if (cleanInput[i] === ".") i++;
      else if (cleanInput.startsWith("\\{", i)) {
        pushText(nodes, "{");
        i += 2;
      } else if (i < cleanInput.length) {
        pushText(nodes, cleanInput[i]);
        i++;
      }
      continue;
    }
    if (cleanInput.startsWith("\\right", i)) {
      i += 6;
      i = skipSpaces(cleanInput, i);
      if (cleanInput[i] === ".") i++;
      else if (cleanInput.startsWith("\\}", i)) {
        pushText(nodes, "}");
        i += 2;
      } else if (i < cleanInput.length) {
        pushText(nodes, cleanInput[i]);
        i++;
      }
      continue;
    }

    // Lệnh LaTeX
    if (ch === "\\") {
      if (i + 1 < cleanInput.length && "{}%$&_# ".includes(cleanInput[i + 1])) {
        const esc = cleanInput[i + 1];
        pushText(nodes, esc === " " ? " " : esc);
        i += 2;
        continue;
      }
      if (i + 1 < cleanInput.length && ",;:!".includes(cleanInput[i + 1])) {
        pushText(nodes, cleanInput[i + 1] === "!" ? "" : " ");
        i += 2;
        continue;
      }
      if (i + 1 < cleanInput.length && cleanInput[i + 1] === "\\") {
        pushText(nodes, "\n");
        i += 2;
        continue;
      }

      const cmdMatch = cleanInput.slice(i + 1).match(/^[a-zA-Z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        i += 1 + cmd.length;

        if (IGNORED_DIRECTIVES.has(cmd)) {
          continue;
        }

        if (cmd === "hspace" || cmd === "vspace" || cmd === "phantom") {
          const arg = readLatexArg(cleanInput, i);
          if (arg) i = arg.nextIndex;
          if (cmd === "hspace") pushText(nodes, " ");
          continue;
        }

        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          const numArg = readLatexArg(cleanInput, i);
          if (numArg) {
            const denArg = readLatexArg(cleanInput, numArg.nextIndex);
            if (denArg) {
              nodes.push({
                type: "frac",
                num: parseMathExpr(numArg.content, formatMath),
                den: parseMathExpr(denArg.content, formatMath),
              });
              i = denArg.nextIndex;
              continue;
            }
          }
        }

        if (cmd === "binom" || cmd === "dbinom" || cmd === "tbinom") {
          const numArg = readLatexArg(cleanInput, i);
          if (numArg) {
            const denArg = readLatexArg(cleanInput, numArg.nextIndex);
            if (denArg) {
              pushText(nodes, "(");
              nodes.push({
                type: "frac",
                num: parseMathExpr(numArg.content, formatMath),
                den: parseMathExpr(denArg.content, formatMath),
              });
              pushText(nodes, ")");
              i = denArg.nextIndex;
              continue;
            }
          }
        }

        if (cmd === "sqrt") {
          let indexNodes: MathNode[] | undefined;
          let pos = skipSpaces(cleanInput, i);
          if (cleanInput[pos] === "[") {
            const idxArg = readBalanced(cleanInput, pos, "[", "]");
            if (idxArg) {
              indexNodes = parseMathExpr(idxArg.content, formatMath);
              pos = idxArg.nextIndex;
            }
          }
          const bodyArg = readLatexArg(cleanInput, pos);
          if (bodyArg) {
            nodes.push({
              type: "sqrt",
              index: indexNodes,
              body: parseMathExpr(bodyArg.content, formatMath),
            });
            i = bodyArg.nextIndex;
            continue;
          }
        }

        if (cmd === "overline" || cmd === "bar") {
          const arg = readLatexArg(cleanInput, i);
          if (arg) {
            nodes.push({
              type: "overline",
              body: parseMathExpr(arg.content, formatMath),
            });
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd === "vec" || cmd === "overrightarrow" || cmd === "overleftarrow") {
          const arg = readLatexArg(cleanInput, i);
          if (arg) {
            nodes.push({
              type: "vec",
              dir: cmd === "overleftarrow" ? "left" : "right",
              body: parseMathExpr(arg.content, formatMath),
            });
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd === "widehat" || cmd === "hat") {
          const arg = readLatexArg(cleanInput, i);
          if (arg) {
            nodes.push({
              type: "hat",
              body: parseMathExpr(arg.content, formatMath),
            });
            i = arg.nextIndex;
            continue;
          }
        }

        if (
          cmd === "text" ||
          cmd === "textrm" ||
          cmd === "mathrm" ||
          cmd === "mathbf" ||
          cmd === "textbf" ||
          cmd === "operatorname" ||
          cmd === "mbox"
        ) {
          const arg = readLatexArg(cleanInput, i);
          if (arg) {
            nodes.push({ type: "upright", value: arg.content });
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd === "textit") {
          const arg = readLatexArg(cleanInput, i);
          if (arg) {
            nodes.push({ type: "var", value: arg.content });
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd in LATEX_SYMBOLS) {
          pushText(nodes, LATEX_SYMBOLS[cmd]);
          continue;
        }

        if (LATEX_FUNCTIONS.has(cmd)) {
          nodes.push({ type: "upright", value: cmd });
          continue;
        }

        nodes.push({ type: "upright", value: cmd });
        continue;
      }
    }

    // sqrt(...) hoặc √(...) hoặc √{...} hoặc √x / ∛x / ∜x
    const plainRoot = tryReadPlainRoot(cleanInput, i, formatMath);
    if (plainRoot) {
      nodes.push(plainRoot.node);
      i = plainRoot.nextIndex;
      continue;
    }

    // Số mũ ^
    if (ch === "^") {
      const arg = readScriptContent(cleanInput, i + 1);
      if (arg) {
        if (arg.content.trim() === "\\circ") {
          pushText(nodes, "°");
        } else {
          nodes.push({ type: "sup", exp: parseMathExpr(arg.content, formatMath) });
        }
        i = arg.nextIndex;
        continue;
      }
    }

    // Chỉ số dưới _
    if (ch === "_") {
      const arg = readScriptContent(cleanInput, i + 1);
      if (arg) {
        nodes.push({ type: "sub", sub: parseMathExpr(arg.content, formatMath) });
        i = arg.nextIndex;
        continue;
      }
    }

    // Kí tự số mũ Unicode
    if (ch in SUPERSCRIPT_MAP) {
      let raw = "";
      while (i < cleanInput.length && cleanInput[i] in SUPERSCRIPT_MAP) {
        raw += SUPERSCRIPT_MAP[cleanInput[i]];
        i++;
      }
      nodes.push({ type: "sup", exp: [{ type: "text", value: raw }] });
      continue;
    }

    // Kí tự chỉ số dưới Unicode
    if (ch in SUBSCRIPT_MAP) {
      let raw = "";
      while (i < cleanInput.length && cleanInput[i] in SUBSCRIPT_MAP) {
        raw += SUBSCRIPT_MAP[cleanInput[i]];
        i++;
      }
      nodes.push({ type: "sub", sub: [{ type: "text", value: raw }] });
      continue;
    }

    // Nhóm ngoặc nhọn {...}
    if (ch === "{") {
      const grp = readBalanced(cleanInput, i, "{", "}");
      if (grp) {
        nodes.push({
          type: "group",
          children: parseMathExpr(grp.content, formatMath),
        });
        i = grp.nextIndex;
        continue;
      }
    }

    // Nhóm ngoặc tròn (...) — giữ ngoặc trừ khi ngay sau là `/`
    if (ch === "(") {
      const grp = readBalanced(cleanInput, i, "(", ")");
      if (grp) {
        const after = skipSpaces(cleanInput, grp.nextIndex);
        if (cleanInput[after] === "/") {
          nodes.push({
            type: "group",
            children: [
              { type: "text", value: "(" },
              ...parseMathExpr(grp.content, formatMath),
              { type: "text", value: ")" },
            ],
          });
        } else {
          pushText(nodes, "(");
          nodes.push(...parseMathExpr(grp.content, formatMath));
          pushText(nodes, ")");
        }
        i = grp.nextIndex;
        continue;
      }
    }

    // Phân số dạng gạch chéo A/B bên trong biểu thức toán
    if (ch === "/") {
      const numNodes = extractNumeratorBeforeSlash(nodes);
      if (numNodes) {
        const denStart = skipSpaces(cleanInput, i + 1);
        const denRes = tryReadDenominator(cleanInput, denStart, formatMath);
        if (denRes && denRes.nodes.length > 0) {
          nodes.push({
            type: "frac",
            num: formatMath ? formatMathModeNodes(numNodes) : numNodes,
            den: denRes.nodes,
          });
          i = denRes.nextIndex;
          continue;
        }
        nodes.push(...numNodes);
      }
      pushText(nodes, "/");
      i++;
      continue;
    }

    pushText(nodes, ch);
    i++;
  }

  return formatMath ? formatMathModeNodes(nodes) : nodes;
}

const SCORE_BEFORE_RE = /(?:đạt|điểm|thang|trang|câu|ảnh|bài|ngày|tối đa|lần|mục|hệ số)\s*$/i;
const SCORE_AFTER_RE = /^\s*(?:điểm|ảnh|câu|ý|bài|trang|bạn|học sinh|em|lần|phút|giây|giờ)\b/i;

function looksLikeDateOrRatio(
  full: string,
  slashIdx: number,
  numStr: string,
  denStr: string,
  numStart: number,
  denEnd: number,
): boolean {
  if (full[denEnd] === "/" || (numStart > 0 && full[numStart - 1] === "/")) {
    return true;
  }
  if (denStr.length === 4 && /^20\d\d$|^19\d\d$/.test(denStr)) return true;

  const before = full.slice(Math.max(0, numStart - 24), numStart);
  const after = full.slice(denEnd, Math.min(full.length, denEnd + 24));

  if (SCORE_BEFORE_RE.test(before) || SCORE_AFTER_RE.test(after)) return true;

  // Điểm số kiểu "8/10", "7,5/10" khi không nằm trong phép tính toán học
  if (/^(?:10|100)$/.test(denStr)) {
    const hasMathNeighbor =
      /[=+\-−×·:<>≤≥≠]/.test(before.slice(-4)) ||
      /[=+\-−×·:<>≤≥≠]/.test(after.slice(0, 4));
    if (!hasMathNeighbor) return true;
  }

  // Số có số 0 đứng đầu kiểu ngày "05/12"
  if (/^0\d+$/.test(numStr) || /^0\d+$/.test(denStr)) return true;

  void slashIdx;
  return false;
}

function isCurrencyDollar(str: string, start: number, end: number): boolean {
  const inner = str.slice(start + 1, end);
  if (!inner.trim() || inner.includes("\n\n")) return true;
  if (/^\s|\s$/.test(inner) && /^\d/.test(inner.trim())) return true;
  if (/^\d[\d.,]*\s+(?:và|hoặc|đến|,)/i.test(inner)) return true;
  return false;
}

/**
 * Phân tích văn bản tự nhiên tiếng Việt có xen lẫn công thức toán học
 * thành cây MathNode[] an toàn để hiển thị chuẩn sách giáo khoa trên
 * màn hình, bản in và file HTML / PDF xuất ra.
 */
export function parseRichMathText(rawInput: string): MathNode[] {
  const input = recoverEscapedLatex(rawInput);
  const nodes: MathNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // 1. Display math $$...$$
    if (input.startsWith("$$", i)) {
      const close = input.indexOf("$$", i + 2);
      if (close !== -1) {
        const inner = input.slice(i + 2, close);
        nodes.push({ type: "expr", children: parseMathExpr(inner.trim(), true) });
        i = close + 2;
        continue;
      }
    }

    // 2. Display math \[...\] hoặc inline \(...\)
    if (input.startsWith("\\[", i)) {
      const close = input.indexOf("\\]", i + 2);
      if (close !== -1) {
        nodes.push({
          type: "expr",
          children: parseMathExpr(input.slice(i + 2, close).trim(), true),
        });
        i = close + 2;
        continue;
      }
    }
    if (input.startsWith("\\(", i)) {
      const close = input.indexOf("\\)", i + 2);
      if (close !== -1) {
        nodes.push({
          type: "expr",
          children: parseMathExpr(input.slice(i + 2, close).trim(), true),
        });
        i = close + 2;
        continue;
      }
    }

    // 3. Inline math $...$
    if (ch === "$" && (i === 0 || input[i - 1] !== "\\")) {
      const close = input.indexOf("$", i + 1);
      if (close !== -1 && !isCurrencyDollar(input, i, close)) {
        const inner = input.slice(i + 1, close);
        nodes.push({ type: "expr", children: parseMathExpr(inner.trim(), true) });
        i = close + 1;
        continue;
      }
    }

    // 4. \begin{cases} ... \end{cases} ngoài $...$
    if (input.startsWith("\\begin{cases}", i)) {
      const casesRes = readBeginCases(input, i);
      if (casesRes) {
        nodes.push({
          type: "cases",
          rows: casesRes.rows.map((r) => parseMathExpr(r, true)),
        });
        i = casesRes.nextIndex;
        continue;
      }
    }

    // 5. Bare LaTeX \frac, \dfrac, \tfrac, \sqrt, \overline, \vec, \widehat, symbols ngoài $...$
    if (ch === "\\") {
      const cmdMatch = input.slice(i + 1).match(/^[a-zA-Z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        const afterCmd = i + 1 + cmd.length;
        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          const numArg = readLatexArg(input, afterCmd);
          if (numArg) {
            const denArg = readLatexArg(input, numArg.nextIndex);
            if (denArg) {
              nodes.push({
                type: "frac",
                num: parseMathExpr(numArg.content, true),
                den: parseMathExpr(denArg.content, true),
              });
              i = denArg.nextIndex;
              continue;
            }
          }
        }
        if (cmd === "sqrt") {
          let indexNodes: MathNode[] | undefined;
          let pos = skipSpaces(input, afterCmd);
          if (input[pos] === "[") {
            const idxArg = readBalanced(input, pos, "[", "]");
            if (idxArg) {
              indexNodes = parseMathExpr(idxArg.content, true);
              pos = idxArg.nextIndex;
            }
          }
          const bodyArg = readLatexArg(input, pos);
          if (bodyArg) {
            nodes.push({
              type: "sqrt",
              index: indexNodes,
              body: parseMathExpr(bodyArg.content, true),
            });
            i = bodyArg.nextIndex;
            continue;
          }
        }
        if (cmd === "overline" || cmd === "bar") {
          const arg = readLatexArg(input, afterCmd);
          if (arg) {
            nodes.push({ type: "overline", body: parseMathExpr(arg.content, true) });
            i = arg.nextIndex;
            continue;
          }
        }
        if (cmd === "vec" || cmd === "overrightarrow" || cmd === "overleftarrow") {
          const arg = readLatexArg(input, afterCmd);
          if (arg) {
            nodes.push({
              type: "vec",
              dir: cmd === "overleftarrow" ? "left" : "right",
              body: parseMathExpr(arg.content, true),
            });
            i = arg.nextIndex;
            continue;
          }
        }
        if (cmd === "widehat" || cmd === "hat") {
          const arg = readLatexArg(input, afterCmd);
          if (arg) {
            nodes.push({ type: "hat", body: parseMathExpr(arg.content, true) });
            i = arg.nextIndex;
            continue;
          }
        }
        if (cmd in LATEX_SYMBOLS) {
          pushText(nodes, LATEX_SYMBOLS[cmd]);
          i = afterCmd;
          continue;
        }
      }
    }

    // 6. Bare sqrt(...) hoặc √(...) hoặc √{...} hoặc √x / ∛x / ∜x ngoài $...$
    const plainRoot = tryReadPlainRoot(input, i, true);
    if (plainRoot) {
      nodes.push(plainRoot.node);
      i = plainRoot.nextIndex;
      continue;
    }

    // 7. Số mũ ^ ngoài $...$
    if (ch === "^") {
      const arg = readScriptContent(input, i + 1);
      if (arg) {
        if (arg.content.trim() === "\\circ") {
          pushText(nodes, "°");
        } else {
          nodes.push({ type: "sup", exp: parseMathExpr(arg.content, true) });
        }
        i = arg.nextIndex;
        continue;
      }
    }

    // 8. Chỉ số dưới _ ngoài $...$ (hỗ trợ cả hóa học CO_2, Fe_2O_3 và x_1, a_{n+1})
    if (ch === "_" && i > 0 && /[a-zA-Z0-9)\]]/.test(input[i - 1])) {
      const nextCh = input[i + 1] ?? "";
      const prevTwo = i >= 2 ? input[i - 2] : " ";
      const isChemOrMathSub = nextCh === "{" || /\d/.test(nextCh) || !/[a-zA-Z]/.test(prevTwo);
      if (isChemOrMathSub) {
        const arg = readScriptContent(input, i + 1);
        if (arg) {
          nodes.push({ type: "sub", sub: parseMathExpr(arg.content, true) });
          i = arg.nextIndex;
          continue;
        }
      }
    }

    // 9. Số mũ / chỉ số Unicode ngoài $...$
    if (ch in SUPERSCRIPT_MAP) {
      let raw = "";
      while (i < input.length && input[i] in SUPERSCRIPT_MAP) {
        raw += SUPERSCRIPT_MAP[input[i]];
        i++;
      }
      nodes.push({ type: "sup", exp: [{ type: "text", value: raw }] });
      continue;
    }
    if (ch in SUBSCRIPT_MAP) {
      let raw = "";
      while (i < input.length && input[i] in SUBSCRIPT_MAP) {
        raw += SUBSCRIPT_MAP[input[i]];
        i++;
      }
      nodes.push({ type: "sub", sub: [{ type: "text", value: raw }] });
      continue;
    }

    // 10. Phân số có dấu ngoặc (expr) / (expr) hoặc (expr) / term ngoài $...$ (có thể có khoảng trắng quanh /)
    if (ch === "(") {
      const grp = readBalanced(input, i, "(", ")");
      if (grp && isSimpleMathGroupContent(grp.content)) {
        const slashPos = skipSpaces(input, grp.nextIndex);
        if (input[slashPos] === "/") {
          const denStart = skipSpaces(input, slashPos + 1);
          const denRes = tryReadDenominator(input, denStart, true);
          if (denRes && denRes.nodes.length > 0) {
            nodes.push({
              type: "frac",
              num: parseMathExpr(grp.content, true),
              den: denRes.nodes,
            });
            i = denRes.nextIndex;
            continue;
          }
        }
      }
    }

    // 11. Phân số dạng a/b, 1/2, x^2/3, √2/2, 1/√2 ngoài $...$ (tránh ngày tháng & điểm 8/10)
    if (ch === "/") {
      const last = nodes[nodes.length - 1];
      const trailingSpace =
        last && last.type === "text" && /^[ \t]+$/.test(last.value) ? nodes.pop()! : null;
      const effectiveLast = nodes[nodes.length - 1];
      if (effectiveLast && effectiveLast.type === "sqrt") {
        const numNodes = extractNumeratorBeforeSlash(nodes);
        if (numNodes) {
          const denStart = skipSpaces(input, i + 1);
          const denRes = tryReadDenominator(input, denStart, true);
          if (denRes && denRes.nodes.length > 0) {
            nodes.push({
              type: "frac",
              num: numNodes,
              den: denRes.nodes,
            });
            i = denRes.nextIndex;
            continue;
          }
          nodes.push(...numNodes);
        }
      }
      if (trailingSpace) nodes.push(trailingSpace);

      if (last && last.type === "text" && last.value.length > 0 && !/\s$/.test(last.value)) {
        const numMatch = last.value.match(/(?:^|[\s(=+\-−×·:<>,;])(\d+(?:[.,]\d+)?[a-zA-Z]?|[a-zA-Z])$/);
        const denSlice = input.slice(i + 1);
        const rootAtDen = tryReadPlainRoot(input, i + 1, true);
        if (numMatch && rootAtDen) {
          const numStr = numMatch[1];
          last.value = last.value.slice(0, last.value.length - numStr.length);
          if (!last.value) nodes.pop();
          nodes.push({
            type: "frac",
            num: parseMathExpr(numStr, true),
            den: [rootAtDen.node],
          });
          i = rootAtDen.nextIndex;
          continue;
        }
        const denMatch = denSlice.match(
          /^((?:\d+(?:[.,]\d+)?[a-zA-Z]?|[a-zA-Z])(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?|\([^)]+\))(?=$|[\s),;:.!?=+\-−×·<>≤≥≠/])/,
        );
        if (numMatch && denMatch) {
          const numStr = numMatch[1];
          const denStr = denMatch[1];
          const numStart = i - numStr.length;
          const denEnd = i + 1 + denStr.length;
          const isUnitPair =
            (numStr === "m" && (denStr === "s" || denStr === "h")) ||
            (numStr === "g" && denStr === "l");

          const isCleanDen =
            !isUnitPair &&
            (denStr.startsWith("(")
              ? isSimpleMathGroupContent(denStr.slice(1, -1))
              : !looksLikeDateOrRatio(input, i, numStr, denStr, numStart, denEnd));

          if (isCleanDen) {
            last.value = last.value.slice(0, last.value.length - numStr.length);
            if (!last.value) nodes.pop();
            const denInner = denStr.startsWith("(") ? denStr.slice(1, -1) : denStr;
            nodes.push({
              type: "frac",
              num: parseMathExpr(numStr, true),
              den: parseMathExpr(denInner, true),
            });
            i = denEnd;
            continue;
          }
        }
      } else if (last && (last.type === "sup" || last.type === "sub") && nodes.length >= 2) {
        const prev = nodes[nodes.length - 2];
        if (prev && prev.type === "text" && !/\s$/.test(prev.value)) {
          const numMatch = prev.value.match(/(?:^|[\s(=+\-−×·:<>,;])(\d+(?:[.,]\d+)?[a-zA-Z]?|[a-zA-Z])$/);
          const denStart = skipSpaces(input, i + 1);
          const denRes = tryReadDenominator(input, denStart, true);
          if (numMatch && denRes && denRes.nodes.length > 0) {
            const scriptNode = nodes.pop()!;
            const numStr = numMatch[1];
            prev.value = prev.value.slice(0, prev.value.length - numStr.length);
            if (!prev.value) nodes.pop();
            nodes.push({
              type: "frac",
              num: [...parseMathExpr(numStr, true), scriptNode],
              den: denRes.nodes,
            });
            i = denRes.nextIndex;
            continue;
          }
        }
      }
    }

    pushText(nodes, ch);
    i++;
  }

  return nodes;
}

// ---------------------------------------------------------------------------
// Xuất HTML an toàn cho reportHtml / exerciseSheetHtml (tải file HTML & in / PDF)
// ---------------------------------------------------------------------------

export function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSqrtHookHtml(): string {
  return `<span class="math-sqrt-sign" aria-hidden="true"><svg class="math-sqrt-hook" preserveAspectRatio="none"><line x1="6%" y1="57%" x2="28%" y2="49%" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><line x1="28%" y1="49%" x2="54%" y2="94%" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="54%" y1="94%" x2="100%" y2="0.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></span>`;
}

function renderNodesHtml(nodes: MathNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return escHtml(node.value).replace(/\n/g, "<br/>");
        case "var":
          return `<span class="math-var">${escHtml(node.value)}</span>`;
        case "upright":
          return `<span class="math-upright">${escHtml(node.value)}</span>`;
        case "sup":
          return `<sup class="math-sup">${renderNodesHtml(node.exp)}</sup>`;
        case "sub":
          return `<sub class="math-sub">${renderNodesHtml(node.sub)}</sub>`;
        case "frac":
          return `<span class="math-frac"><span class="math-num">${renderNodesHtml(node.num)}</span><span class="math-den">${renderNodesHtml(node.den)}</span></span>`;
        case "sqrt": {
          const idxHtml = node.index
            ? `<sup class="math-root-idx">${renderNodesHtml(node.index)}</sup>`
            : "";
          return `<span class="math-sqrt">${idxHtml}${renderSqrtHookHtml()}<span class="math-radicand">${renderNodesHtml(node.body)}</span></span>`;
        }
        case "overline":
          return `<span class="math-overline">${renderNodesHtml(node.body)}</span>`;
        case "vec": {
          const arrowHtml =
            node.dir === "left"
              ? `<span class="math-vec-arrow" aria-hidden="true"><svg class="math-vec-tip" viewBox="0 0 6 8"><polyline points="5,1 1,4 5,7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="math-vec-shaft"></span></span>`
              : `<span class="math-vec-arrow" aria-hidden="true"><span class="math-vec-shaft"></span><svg class="math-vec-tip" viewBox="0 0 6 8"><polyline points="1,1 5,4 1,7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
          return `<span class="math-vec">${arrowHtml}<span class="math-vec-body">${renderNodesHtml(node.body)}</span></span>`;
        }
        case "hat":
          return `<span class="math-hat"><svg class="math-hat-svg" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true"><polyline points="4,12 50,2 96,12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg><span class="math-hat-body">${renderNodesHtml(node.body)}</span></span>`;
        case "cases": {
          const rowsHtml = node.rows
            .map((row) => `<span class="math-case-row">${renderNodesHtml(row)}</span>`)
            .join("");
          return `<span class="math-cases"><span class="math-cases-brace" aria-hidden="true"><svg class="math-cases-svg" viewBox="0 0 18 100" preserveAspectRatio="none"><path d="M16 2 C8 2 9 10 9 20 L9 41 C9 47 5 50 2 50 C5 50 9 53 9 59 L9 80 C9 90 8 98 16 98" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg></span><span class="math-cases-rows">${rowsHtml}</span></span>`;
        }
        case "expr":
          return `<span class="math-expr">${renderNodesHtml(node.children)}</span>`;
        case "group":
          return renderNodesHtml(node.children);
      }
    })
    .join("");
}

export function renderMathHtml(text: string): string {
  if (!text) return "";
  return renderNodesHtml(parseRichMathText(text));
}

export const MATH_FONT_STACK =
  '"STIX Two Text", "Noto Serif", "Cambria Math", "Times New Roman", Georgia, serif';

export const MATH_CSS = `
  .math-expr {
    font-family: ${MATH_FONT_STACK};
    font-size: 1.07em;
    letter-spacing: 0.01em;
  }
  .math-var {
    font-family: ${MATH_FONT_STACK};
    font-style: italic;
    padding-right: 0.04em;
  }
  .math-upright {
    font-family: ${MATH_FONT_STACK};
    font-style: normal;
  }
  .math-sup, .math-sub {
    font-size: 0.72em;
    line-height: 0;
    position: relative;
    vertical-align: baseline;
  }
  .math-sup { top: -0.44em; margin-left: 0.04em; }
  .math-sub { bottom: -0.22em; margin-left: 0.04em; }
  .math-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: stretch;
    vertical-align: middle;
    margin: 0.14em 0.18em;
    font-family: ${MATH_FONT_STACK};
    font-size: 0.94em;
    line-height: 1.18;
    white-space: nowrap;
    text-align: center;
  }
  .math-frac .math-num {
    display: block;
    border-bottom: 1.35px solid currentColor;
    padding: 0.04em 0.3em 0.22em;
    text-align: center;
  }
  .math-frac .math-den {
    display: block;
    padding: 0.22em 0.3em 0.04em;
    text-align: center;
  }
  .math-frac .math-frac,
  .math-sqrt .math-frac {
    font-size: 0.88em;
    margin: 0.06em 0.1em;
  }
  .math-sqrt {
    display: inline-flex;
    align-items: stretch;
    vertical-align: middle;
    margin: 0.12em 0.14em;
    font-family: ${MATH_FONT_STACK};
    white-space: nowrap;
  }
  .math-root-idx {
    font-size: 0.68em;
    line-height: 1;
    align-self: center;
    margin-bottom: 0.52em;
    margin-right: -0.26em;
    padding-left: 0.06em;
    position: relative;
    z-index: 1;
    font-family: ${MATH_FONT_STACK};
  }
  .math-sqrt-sign {
    position: relative;
    width: 0.78em;
    min-width: 11px;
    flex: none;
    display: block;
  }
  .math-sqrt-hook {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }
  .math-radicand {
    display: inline-block;
    border-top: 1.4px solid currentColor;
    margin-left: -0.5px;
    padding: 0.24em 0.26em 0.06em 0.12em;
    line-height: 1.26;
  }
  .math-overline {
    border-top: 1.3px solid currentColor;
    padding-top: 0.08em;
    display: inline-block;
    line-height: 1.15;
    font-family: ${MATH_FONT_STACK};
    white-space: nowrap;
  }
  .math-vec, .math-hat {
    display: inline-flex;
    flex-direction: column;
    align-items: stretch;
    vertical-align: baseline;
    font-family: ${MATH_FONT_STACK};
    white-space: nowrap;
    line-height: 1.15;
  }
  .math-vec-arrow {
    display: flex;
    align-items: center;
    width: 100%;
    height: 0.42em;
    min-height: 6px;
    margin-bottom: -0.02em;
  }
  .math-vec-shaft {
    flex: 1;
    height: 1.25px;
    background: currentColor;
  }
  .math-vec-tip {
    width: 0.34em;
    height: 0.44em;
    min-width: 4px;
    min-height: 6px;
    flex: none;
    display: block;
  }
  .math-hat-svg {
    width: 100%;
    height: 0.3em;
    min-height: 4px;
    display: block;
    margin-bottom: 0.02em;
  }
  .math-vec-body, .math-hat-body {
    display: inline-block;
    text-align: center;
    padding: 0 0.06em;
  }
  .math-cases {
    display: inline-flex;
    align-items: stretch;
    vertical-align: middle;
    margin: 0.12em 0.16em;
    font-family: ${MATH_FONT_STACK};
    white-space: nowrap;
  }
  .math-cases-brace {
    position: relative;
    width: 0.65em;
    min-width: 9px;
    flex: none;
  }
  .math-cases-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .math-cases-rows {
    display: inline-flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.18em;
    padding: 0.08em 0.15em 0.08em 0.18em;
    line-height: 1.35;
  }
  .math-case-row {
    display: block;
    text-align: left;
  }
`;
