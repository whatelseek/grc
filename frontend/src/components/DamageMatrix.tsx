import { useState } from "react";

import { DAMAGE_LABELS } from "../lib/format";
import type { Answer, Issue, Matrix } from "../lib/types";

interface Props {
  matrix: Matrix;
  levels: string[];
  answers: Map<number, Answer>;
  issues: Map<number, Issue>;
  disabled: boolean;
  onChange: (code: number, level: string) => void;
}

/** The workbook keeps «<тип> ущерб» as the first line of the prompt; the heading shows it already. */
function promptBody(prompt: string): string {
  const [first, ...rest] = prompt.split("\n");
  return rest.length ? rest.join("\n") : first;
}

function levelClass(level: string): string {
  if (level === "Крайне высокий") return "chip chip-extreme";
  if (level === "Высокий") return "chip chip-high";
  if (level === "Средний") return "chip chip-medium";
  if (level === "Низкий") return "chip chip-low";
  return "chip";
}

/** Area-and-level text already stored on the template. Nothing is scored here. */
function levelDescription(matrix: Matrix, level: string): string {
  return matrix.descriptions
    .map((description) => {
      const text = description.levels[level];
      if (!text) return null;
      return description.area ? `${description.area}: ${text}` : text;
    })
    .filter((line): line is string => Boolean(line))
    .join("\n\n");
}

export default function DamageMatrix({ matrix, levels, answers, issues, disabled, onChange }: Props) {
  const [openDescriptions, setOpenDescriptions] = useState(false);
  const [hint, setHint] = useState<{ level: string; text: string } | null>(null);
  const perArea = matrix.descriptions.length > 1;
  const hintId = `matrix-${matrix.part}-${matrix.damage_type}-hint`;

  return (
    <section className="card matrix">
      <header>
        <h3>{DAMAGE_LABELS[matrix.damage_type] ?? matrix.damage_type} ущерб</h3>
        <p className="muted pre">{promptBody(matrix.prompt)}</p>
        <button type="button" className="link" onClick={() => setOpenDescriptions((open) => !open)}>
          {openDescriptions ? "Скрыть описания уровней" : "Показать описания уровней ущерба"}
        </button>
      </header>

      {openDescriptions && (
        <div className="levels">
          <table className="table levels-table">
            <thead>
              <tr>
                {perArea && <th>Функциональная область</th>}
                {levels.map((level) => (
                  <th key={level}>{level}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.descriptions.map((description, index) => (
                <tr key={description.area ?? index}>
                  {perArea && <th scope="row">{description.area}</th>}
                  {levels.map((level) => (
                    <td key={level} className="pre small">
                      {description.levels[level] ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <table className="table pick-grid">
        <thead>
          <tr>
            <th className="period-col">Срок</th>
            {levels.map((level) => (
              <th key={level}>{level}</th>
            ))}
            <th className="picked-col">Выбрано</th>
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((row) => {
            const issue = issues.get(row.code);
            const selected = answers.get(row.code)?.level ?? "";
            const rowId = `q${row.code}`;
            const groupId = `${rowId}-group`;
            return (
              <tr key={row.code} id={rowId} className={issue?.severity === "warning" ? "row-warn" : ""}>
                <th scope="row" className="period-col" id={groupId}>
                  <span className="code">{row.code}</span> {row.label}
                  <span className="weight">вес {row.weight.toFixed(2)}</span>
                  {issue && (
                    <div className={issue.severity === "warning" ? "warn" : "todo"}>{issue.message}</div>
                  )}
                </th>
                {levels.map((level) => {
                  const description = levelDescription(matrix, level);
                  const descId = `${rowId}-level-${level}-desc`;
                  return (
                    <td key={level} className={selected === level ? "pick picked" : "pick"}>
                      <label
                        onMouseEnter={() => setHint({ level, text: description })}
                        onFocus={() => setHint({ level, text: description })}
                      >
                        <input
                          type="radio"
                          name={`q${row.code}`}
                          checked={selected === level}
                          disabled={disabled}
                          onChange={() => onChange(row.code, level)}
                          aria-labelledby={`${groupId} ${rowId}-level-${level}`}
                          aria-describedby={description ? descId : undefined}
                          aria-invalid={issue != null}
                        />
                        <span id={`${rowId}-level-${level}`} className="sr-only">
                          {row.label}, {level}
                        </span>
                        {description && (
                          <span id={descId} className="sr-only">
                            {description}
                          </span>
                        )}
                      </label>
                    </td>
                  );
                })}
                <td className="picked-col">
                  {selected ? <span className={levelClass(selected)}>{selected}</span> : <span className="muted">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p id={hintId} className="level-hint pre" aria-live="polite">
        {hint ? (
          <>
            <span className={levelClass(hint.level)}>{hint.level}</span> {hint.text}
          </>
        ) : (
          <span className="muted">Наведите или сфокусируйте ячейку, чтобы увидеть описание уровня.</span>
        )}
      </p>
    </section>
  );
}
