import { Fragment, type ReactNode } from "react";
import { parseRichMathText, type MathNode } from "./math";

function renderNodesReact(nodes: MathNode[], keyPrefix = "m"): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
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
            <svg
              className="math-sqrt-hook"
              viewBox="0 0 12 22"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0.5 12.5 L3.4 11.2 L6.8 21 L11.6 0.65 L12 0.65"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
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
