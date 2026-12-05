// ============================================================================
// math.ts — Bộ phân tích & dựng công thức toán học chuẩn:
//   - Số mũ ở phía trên bên phải (không hiển thị kí hiệu ^)
//   - Căn thức có nét móc + gạch ngang bao trùm toàn bộ biểu thức trong căn
//   - Phân số xếp dọc: tử số ở trên, gạch ngang, mẫu số ở dưới
// Hỗ trợ cả cú pháp LaTeX ($...$, \frac, \sqrt, ^{...}) lẫn dạng văn bản
// phổ thông (x^2, 2^(n+1), sqrt(...), √(...), (a+b)/c, a/b) mà không làm
// hỏng ngày tháng (05/12/2026) hay tỉ số điểm (8/10).
// ============================================================================

export type MathNode =
  | { type: "text"; value: string }
  | { type: "sup"; exp: MathNode[] }
  | { type: "sub"; sub: MathNode[] }
  | { type: "frac"; num: MathNode[]; den: MathNode[] }
  | { type: "sqrt"; index?: MathNode[]; body: MathNode[] }
  | { type: "overline"; body: MathNode[] }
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
  "⁻": "-",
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
  "₋": "-",
  "₌": "=",
  "₍": "(",
  "₎": ")",
};

const LATEX_SYMBOLS: Record<string, string> = {
  times: " × ",
  cdot: "·",
  div: " : ",
  pm: " ± ",
  mp: " ∓ ",
  le: " ≤ ",
  leq: " ≤ ",
  ge: " ≥ ",
  geq: " ≥ ",
  ne: " ≠ ",
  neq: " ≠ ",
  approx: " ≈ ",
  equiv: " ≡ ",
  sim: " ~ ",
  propto: " ∝ ",
  infty: "∞",
  pi: "π",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  Delta: "Δ",
  epsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  rho: "ρ",
  sigma: "σ",
  phi: "φ",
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
  cup: " ∪ ",
  cap: " ∩ ",
  emptyset: "∅",
  varnothing: "∅",
  forall: "∀",
  exists: "∃",
  Rightarrow: " ⇒ ",
  Leftarrow: " ⇐ ",
  Leftrightarrow: " ⇔ ",
  rightarrow: " → ",
  to: " → ",
  leftarrow: " ← ",
  leftrightarrow: " ↔ ",
  circ: "°",
  degree: "°",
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
]);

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
  if (!content.trim() || content.length > 80) return false;
  if (/[\n]/.test(content)) return false;
  // Reject obvious Vietnamese prose phrases inside parentheses
  if (/[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]{2,}/i.test(content)) {
    return false;
  }
  return /[0-9a-zA-Z\\√]/.test(content);
}

/**
 * Phân tích nội dung bên trong cặp dấu toán học ($...$, \(...\)) hoặc
 * biểu thức con (bên trong \frac, \sqrt, số mũ).
 */
export function parseMathExpr(input: string): MathNode[] {
  const nodes: MathNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Collapse multiple spaces inside math
    if (ch === " " || ch === "\t") {
      while (i < input.length && (input[i] === " " || input[i] === "\t")) i++;
      pushText(nodes, " ");
      continue;
    }

    // \left and \right delimiters
    if (input.startsWith("\\left", i)) {
      i += 5;
      i = skipSpaces(input, i);
      if (input[i] === ".") i++;
      else if (input.startsWith("\\{", i)) {
        pushText(nodes, "{");
        i += 2;
      } else if (i < input.length) {
        pushText(nodes, input[i]);
        i++;
      }
      continue;
    }
    if (input.startsWith("\\right", i)) {
      i += 6;
      i = skipSpaces(input, i);
      if (input[i] === ".") i++;
      else if (input.startsWith("\\}", i)) {
        pushText(nodes, "}");
        i += 2;
      } else if (i < input.length) {
        pushText(nodes, input[i]);
        i++;
      }
      continue;
    }

    // LaTeX commands
    if (ch === "\\") {
      if (i + 1 < input.length && "{}%$&_# ".includes(input[i + 1])) {
        const esc = input[i + 1];
        pushText(nodes, esc === " " || esc === "," || esc === ";" || esc === ":" ? " " : esc);
        i += 2;
        continue;
      }
      if (i + 1 < input.length && ",;:!".includes(input[i + 1])) {
        pushText(nodes, input[i + 1] === "!" ? "" : " ");
        i += 2;
        continue;
      }

      const cmdMatch = input.slice(i + 1).match(/^[a-zA-Z]+/);
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        i += 1 + cmd.length;

        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
          const numArg = readLatexArg(input, i);
          if (numArg) {
            const denArg = readLatexArg(input, numArg.nextIndex);
            if (denArg) {
              nodes.push({
                type: "frac",
                num: parseMathExpr(numArg.content),
                den: parseMathExpr(denArg.content),
              });
              i = denArg.nextIndex;
              continue;
            }
          }
        }

        if (cmd === "sqrt") {
          let indexNodes: MathNode[] | undefined;
          let pos = skipSpaces(input, i);
          if (input[pos] === "[") {
            const idxArg = readBalanced(input, pos, "[", "]");
            if (idxArg) {
              indexNodes = parseMathExpr(idxArg.content);
              pos = idxArg.nextIndex;
            }
          }
          const bodyArg = readLatexArg(input, pos);
          if (bodyArg) {
            nodes.push({
              type: "sqrt",
              index: indexNodes,
              body: parseMathExpr(bodyArg.content),
            });
            i = bodyArg.nextIndex;
            continue;
          }
        }

        if (cmd === "overline" || cmd === "bar") {
          const arg = readLatexArg(input, i);
          if (arg) {
            nodes.push({ type: "overline", body: parseMathExpr(arg.content) });
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd === "text" || cmd === "mathrm" || cmd === "mathbf" || cmd === "operatorname") {
          const arg = readLatexArg(input, i);
          if (arg) {
            pushText(nodes, arg.content);
            i = arg.nextIndex;
            continue;
          }
        }

        if (cmd in LATEX_SYMBOLS) {
          pushText(nodes, LATEX_SYMBOLS[cmd]);
          continue;
        }

        if (LATEX_FUNCTIONS.has(cmd)) {
          pushText(nodes, cmd);
          continue;
        }

        // Fallback: keep readable name
        pushText(nodes, cmd);
        continue;
      }
    }

    // sqrt(...) or √(...) or √{...} or √token
    if (input.startsWith("sqrt(", i) || input.startsWith("√(", i) || input.startsWith("√{", i)) {
      const openIdx = input[i] === "√" ? i + 1 : i + 4;
      const openChar = input[openIdx];
      const closeChar = openChar === "{" ? "}" : ")";
      const arg = readBalanced(input, openIdx, openChar, closeChar);
      if (arg) {
        nodes.push({ type: "sqrt", body: parseMathExpr(arg.content) });
        i = arg.nextIndex;
        continue;
      }
    }

    if (ch === "√") {
      const m = input.slice(i + 1).match(/^(?:\d+(?:[.,]\d+)?|[a-zA-Z])/);
      if (m) {
        nodes.push({ type: "sqrt", body: [{ type: "text", value: m[0] }] });
        i += 1 + m[0].length;
        continue;
      }
    }

    // Superscript ^
    if (ch === "^") {
      const arg = readScriptContent(input, i + 1);
      if (arg) {
        if (arg.content.trim() === "\\circ") {
          pushText(nodes, "°");
        } else {
          nodes.push({ type: "sup", exp: parseMathExpr(arg.content) });
        }
        i = arg.nextIndex;
        continue;
      }
    }

    // Subscript _
    if (ch === "_") {
      const arg = readScriptContent(input, i + 1);
      if (arg) {
        nodes.push({ type: "sub", sub: parseMathExpr(arg.content) });
        i = arg.nextIndex;
        continue;
      }
    }

    // Unicode superscripts
    if (ch in SUPERSCRIPT_MAP) {
      let raw = "";
      while (i < input.length && input[i] in SUPERSCRIPT_MAP) {
        raw += SUPERSCRIPT_MAP[input[i]];
        i++;
      }
      nodes.push({ type: "sup", exp: [{ type: "text", value: raw }] });
      continue;
    }

    // Unicode subscripts
    if (ch in SUBSCRIPT_MAP) {
      let raw = "";
      while (i < input.length && input[i] in SUBSCRIPT_MAP) {
        raw += SUBSCRIPT_MAP[input[i]];
        i++;
      }
      nodes.push({ type: "sub", sub: [{ type: "text", value: raw }] });
      continue;
    }

    // Braced group {...}
    if (ch === "{") {
      const grp = readBalanced(input, i, "{", "}");
      if (grp) {
        nodes.push({ type: "group", children: parseMathExpr(grp.content) });
        i = grp.nextIndex;
        continue;
      }
    }

    // Parenthesized group (...) — keep parens unless consumed by / right after
    if (ch === "(") {
      const grp = readBalanced(input, i, "(", ")");
      if (grp) {
        const after = skipSpaces(input, grp.nextIndex);
        if (input[after] === "/") {
          // Will be handled by `/` right below if we wrap as group and keep parens inside group?
          // Store parens around children, or unwrap if followed by `/`
          nodes.push({
            type: "group",
            children: [
              { type: "text", value: "(" },
              ...parseMathExpr(grp.content),
              { type: "text", value: ")" },
            ],
          });
        } else {
          pushText(nodes, "(");
          nodes.push(...parseMathExpr(grp.content));
          pushText(nodes, ")");
        }
        i = grp.nextIndex;
        continue;
      }
    }

    // Inline slash fraction inside math: A/B
    if (ch === "/") {
      // Extract numerator from preceding nodes
      let numNodes: MathNode[] | null = null;
      const last = nodes[nodes.length - 1];
      if (last && last.type === "group") {
        const popped = nodes.pop()!;
        const inner = unwrapOuterGroup(popped);
        // Strip outer ( and ) if present
        const firstInner = inner[0];
        const lastInner = inner[inner.length - 1];
        if (
          inner.length >= 2 &&
          firstInner?.type === "text" &&
          firstInner.value === "(" &&
          lastInner?.type === "text" &&
          lastInner.value === ")"
        ) {
          numNodes = inner.slice(1, -1);
        } else {
          numNodes = inner;
        }
      } else if (last && last.type === "sup") {
        // e.g. x^2/3 -> take base + sup if preceded by simple token
        const supNode = nodes.pop()!;
        const prev = nodes[nodes.length - 1];
        if (prev && prev.type === "text") {
          const m = prev.value.match(/([a-zA-Z0-9.,]+)$/);
          if (m) {
            prev.value = prev.value.slice(0, prev.value.length - m[1].length);
            if (!prev.value) nodes.pop();
            numNodes = [{ type: "text", value: m[1] }, supNode];
          } else {
            nodes.push(supNode);
          }
        } else {
          nodes.push(supNode);
        }
      } else if (last && last.type === "sqrt") {
        numNodes = [nodes.pop()!];
      } else if (last && last.type === "text") {
        const trimmedEnd = last.value.replace(/\s+$/, "");
        const m = trimmedEnd.match(/([a-zA-Z0-9]+(?:[.,]\d+)?)$/);
        if (m) {
          last.value = trimmedEnd.slice(0, trimmedEnd.length - m[1].length);
          if (!last.value) nodes.pop();
          numNodes = [{ type: "text", value: m[1] }];
        }
      }

      if (numNodes) {
        const denStart = skipSpaces(input, i + 1);
        let denNodes: MathNode[] | null = null;
        let nextIdx = denStart;

        if (input[denStart] === "(") {
          const grp = readBalanced(input, denStart, "(", ")");
          if (grp) {
            denNodes = parseMathExpr(grp.content);
            nextIdx = grp.nextIndex;
          }
        } else if (input[denStart] === "{") {
          const grp = readBalanced(input, denStart, "{", "}");
          if (grp) {
            denNodes = parseMathExpr(grp.content);
            nextIdx = grp.nextIndex;
          }
        } else if (input.startsWith("\\sqrt", denStart)) {
          let pos = skipSpaces(input, denStart + 5);
          let indexNodes: MathNode[] | undefined;
          if (input[pos] === "[") {
            const idxArg = readBalanced(input, pos, "[", "]");
            if (idxArg) {
              indexNodes = parseMathExpr(idxArg.content);
              pos = idxArg.nextIndex;
            }
          }
          const bodyArg = readLatexArg(input, pos);
          if (bodyArg) {
            denNodes = [
              {
                type: "sqrt",
                index: indexNodes,
                body: parseMathExpr(bodyArg.content),
              },
            ];
            nextIdx = bodyArg.nextIndex;
          }
        } else if (input.startsWith("sqrt(", denStart) || input.startsWith("√(", denStart) || input.startsWith("√{", denStart)) {
          const openIdx = input[denStart] === "√" ? denStart + 1 : denStart + 4;
          const openChar = input[openIdx];
          const closeChar = openChar === "{" ? "}" : ")";
          const arg = readBalanced(input, openIdx, openChar, closeChar);
          if (arg) {
            denNodes = [{ type: "sqrt", body: parseMathExpr(arg.content) }];
            nextIdx = arg.nextIndex;
          }
        } else if (input[denStart] === "√") {
          const m = input.slice(denStart + 1).match(/^(?:\d+(?:[.,]\d+)?|[a-zA-Z])/);
          if (m) {
            denNodes = [{ type: "sqrt", body: [{ type: "text", value: m[0] }] }];
            nextIdx = denStart + 1 + m[0].length;
          }
        } else {
          const termMatch = input
            .slice(denStart)
            .match(/^(?:[a-zA-Z0-9]+(?:[.,]\d+)?(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?)/);
          if (termMatch) {
            denNodes = parseMathExpr(termMatch[0]);
            nextIdx = denStart + termMatch[0].length;
          }
        }

        if (denNodes && denNodes.length > 0) {
          nodes.push({ type: "frac", num: numNodes, den: denNodes });
          i = nextIdx;
          continue;
        }
        // Couldn't parse denominator: put numerator back
        nodes.push(...numNodes);
      }
      pushText(nodes, "/");
      i++;
      continue;
    }

    pushText(nodes, ch);
    i++;
  }

  return nodes;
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
  // Date like 05/12/2026 or 12/2026
  if (full[denEnd] === "/" || (numStart > 0 && full[numStart - 1] === "/")) {
    return true;
  }
  if (denStr.length === 4 && /^20\d\d$|^19\d\d$/.test(denStr)) return true;

  const before = full.slice(Math.max(0, numStart - 20), numStart);
  const after = full.slice(denEnd, Math.min(full.length, denEnd + 20));

  if (SCORE_BEFORE_RE.test(before) || SCORE_AFTER_RE.test(after)) return true;

  // Scores like "8/10", "7,5/10" when not inside an arithmetic equation
  if (/^(?:10|100)$/.test(denStr)) {
    const hasMathNeighbor =
      /[=+\-×·:<>≤≥≠]/.test(before.slice(-4)) ||
      /[=+\-×·:<>≤≥≠]/.test(after.slice(0, 4));
    if (!hasMathNeighbor) return true;
  }

  // Plain numeric pair without spaces or math context on a prose line?
  // Allow if either side has algebraic letters, or neighbor has math operators,
  // or it's a clean small fraction like 1/2, 3/4, 5/6 (not 05/12).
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
 * thành cây MathNode[] an toàn để hiển thị trên màn hình và xuất HTML.
 */
export function parseRichMathText(input: string): MathNode[] {
  const nodes: MathNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // 1. Display math $$...$$
    if (input.startsWith("$$", i)) {
      const close = input.indexOf("$$", i + 2);
      if (close !== -1) {
        const inner = input.slice(i + 2, close);
        nodes.push(...parseMathExpr(inner.trim()));
        i = close + 2;
        continue;
      }
    }

    // 2. Display math \[...\] or inline \(...\)
    if (input.startsWith("\\[", i)) {
      const close = input.indexOf("\\]", i + 2);
      if (close !== -1) {
        nodes.push(...parseMathExpr(input.slice(i + 2, close).trim()));
        i = close + 2;
        continue;
      }
    }
    if (input.startsWith("\\(", i)) {
      const close = input.indexOf("\\)", i + 2);
      if (close !== -1) {
        nodes.push(...parseMathExpr(input.slice(i + 2, close).trim()));
        i = close + 2;
        continue;
      }
    }

    // 3. Inline math $...$
    if (ch === "$" && (i === 0 || input[i - 1] !== "\\")) {
      const close = input.indexOf("$", i + 1);
      if (close !== -1 && !isCurrencyDollar(input, i, close)) {
        const inner = input.slice(i + 1, close);
        nodes.push(...parseMathExpr(inner.trim()));
        i = close + 1;
        continue;
      }
    }

    // 4. Bare LaTeX \frac, \dfrac, \tfrac, \sqrt, \overline, symbols outside $...$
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
                num: parseMathExpr(numArg.content),
                den: parseMathExpr(denArg.content),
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
              indexNodes = parseMathExpr(idxArg.content);
              pos = idxArg.nextIndex;
            }
          }
          const bodyArg = readLatexArg(input, pos);
          if (bodyArg) {
            nodes.push({
              type: "sqrt",
              index: indexNodes,
              body: parseMathExpr(bodyArg.content),
            });
            i = bodyArg.nextIndex;
            continue;
          }
        }
        if (cmd === "overline" || cmd === "bar") {
          const arg = readLatexArg(input, afterCmd);
          if (arg) {
            nodes.push({ type: "overline", body: parseMathExpr(arg.content) });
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

    // 5. Bare sqrt(...) or √(...) or √{...} or √token outside $...$
    if (input.startsWith("sqrt(", i) || input.startsWith("√(", i) || input.startsWith("√{", i)) {
      const openIdx = input[i] === "√" ? i + 1 : i + 4;
      const openChar = input[openIdx];
      const closeChar = openChar === "{" ? "}" : ")";
      const arg = readBalanced(input, openIdx, openChar, closeChar);
      if (arg) {
        nodes.push({ type: "sqrt", body: parseMathExpr(arg.content) });
        i = arg.nextIndex;
        continue;
      }
    }
    if (ch === "√") {
      const m = input.slice(i + 1).match(/^(?:\d+(?:[.,]\d+)?|[a-zA-Z])/);
      if (m) {
        nodes.push({ type: "sqrt", body: [{ type: "text", value: m[0] }] });
        i += 1 + m[0].length;
        continue;
      }
    }

    // 6. Exponent ^ outside $...$
    if (ch === "^") {
      const arg = readScriptContent(input, i + 1);
      if (arg) {
        if (arg.content.trim() === "\\circ") {
          pushText(nodes, "°");
        } else {
          nodes.push({ type: "sup", exp: parseMathExpr(arg.content) });
        }
        i = arg.nextIndex;
        continue;
      }
    }

    // 7. Subscript _ outside $...$ (only for single-letter/digit bases like x_1, H_2O)
    if (ch === "_" && i > 0 && /[a-zA-Z0-9)\]]/.test(input[i - 1])) {
      const prevTwo = i >= 2 ? input[i - 2] : " ";
      if (!/[a-zA-Z]/.test(prevTwo) || input[i + 1] === "{") {
        const arg = readScriptContent(input, i + 1);
        if (arg) {
          nodes.push({ type: "sub", sub: parseMathExpr(arg.content) });
          i = arg.nextIndex;
          continue;
        }
      }
    }

    // 8. Unicode superscripts / subscripts outside $...$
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

    // 9. Parenthesized math fraction (expr)/(expr) or (expr)/term
    if (ch === "(") {
      const grp = readBalanced(input, i, "(", ")");
      if (grp && input[grp.nextIndex] === "/" && isSimpleMathGroupContent(grp.content)) {
        const denStart = grp.nextIndex + 1;
        let denNodes: MathNode[] | null = null;
        let nextIdx = denStart;
        if (input[denStart] === "(") {
          const denGrp = readBalanced(input, denStart, "(", ")");
          if (denGrp && isSimpleMathGroupContent(denGrp.content)) {
            denNodes = parseMathExpr(denGrp.content);
            nextIdx = denGrp.nextIndex;
          }
        } else {
          const denMatch = input
            .slice(denStart)
            .match(/^(?:[a-zA-Z0-9]+(?:[.,]\d+)?(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?)/);
          if (denMatch) {
            denNodes = parseMathExpr(denMatch[0]);
            nextIdx = denStart + denMatch[0].length;
          }
        }
        if (denNodes) {
          nodes.push({
            type: "frac",
            num: parseMathExpr(grp.content),
            den: denNodes,
          });
          i = nextIdx;
          continue;
        }
      }
    }

    // 10. Bare fraction token like 1/2, 3/4, x/2, 2x/3, 1/x^2 (guarded against dates & scores)
    if (ch === "/") {
      const last = nodes[nodes.length - 1];
      if (last && last.type === "text" && last.value.length > 0 && !/\s$/.test(last.value)) {
        const numMatch = last.value.match(/(?:^|[\s(=+\-×·:<>,;])(-?(?:\d+(?:,\d+)?|[a-zA-Z0-9]*[a-zA-Z]))$/);
        const denMatch = input
          .slice(i + 1)
          .match(/^((?:\d+(?:,\d+)?|[a-zA-Z0-9]*[a-zA-Z])(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?|\([^)]+\))/);
        if (numMatch && denMatch) {
          const numStr = numMatch[1];
          const denStr = denMatch[1];
          const numStart = i - numStr.length;
          const denEnd = i + 1 + denStr.length;

          const isCleanDen =
            denStr.startsWith("(")
              ? isSimpleMathGroupContent(denStr.slice(1, -1))
              : !looksLikeDateOrRatio(input, i, numStr, denStr, numStart, denEnd);

          if (isCleanDen) {
            last.value = last.value.slice(0, last.value.length - numStr.length);
            if (!last.value) nodes.pop();
            const denInner = denStr.startsWith("(") ? denStr.slice(1, -1) : denStr;
            nodes.push({
              type: "frac",
              num: parseMathExpr(numStr),
              den: parseMathExpr(denInner),
            });
            i = denEnd;
            continue;
          }
        }
      } else if (last && last.type === "sup" && nodes.length >= 2) {
        const prev = nodes[nodes.length - 2];
        if (prev && prev.type === "text" && !/\s$/.test(prev.value)) {
          const numMatch = prev.value.match(/(?:^|[\s(=+\-×·:<>,;])(-?(?:\d+(?:,\d+)?|[a-zA-Z0-9]*[a-zA-Z]))$/);
          const denMatch = input
            .slice(i + 1)
            .match(/^((?:\d+(?:,\d+)?|[a-zA-Z0-9]*[a-zA-Z])(?:\^(?:\{[^}]*\}|\([^)]*\)|-?\d+|[a-zA-Z]))?|\([^)]+\))/);
          if (numMatch && denMatch) {
            const supNode = nodes.pop()!;
            const numStr = numMatch[1];
            const denStr = denMatch[1];
            const denEnd = i + 1 + denStr.length;
            const denInner = denStr.startsWith("(") ? denStr.slice(1, -1) : denStr;
            prev.value = prev.value.slice(0, prev.value.length - numStr.length);
            if (!prev.value) nodes.pop();
            nodes.push({
              type: "frac",
              num: [{ type: "text", value: numStr }, supNode],
              den: parseMathExpr(denInner),
            });
            i = denEnd;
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
// Xuất HTML an toàn cho reportHtml / exerciseSheetHtml (tải file HTML & in)
// ---------------------------------------------------------------------------

export function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderNodesHtml(nodes: MathNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return escHtml(node.value).replace(/\n/g, "<br/>");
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
          return `<span class="math-sqrt">${idxHtml}<svg class="math-sqrt-hook" viewBox="0 0 12 22" preserveAspectRatio="none" aria-hidden="true"><path d="M0.5 12.5 L3.4 11.2 L6.8 21 L11.6 0.65 L12 0.65" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg><span class="math-radicand">${renderNodesHtml(node.body)}</span></span>`;
        }
        case "overline":
          return `<span class="math-overline">${renderNodesHtml(node.body)}</span>`;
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

export const MATH_CSS = `
  .math-sup, .math-sub { font-size: 0.74em; line-height: 0; position: relative; vertical-align: baseline; }
  .math-sup { top: -0.44em; margin-left: 0.04em; }
  .math-sub { bottom: -0.22em; margin-left: 0.04em; }
  .math-frac {
    display: inline-flex; flex-direction: column; align-items: center;
    vertical-align: middle; margin: 0.08em 0.18em; font-size: 0.9em; line-height: 1.15;
  }
  .math-frac .math-num {
    border-bottom: 1.3px solid currentColor; padding: 0 0.28em 1.5px;
    text-align: center; width: 100%;
  }
  .math-frac .math-den { padding: 1.5px 0.28em 0; text-align: center; }
  .math-sqrt {
    display: inline-flex; align-items: stretch; vertical-align: middle; margin: 0.08em 0.1em;
  }
  .math-root-idx {
    font-size: 0.68em; line-height: 1; align-self: flex-start;
    margin-right: -0.32em; margin-top: 0.04em; position: relative; z-index: 1;
  }
  .math-sqrt-hook { width: 0.68em; min-width: 9px; flex: none; display: block; overflow: visible; }
  .math-radicand {
    border-top: 1.35px solid currentColor; padding: 0.12em 0.24em 0 0.12em; line-height: 1.25;
  }
  .math-overline {
    border-top: 1.3px solid currentColor; padding-top: 0.05em; display: inline-block; line-height: 1.15;
  }
`;
