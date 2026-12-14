import type { Answer, Issue, TemplateQuestion, Template } from "../lib/types";

/** These four questions are the RTO/RPO inputs. The long prompt stays; the name is what an admin scans for. */
const RECOVERY_LABEL: Record<number, string> = {
  76: "MTPD",
  77: "RTO",
  78: "RPO",
  79: "Текущий RTO",
  80: "Текущий RPO",
};

interface Props {
  question: TemplateQuestion;
  answer: Answer | undefined;
  template: Template;
  disabled: boolean;
  issue: Issue | null;
  onChange: (patch: Partial<Answer>) => void;
}

export default function QuestionField({ question, answer, template, disabled, issue, onChange }: Props) {
  const options = question.option_list ? template.option_lists[question.option_list] ?? [] : [];
  const value = answer?.text ?? "";
  const questionId = `q${question.code}`; // anchor for issue links / scroll-margin-top
  const fieldId = `${questionId}-field`;  // distinct id for the form control
  const issueId = issue ? `${questionId}-issue` : undefined;
  const invalid = issue != null;
  const issueClass = issue?.severity === "warning" ? "warn" : "todo";
  const metric = RECOVERY_LABEL[question.code];
  const accessibleName = metric ? `${metric}. ${question.text}` : question.text;

  return (
    <div className="question" id={questionId}>
      <div className="question-head">
        <span className="code">{question.code}</span>
        <div>
          <div className="question-text">
            {metric && <span className="metric-tag">{metric}</span>}
            {question.text}
            {!question.required && <span className="muted"> · необязательно</span>}
          </div>
          {question.help && <div className="help">{question.help}</div>}
        </div>
      </div>

      <div className="question-input">
        {question.kind === "text" && (
          <label htmlFor={fieldId}>
            <span className="sr-only">{accessibleName}</span>
            <input
              id={fieldId}
              type="text"
              value={value}
              disabled={disabled}
              onChange={(e) => onChange({ text: e.target.value })}
              aria-describedby={issueId}
              aria-invalid={invalid}
            />
          </label>
        )}

        {question.kind === "textarea" && (
          <label htmlFor={fieldId}>
            <span className="sr-only">{accessibleName}</span>
            <textarea
              id={fieldId}
              rows={3}
              value={value}
              disabled={disabled}
              onChange={(e) => onChange({ text: e.target.value })}
              aria-describedby={issueId}
              aria-invalid={invalid}
            />
          </label>
        )}

        {question.kind === "select" && (
          <label htmlFor={fieldId}>
            <span className="sr-only">{accessibleName}</span>
            <select
              id={fieldId}
              value={value}
              disabled={disabled}
              onChange={(e) => onChange({ text: e.target.value })}
              aria-describedby={issueId}
              aria-invalid={invalid}
            >
              <option value="">— выберите —</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}

        {question.kind === "select_text" && (
          <div className="stack">
            <label htmlFor={`${questionId}-select`}>
              <span className="sr-only">{accessibleName} (выбор)</span>
              <select
                id={`${questionId}-select`}
                value={answer?.selections?.[0] ?? ""}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ selections: e.target.value ? [e.target.value] : null, text: value })
                }
                aria-describedby={issueId}
                aria-invalid={invalid}
              >
                <option value="">— выберите —</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={`${questionId}-textarea`}>
              <span className="sr-only">Пояснение</span>
              <textarea
                id={`${questionId}-textarea`}
                rows={2}
                placeholder="Пояснение"
                value={value}
                disabled={disabled}
                onChange={(e) => onChange({ text: e.target.value, selections: answer?.selections ?? null })}
                aria-describedby={issueId}
                aria-invalid={invalid}
              />
            </label>
          </div>
        )}

        {question.kind === "multiselect3" && (
          <div className="stack" role="group" aria-labelledby={`${questionId}-label`}>
            <span id={`${questionId}-label`} className="sr-only">{accessibleName}</span>
            {[0, 1, 2].map((index) => (
              <label key={index} htmlFor={`${questionId}-select-${index}`}>
                <span className="sr-only">{index === 0 ? "Основная область" : "Дополнительная область"}</span>
                <select
                  id={`${questionId}-select-${index}`}
                  value={answer?.selections?.[index] ?? ""}
                  disabled={disabled}
                  onChange={(e) => {
                    const next = [...(answer?.selections ?? [])];
                    next[index] = e.target.value;
                    const cleaned = next.filter(Boolean);
                    onChange({
                      selections: cleaned.length ? cleaned : null,
                      text: cleaned.join(", ") || null,
                    });
                  }}
                  aria-describedby={issueId}
                  aria-invalid={invalid}
                >
                  <option value="">{index === 0 ? "— основная область —" : "— ещё область —"}</option>
                  {options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </div>

      {issue && (
        <div id={issueId} className={issueClass} role="alert">
          {issue.message}
        </div>
      )}
    </div>
  );
}