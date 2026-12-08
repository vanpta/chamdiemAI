import { Fragment, type ReactNode } from "react";
import { parseRichMathText, type MathNode } from "./math";

function renderNodesReact(nodes: MathNode[], keyPrefix = "m"): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
      case "var":
        return (
          <span className="math-var" key={key}>
            {node.value}
          </span>
        );
      case "upright":
        return (
          <span className="math-upright" key={key}>
            {node.value}
          </span>
        );
      case "sup":
        return (
          <sup className="math-sup" key={key}>
            {renderNodesReact(node.exp, key)}
          </sup>
        );
      case "sub":
        return (
          <sub className="math-sub" key={key}>
            {renderNodesReact(node.sub, key)}
          </sub>
        );
      case "frac":
        return (
          <span className="math-frac" key={key}>
            <span className="math-num">{renderNodesReact(node.num, `${key}n`)}</span>
            <span className="math-den">{renderNodesReact(node.den, `${key}d`)}</span>
          </span>
        );
      case "sqrt":
        return (
          <span className="math-sqrt" key={key}>
            {node.index && (
              <sup className="math-root-idx">
                {renderNodesReact(node.index, `${key}i`)}
              </sup>
            )}
            <span className="math-sqrt-sign" aria-hidden="true">
              <svg className="math-sqrt-hook" preserveAspectRatio="none">
                <line
                  x1="6%"
                  y1="57%"
                  x2="28%"
                  y2="49%"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
                <line
                  x1="28%"
                  y1="49%"
                  x2="54%"
                  y2="94%"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="54%"
                  y1="94%"
                  x2="100%"
                  y2="0.7"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="math-radicand">
              {renderNodesReact(node.body, `${key}b`)}
            </span>
          </span>
        );
      case "overline":
        return (
          <span className="math-overline" key={key}>
            {renderNodesReact(node.body, `${key}o`)}
          </span>
        );
      case "vec":
        return (
          <span className="math-vec" key={key}>
            <span className="math-vec-arrow" aria-hidden="true">
              {node.dir === "left" ? (
                <>
                  <svg className="math-vec-tip" viewBox="0 0 6 8">
                    <polyline
                      points="5,1 1,4 5,7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="math-vec-shaft" />
                </>
              ) : (
                <>
                  <span className="math-vec-shaft" />
                  <svg className="math-vec-tip" viewBox="0 0 6 8">
                    <polyline
                      points="1,1 5,4 1,7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </>
              )}
            </span>
            <span className="math-vec-body">
              {renderNodesReact(node.body, `${key}v`)}
            </span>
          </span>
        );
      case "hat":
        return (
          <span className="math-hat" key={key}>
            <svg
              className="math-hat-svg"
              viewBox="0 0 100 14"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polyline
                points="4,12 50,2 96,12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span className="math-hat-body">
              {renderNodesReact(node.body, `${key}h`)}
            </span>
          </span>
        );
      case "cases":
        return (
          <span className="math-cases" key={key}>
            <span className="math-cases-brace" aria-hidden="true">
              <svg
                className="math-cases-svg"
                viewBox="0 0 18 100"
                preserveAspectRatio="none"
              >
                <path
                  d="M16 2 C8 2 9 10 9 20 L9 41 C9 47 5 50 2 50 C5 50 9 53 9 59 L9 80 C9 90 8 98 16 98"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </span>
            <span className="math-cases-rows">
              {node.rows.map((row, rIdx) => (
                <span className="math-case-row" key={`${key}r${rIdx}`}>
                  {renderNodesReact(row, `${key}r${rIdx}`)}
                </span>
              ))}
            </span>
          </span>
        );
      case "expr":
        return (
          <span className="math-expr" key={key}>
            {renderNodesReact(node.children, `${key}e`)}
          </span>
        );
      case "group":
        return (
          <Fragment key={key}>
            {renderNodesReact(node.children, `${key}g`)}
          </Fragment>
        );
    }
  });
}

export function MathText({ text }: { text: string }) {
  if (!text) return null;
  return <>{renderNodesReact(parseRichMathText(text))}</>;
}
