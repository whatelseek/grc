import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import DamageMatrix from "../components/DamageMatrix";
import QuestionField from "../components/QuestionField";
import ResultPanel from "../components/ResultPanel";
import { api, getToken } from "../lib/api";
import { canEdit, useAuth } from "../lib/auth";
import { confirmAction } from "../lib/confirm";
import type { Answer, Issue, SurveyDetail, Template, User } from "../lib/types";

const AUTOSAVE_DELAY_MS = 700;

const PART_SUBJECT: Record<number, string> = {
  1: "Система",
  2: "Последствия",
  3: "Простой",
  4: "Потеря данных",
  5: "RTO / RPO",
  6: "Текущие RTO / RPO",
};

const STATUS_STEPS = ["draft", "submitted", "reviewed"] as const;
const STATUS_STEP_LABELS: Record<(typeof STATUS_STEPS)[number], string> = {
  draft: "Черновик",
  submitted: "Отправлен",
  reviewed: "Проверен",
};

function filled(answer: Answer | undefined): boolean {
  if (!answer) return false;
  if (answer.level) return true;
  if (answer.selections?.length) return true;
  return Boolean((answer.text ?? "").trim());
}

export default function SurveyPage() {
  const { surveyId } = useParams<{ surveyId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [template, setTemplate] = useState<Template | null>(null);
  const [survey, setSurvey] = useState<SurveyDetail | null>(null);
  const [answers, setAnswers] = useState<Map<number, Answer>>(new Map());
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [assigneeName, setAssigneeName] = useState<string | null>(null);

  const pending = useRef<Map<number, Answer>>(new Map());
  const timer = useRef<number | null>(null);
  const flushing = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    if (!surveyId) return;
    Promise.all([api.get<Template>("/template"), api.get<SurveyDetail>(`/surveys/${surveyId}`)])
      .then(([templateData, surveyData]) => {
        setTemplate(templateData);
        setSurvey(surveyData);
        setAnswers(new Map(surveyData.answers.map((a) => [a.question_code, a])));
      })
      .catch((err) => setError(err.message));
  }, [surveyId]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!surveyId || pending.current.size === 0) return true;
    // If a flush is already in flight, return that promise so callers await it
    if (flushing.current) return flushing.current;

    // Snapshot the batch to send; do NOT clear pending before awaiting
    const batch = [...pending.current.values()];
    // Track which keys we are sending so we can selectively clear on success
    const sentKeys = new Set(batch.map((ans) => ans.question_code));

    const flushPromise = (async () => {
      setSaving("saving");
      try {
        const updated = await api.patch<SurveyDetail>(`/surveys/${surveyId}/answers`, {
          answers: batch,
        });
        // On success: remove a pending key only if its current value is still the
        // same object we sent — keep any newer edit queued while the request was in flight.
        for (const key of sentKeys) {
          const sent = batch.find((a) => a.question_code === key);
          const current = pending.current.get(key);
          if (current === sent || (current && sent && JSON.stringify(current) === JSON.stringify(sent))) {
            pending.current.delete(key);
          }
        }
        setSurvey(updated);
        // Only show "saved" if queue is actually empty after this flush
        if (pending.current.size === 0) {
          setSaving("saved");
        }
        // Re-arm timer if there are still pending edits
        if (pending.current.size > 0) {
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
        }
        return true;
      } catch (err) {
        setSaving("error");
        setError(err instanceof Error ? err.message : "Не удалось сохранить");
        // On failure: do NOT re-merge the batch over pending. Pending was never cleared,
        // so the failed values (and any newer edits) are already there; a blind re-set
        // would reintroduce silent loss.
        // Re-throw so callers (one-way actions) can treat failed flush as hard stop
        throw err;
      }
    })();

    flushing.current = flushPromise;
    try {
      return await flushPromise;
    } finally {
      flushing.current = null;
    }
  }, [surveyId]);

  // Save on unmount/tab close using keepalive fetch so pending answers have a working last-chance send
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (pending.current.size > 0) {
        // Try to send via sendBeacon/keepalive fetch
        const batch = [...pending.current.values()];
        const data = JSON.stringify({ answers: batch });
        const url = `${api.baseUrl}/surveys/${surveyId}/answers`;
        const token = getToken();
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (token) headers["Authorization"] = `Bearer ${token}`;
        try {
          if (navigator.sendBeacon) {
            // sendBeacon doesn't support custom headers, fall back to keepalive fetch when we have a token
            if (token) {
              fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
            } else {
              navigator.sendBeacon(url, data);
            }
          } else {
            fetch(url, { method: "PATCH", body: data, keepalive: true, headers });
          }
        } catch {
          // ignore
        }
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => {
      window.removeEventListener("beforeunload", handler);
    };
  }, [surveyId]);

  const queue = useCallback(
    (code: number, patch: Partial<Answer>) => {
      setAnswers((previous) => {
        const current = previous.get(code) ?? {
          question_code: code,
          text: null,
          level: null,
          selections: null,
        };
        const next: Answer = { ...current, ...patch, question_code: code };
        const map = new Map(previous);
        map.set(code, next);
        pending.current.set(code, next);
        return map;
      });
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [flush],
  );

  const issues = useMemo(() => {
    const map = new Map<number, Issue>();
    for (const issue of survey?.result.issues ?? []) {
      // A warning is more interesting than a "fill me in" hint on the same question.
      if (!map.has(issue.code) || issue.severity === "warning") map.set(issue.code, issue);
    }
    return map;
  }, [survey]);

  const codePart = useMemo(() => {
    const map = new Map<number, number>();
    if (!template) return map;
    for (const question of template.questions) map.set(question.code, question.part);
    for (const matrix of template.matrices) {
      for (const row of matrix.rows) map.set(row.code, matrix.part);
    }
    return map;
  }, [template]);

  useEffect(() => {
    if (!template) return;
    const raw = Number(searchParams.get("part"));
    if (template.parts.some((part) => part.number === raw)) return;
    const next = new URLSearchParams(searchParams);
    next.set("part", "1");
    setSearchParams(next, { replace: true });
  }, [template, searchParams, setSearchParams]);

  useEffect(() => {
    const match = /^#q(\d+)$/.exec(location.hash);
    if (!match || !template) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`q${match[1]}`);
      if (!target) return;
      target.scrollIntoView({ block: "start" });
      const focusable = target.querySelector<HTMLElement>("input, select, textarea");
      focusable?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.search, template]);

  useEffect(() => {
    if (!survey) return;
    if (!survey.assignee_id) {
      setAssigneeName(null);
      return;
    }
    if (user && survey.assignee_id === user.id) {
      setAssigneeName(user.full_name);
      return;
    }
    if (!canEdit(user)) return;
    let cancelled = false;
    api
      .get<User[]>("/users")
      .then((users) => {
        if (cancelled) return;
        setAssigneeName(users.find((item) => item.id === survey.assignee_id)?.full_name ?? null);
      })
      .catch(() => {
        if (!cancelled) setAssigneeName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [survey, user]);

  async function act(action: "submit" | "reopen" | "review") {
    if (!surveyId) return;
    // Confirm one-way actions
    let confirmed = true;
    if (action === "submit") {
      confirmed = await confirmAction("Отправить опрос на рассмотрение? После отправки изменить ответы нельзя без возврата в работу.");
    } else if (action === "review") {
      confirmed = await confirmAction("Принять опрос? Это действие нельзя отменить.");
    }
    if (!confirmed) return;

    // Gate one-way actions on empty pending queue after flush
    // Loop flush-until-empty with a small bound (max 3 retries)
    // flush() throws on failure (reject path); catch to treat failed flush as hard stop
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await flush();
      } catch {
        setError("Несохранённые изменения — опрос не отправлен. Попробуйте ещё раз.");
        return;
      }
      if (pending.current.size === 0) {
        break;
      }
      // If we're at the last attempt and still have pending, fail closed
      if (attempt === 2) {
        setError("Несохранённые изменения — опрос не отправлен. Попробуйте ещё раз.");
        return;
      }
    }
    // Final check: abort if pending is still non-empty
    if (pending.current.size > 0) {
      setError("Несохранённые изменения — опрос не отправлен. Попробуйте ещё раз.");
      return;
    }

    setError(null);
    try {
      setSurvey(await api.post<SurveyDetail>(`/surveys/${surveyId}/${action}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Действие не выполнено");
    }
  }

  if (error && !survey) return <div className="page error">{error}</div>;
  if (!template || !survey) return <div className="page">Загрузка…</div>;

  const sheet = template;
  const readOnly = survey.status === "reviewed" || (survey.status === "submitted" && !canEdit(user));
  const requestedPart = Number(searchParams.get("part"));
  const activePart = template.parts.some((part) => part.number === requestedPart) ? requestedPart : 1;
  const questionsByPart = new Map<number, typeof template.questions>();
  for (const question of template.questions) {
    questionsByPart.set(question.part, [...(questionsByPart.get(question.part) ?? []), question]);
  }

  function partProgress(partNumber: number) {
    const questions = (questionsByPart.get(partNumber) ?? []).filter((question) => question.required);
    const rows = sheet.matrices
      .filter((matrix) => matrix.part === partNumber)
      .flatMap((matrix) => matrix.rows);
    const required = [...questions.map((question) => question.code), ...rows.map((row) => row.code)];
    const done = required.filter((code) => filled(answers.get(code))).length;
    const warning = required.some((code) => issues.get(code)?.severity === "warning")
      || (questionsByPart.get(partNumber) ?? []).some((question) => issues.get(question.code)?.severity === "warning");
    return { done, total: required.length, warning };
  }

  const showEveryPart = user?.role === "admin";

  function selectPart(partNumber: number) {
    const next = new URLSearchParams(searchParams);
    next.set("part", String(partNumber));
    navigate({
      pathname: location.pathname,
      search: `?${next.toString()}`,
      hash: showEveryPart ? `part-${partNumber}` : "",
    });
    if (showEveryPart) {
      window.requestAnimationFrame(() => {
        document.getElementById(`part-${partNumber}`)?.scrollIntoView({ block: "start" });
      });
    }
  }

  const saveStatusText = saving === "saving" ? "Сохранение…" : saving === "saved" ? "Сохранено" : saving === "error" ? "Ошибка сохранения" : "";
  const statusIndex = STATUS_STEPS.indexOf(survey.status);
  const visibleParts = showEveryPart ? template.parts : template.parts.filter((part) => part.number === activePart);

  return (
    <div className="page survey">
      <div className="survey-main">
        <header className="survey-head">
          <div>
            <h1>
              <Link to={`/clients/${survey.client_id}`}>{survey.client_name}</Link>
              <span aria-hidden="true"> › </span>
              {survey.system_name}
            </h1>
            <p className="muted">
              Шаблон {survey.template_version}
              {" · "}
              {assigneeName ?? (survey.assignee_id ? "исполнитель назначен" : "исполнитель не назначен")}
            </p>
            <ol className="status-chain" aria-label="Статус опросника">
              {STATUS_STEPS.map((step, index) => {
                const state = index < statusIndex ? "done" : index === statusIndex ? "current" : "todo";
                return (
                  <li key={step} className={state} aria-current={state === "current" ? "step" : undefined}>
                    {STATUS_STEP_LABELS[step]}
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="actions">
            <span className={`save save-${saving}`} role="status" aria-live="polite" aria-atomic="true">
              {saveStatusText}
            </span>
            {survey.status === "draft" && !readOnly && (
              <button type="button" onClick={() => act("submit")}>
                Отправить
              </button>
            )}
            {survey.status === "submitted" && canEdit(user) && (
              <>
                <button type="button" onClick={() => act("reopen")}>
                  Вернуть в работу
                </button>
                <button type="button" onClick={() => act("review")}>
                  Принять
                </button>
              </>
            )}
          </div>
        </header>

        {error && <div className="error">{error}</div>}

        <nav className="part-stepper" aria-label="Части опросника">
          {template.parts.map((part) => {
            const progress = partProgress(part.number);
            const active = part.number === activePart;
            return (
              <button
                key={part.number}
                type="button"
                className={active ? "part-step active" : "part-step"}
                aria-current={active ? "step" : undefined}
                onClick={() => selectPart(part.number)}
              >
                <span className="part-step-title">
                  Часть {part.number}
                  {progress.warning && <span className="warn-dot" title="Есть замечания" />}
                </span>
                <span className="part-step-subject">{PART_SUBJECT[part.number] ?? part.title}</span>
                <span className="part-step-count">
                  {progress.total > 0 ? `${progress.done}/${progress.total}` : "необязательно"}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="card">
          <button type="button" className="link" onClick={() => setShowInstructions((open) => !open)}>
            {showInstructions ? "Скрыть инструкцию" : "Инструкция по заполнению"}
          </button>
          {showInstructions && (
            <div className="instructions">
              {template.instructions.map((line) => (
                <p key={line} className="pre">
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>

        {visibleParts.map((part) => (
          <section className="part" id={`part-${part.number}`} key={part.number}>
            <h2>
              {part.title}
              {part.number === 6 && <span className="part-role"> · ИТ-владелец</span>}
            </h2>
            {part.number === 5 && (
              <p className="muted">Здесь вводятся MTPD, RTO и RPO. Выберите срок в списке у каждого пункта.</p>
            )}
            {part.number === 6 && (
              <p className="muted">Здесь вводятся текущие RTO и RPO: как система восстанавливается сейчас.</p>
            )}

            {(questionsByPart.get(part.number) ?? []).map((question) => (
              <div className="card" key={question.code}>
                <QuestionField
                  question={question}
                  answer={answers.get(question.code)}
                  template={template}
                  disabled={readOnly}
                  issue={issues.get(question.code) ?? null}
                  onChange={(patch) => queue(question.code, patch)}
                />
              </div>
            ))}

            {template.matrices
              .filter((matrix) => matrix.part === part.number)
              .map((matrix) => (
                <DamageMatrix
                  key={`${matrix.part}-${matrix.damage_type}`}
                  matrix={matrix}
                  levels={template.levels}
                  answers={answers}
                  issues={issues}
                  disabled={readOnly}
                  onChange={(code, level) => queue(code, { level })}
                />
              ))}
          </section>
        ))}
      </div>

      <ResultPanel result={survey.result} template={template} answers={answers} codePart={codePart} />
    </div>
  );
}