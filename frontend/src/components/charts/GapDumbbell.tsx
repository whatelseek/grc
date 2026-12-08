import { hours } from "../../lib/format";
import ChartFrame from "./ChartFrame";
import { Tooltip, useTooltip } from "./Tooltip";

const REQUIRED = "var(--series-required)";
const CURRENT = "var(--series-current)";
const GAP = "var(--series-gap)";
const RING = "var(--mark-ring)";
const NEUTRAL = "var(--series-neutral)";

export interface RecoveryRow {
  survey_id: string;
  system_name: string;
  client_name: string;
  required_rto: number | null;
  current_rto: number | null;
  current_rto_beyond_scale: boolean;
  current_rto_missing: boolean;
  rto_gap: number | null;
  required_rpo: number | null;
  current_rpo: number | null;
  current_rpo_beyond_scale: boolean;
  current_rpo_missing: boolean;
  rpo_gap: number | null;
}

interface Props {
  rows: RecoveryRow[];
  metric: "rto" | "rpo";
}

/** Before → after per item, so a dumbbell: one hue in two shades, with the
 *  shortfall drawn in the status colour. The axis is logarithmic because the
 *  periods the questionnaire asks about span minutes to weeks. */
export default function GapDumbbell({ rows, metric }: Props) {
  const { tip, show, hide } = useTooltip();
  const required = (row: RecoveryRow) => (metric === "rto" ? row.required_rto : row.required_rpo);
  const current = (row: RecoveryRow) => (metric === "rto" ? row.current_rto : row.current_rpo);
  const beyond = (row: RecoveryRow) =>
    metric === "rto" ? row.current_rto_beyond_scale : row.current_rpo_beyond_scale;
  const missing = (row: RecoveryRow) =>
    metric === "rto" ? row.current_rto_missing : row.current_rpo_missing;
  const gap = (row: RecoveryRow) => (metric === "rto" ? row.rto_gap : row.rpo_gap);

  const plotted = rows
    .filter((row) => required(row) !== null && (current(row) !== null || beyond(row) || missing(row)))
    .sort((a, b) => (gap(b) ?? 0) - (gap(a) ?? 0))
    .slice(0, 12);

  const labelWidth = 170;
  const width = 1060;
  const rowHeight = 28;
  const height = plotted.length * rowHeight + 26;
  const axisRight = width - 24;

  // Minutes to a month on a log scale; 2 minutes is the shortest period asked about.
  const min = 1 / 30;
  const max = 720;
  const scale = (value: number) => {
    const clamped = Math.min(max, Math.max(min, value));
    const ratio = Math.log(clamped / min) / Math.log(max / min);
    return labelWidth + ratio * (axisRight - labelWidth);
  };
  const ticks = [1 / 30, 1, 8, 24, 168, 720];
  // The scale's last real step: anything worse is marked rather than placed.
  const BEYOND_AT = 168;

  return (
    <ChartFrame
      title={metric === "rto" ? "Разрыв по времени восстановления (RTO)" : "Разрыв по потере данных (RPO)"}
      caption={
        metric === "rto"
          ? "Расчётный объектив против фактического восстановления сейчас. Красным — отставание."
          : "Расчётный объектив против текущих настроек бэкапа. Красным — отставание."
      }
      legend={[
        { label: "Нужно по расчёту", color: REQUIRED },
        { label: "Фактически сейчас", color: CURRENT },
        { label: "Отставание", color: GAP },
      ]}
      empty={plotted.length === 0}
      emptyNote="Нужны ответы на вопросы 79–80 (текущие возможности) и рассчитанный объектив."
      table={
        <table className="table small">
          <thead>
            <tr>
              <th>Система</th>
              <th>Нужно</th>
              <th>Сейчас</th>
              <th>Отставание</th>
            </tr>
          </thead>
          <tbody>
            {plotted.map((row) => {
              const isMissing = missing(row);
              const isBeyond = beyond(row);
              return (
                <tr key={row.survey_id}>
                  <th scope="row">{row.system_name}</th>
                  <td>{hours(required(row))}</td>
                  <td>
                    {isMissing ? "не указано" : isBeyond ? "вне шкалы" : hours(current(row))}
                  </td>
                  <td>
                    {isMissing
                      ? "неизвестно (нет ответа на Q79/Q80)"
                      : (gap(row) ?? 0) > 0
                      ? `${isBeyond ? "не менее " : ""}${hours(gap(row))}`
                      : "нет"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      }
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="svg" role="img" aria-label="Разрыв восстановления">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={scale(tick)} y1={0} x2={scale(tick)} y2={height - 20} className="grid-line" />
            <text x={scale(tick)} y={height - 6} className="axis-label tick">
              {hours(tick)}
            </text>
          </g>
        ))}

        {plotted.map((row, index) => {
          const y = index * rowHeight + 14;
          const need = scale(required(row)!);
          const isMissing = missing(row);
          const isBeyond = beyond(row);
          const now = isBeyond ? scale(BEYOND_AT) : isMissing ? null : scale(current(row)!);
          const behind = (gap(row) ?? 0) > 0;
          const gapDisplay = isMissing
            ? "неизвестно (нет ответа на Q79/Q80)"
            : behind
            ? `${isBeyond ? "не менее " : ""}${hours(gap(row))}`
            : "Объектив выполняется";
          return (
            <g
              key={row.survey_id}
              onMouseMove={(event) =>
                show(event, [
                  row.system_name,
                  `Нужно: ${hours(required(row))}`,
                  `Сейчас: ${isMissing ? "не указано" : isBeyond ? "вне шкалы" : hours(current(row))}`,
                  gapDisplay,
                ])
              }
              onMouseLeave={hide}
            >
              <text x={0} y={y + 4} className="axis-label">
                {row.system_name.length > 24 ? `${row.system_name.slice(0, 23)}…` : row.system_name}
              </text>
              {now !== null && (
                <line
                  x1={Math.min(need, now)}
                  y1={y}
                  x2={Math.max(need, now)}
                  y2={y}
                  stroke={behind ? GAP : NEUTRAL}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              )}
              <circle cx={need} cy={y} r={5} fill={REQUIRED} stroke={RING} strokeWidth={2} />
              {isMissing ? (
                <>
                  <circle cx={need} cy={y} r={7} fill="transparent" stroke="var(--text-muted)" strokeWidth={2} strokeDasharray="4,4" />
                  <text x={need + 12} y={y + 4} className="value-label" fill="var(--text-muted)">
                    текущие возможности не указаны
                  </text>
                </>
              ) : isBeyond ? (
                <>
                  <circle cx={now!} cy={y} r={5} fill={RING} stroke={CURRENT} strokeWidth={2} />
                  <text x={now! + 10} y={y + 4} className="value-label">
                    дольше шкалы
                  </text>
                </>
              ) : (
                <circle cx={now!} cy={y} r={5} fill={CURRENT} stroke={RING} strokeWidth={2} />
              )}
              {/* A generous, invisible hit area: the marks themselves are small. */}
              <rect x={0} y={y - 12} width={width} height={24} fill="transparent" />
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </ChartFrame>
  );
}
