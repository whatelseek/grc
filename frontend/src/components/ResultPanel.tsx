import { Link } from "react-router-dom";

import { DAMAGE_LABELS, criticality, criticalityClass, hours } from "../lib/format";
import { RPO_SCALE_HOURS, RTO_SCALE_HOURS, currentMissing, recoveryGap, toHours } from "../lib/recovery";
import type { Answer, Issue, Result, Template } from "../lib/types";

interface Props {
  result: Result;
  template: Template;
  answers: Map<number, Answer>;
  codePart: Map<number, number>;
}

const PART_ROLE: Record<number, string> = {
  6: "ИТ-владелец",
};

function partLabel(template: Template, part: number): string {
  const title = template.parts.find((item) => item.number === part)?.title ?? `Часть ${part}`;
  const role = PART_ROLE[part];
  return role ? `${title} · ${role}` : title;
}

export default function ResultPanel({ result, template, answers, codePart }: Props) {
  const { progress } = result;
  const percent = progress.required_total
    ? Math.round((progress.required_filled / progress.required_total) * 100)
    : 0;

  const damageCodes = template.matrices.reduce((count, matrix) => count + matrix.rows.length, 0);
  const weights = template.matrices[0]?.rows.map((row) => row.weight) ?? [];
  const weightNote =
    weights.length > 0
      ? `веса ${Math.max(...weights).toFixed(2)} … ${Math.min(...weights).toFixed(2)}`
      : null;

  const currentRto = toHours(answers.get(79)?.text, RTO_SCALE_HOURS);
  const currentRpo = toHours(answers.get(80)?.text, RPO_SCALE_HOURS);

  const groups = new Map<number, Issue[]>();
  for (const issue of result.issues) {
    const part = codePart.get(issue.code) ?? 0;
    groups.set(part, [...(groups.get(part) ?? []), issue]);
  }
  const grouped = [...groups.entries()].sort((a, b) => a[0] - b[0]);

  return (
    <aside className="side">
      <div className="card">
        <h3>Прогресс</h3>
        <div className="bar">
          <div className="bar-fill" style={{ width: `${percent}%` }} />
        </div>
        <p className="muted">
          {progress.required_filled} из {progress.required_total} обязательных вопросов
        </p>
        {progress.warnings > 0 && <p className="muted">Замечаний: {progress.warnings}</p>}
      </div>

      <div className="card">
        <h3>Расчёт</h3>
        <dl className="metrics">
          <div>
            <dt>Общая критичность</dt>
            <dd>
              <span className={criticalityClass(result.overall_criticality)}>
                {criticality(result.overall_criticality)}
              </span>
            </dd>
            <dd className="trace">
              <Link to="?part=3">из {damageCodes} оценок ущерба</Link>
              {weightNote && <span> · {weightNote}</span>}
            </dd>
          </div>
          <div>
            <dt>MTPD</dt>
            <dd>{hours(result.mtpd_hours, result.mtpd_beyond_scale)}</dd>
            <dd className="trace">
              <Link to="?part=5#q76">Ввести MTPD</Link>
            </dd>
          </div>
          <div>
            <dt>RTO расчётный</dt>
            <dd>{hours(result.rto_hours)}</dd>
            <dd className="trace">
              <Link to="?part=5#q77">Ввести RTO</Link>
              {" · "}
              <Link to="?part=6#q79">текущий RTO</Link>
            </dd>
          </div>
          <div>
            <dt>RPO расчётный</dt>
            <dd>{hours(result.rpo_hours)}</dd>
            <dd className="trace">
              <Link to="?part=5#q78">Ввести RPO</Link>
              {" · "}
              <Link to="?part=6#q80">текущий RPO</Link>
            </dd>
          </div>
        </dl>

        <table className="table small">
          <thead>
            <tr>
              <th>Тип ущерба</th>
              <th>Простой</th>
              <th>Потеря данных</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(result.criticality_by_type).map(([type, series]) => (
              <tr key={type}>
                <th scope="row">{DAMAGE_LABELS[type] ?? type}</th>
                <td>{criticality(series.availability?.criticality ?? null)}</td>
                <td>{criticality(series.integrity?.criticality ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Разрыв восстановления</h3>
        <p className="muted">
          Главный вывод оценки: насколько текущая возможность отстаёт от требуемой.
        </p>
        <RecoveryCompare
          label="RTO"
          required={result.rto_hours}
          current={currentRto.hours}
          beyond={currentRto.beyond}
          question={79}
        />
        <RecoveryCompare
          label="RPO"
          required={result.rpo_hours}
          current={currentRpo.hours}
          beyond={currentRpo.beyond}
          question={80}
        />
        <ul className="gap-legend">
          <li><span className="swatch required" /> Требуется (расчёт)</li>
          <li><span className="swatch current" /> Сейчас (вопросы 79–80)</li>
          <li><span className="swatch gap" /> Разрыв</li>
        </ul>
      </div>

      {grouped.length > 0 && (
        <div className="card">
          <h3>Замечания · {result.issues.length}</h3>
          <div className="issues">
            {grouped.map(([part, issues]) => (
              <section key={part}>
                <h4>{part ? partLabel(template, part) : "Без части"}</h4>
                <ul>
                  {issues.map((issue) => (
                    <li key={`${issue.code}-${issue.severity}`}>
                      <Link to={`?part=${part || 1}#q${issue.code}`}>№{issue.code}</Link>{" "}
                      <span className={issue.severity === "warning" ? "warn" : "todo"}>{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

function RecoveryCompare({
  label,
  required,
  current,
  beyond,
  question,
}: {
  label: string;
  required: number | null;
  current: number | null;
  beyond: boolean;
  question: number;
}) {
  const missing = currentMissing(required, current, beyond);
  const gap = recoveryGap(required, current, beyond);
  const behind = (gap ?? 0) > 0;
  const currentText = missing ? "не указано" : beyond ? "вне шкалы" : hours(current);
  const gapText =
    required === null
      ? "расчёт появится после оценок ущерба"
      : missing
        ? "неизвестно"
        : behind
          ? `${beyond ? "не менее " : ""}${hours(gap)}`
          : "нет";

  return (
    <div className="gap-row">
      <div className="gap-row-head">
        <strong>{label}</strong>
        <span>
          {hours(required)}
          <span className="muted"> → </span>
          <Link to={`?part=6#q${question}`}>{currentText}</Link>
        </span>
      </div>
      <GapTrack required={required} current={current} beyond={beyond} missing={missing} behind={behind} />
      <p className={behind ? "gap-short" : "muted"}>
        {behind ? "Отставание " : "Разрыв: "}
        {gapText}
      </p>
    </div>
  );
}

/** Log scale from 2 minutes to a month, the same span GapDumbbell uses for the portfolio. */
function GapTrack({
  required,
  current,
  beyond,
  missing,
  behind,
}: {
  required: number | null;
  current: number | null;
  beyond: boolean;
  missing: boolean;
  behind: boolean;
}) {
  if (required === null) return <div className="gap-track empty" />;
  const min = 1 / 30;
  const max = 720;
  const place = (value: number) => {
    const clamped = Math.min(max, Math.max(min, value));
    return (Math.log(clamped / min) / Math.log(max / min)) * 100;
  };
  const need = place(required);
  const now = beyond ? place(168) : missing || current === null ? null : place(current);
  return (
    <div className="gap-track" aria-hidden="true">
      {now !== null && (
        <span
          className={behind ? "gap-line behind" : "gap-line"}
          style={{ left: `${Math.min(need, now)}%`, width: `${Math.abs(now - need)}%` }}
        />
      )}
      <span className="gap-mark required" style={{ left: `${need}%` }} />
      {now !== null && <span className="gap-mark current" style={{ left: `${now}%` }} />}
    </div>
  );
}
