import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SurveyPage from "./SurveyPage";
import type { SurveyDetail, Template, User } from "../lib/types";

const user: User = {
  id: "u1",
  email: "a@vexa.example",
  full_name: "Анна Соколова",
  role: "consultant",
  is_active: true,
  client_ids: ["c1"],
};

vi.mock("../lib/auth", () => ({
  useAuth: () => ({ user, loading: false, login: vi.fn(), logout: vi.fn() }),
  canEdit: () => true,
}));

vi.mock("../lib/api", () => ({
  api: { baseUrl: "/api", get: vi.fn(), patch: vi.fn(), post: vi.fn() },
  getToken: () => "token",
}));

vi.mock("../lib/confirm", () => ({ confirmAction: vi.fn(async () => true) }));

import { api } from "../lib/api";

const template: Template = {
  title: "BIA",
  notes: "",
  instructions: ["Заполните по порядку."],
  levels: ["Низкий", "Средний", "Высокий", "Крайне высокий"],
  level_scores: {},
  option_lists: { rto_scale: ["4 часа", "24 часа"] },
  parts: [
    { number: 1, title: "Часть 1. О системе" },
    { number: 6, title: "Часть 6. Текущие возможности" },
  ],
  questions: [
    { code: 1, part: 1, kind: "text", text: "Имя", help: null, option_list: null, required: true },
    {
      code: 79,
      part: 6,
      kind: "select",
      text: "Как быстро система восстанавливается сейчас?",
      help: null,
      option_list: "rto_scale",
      required: false,
    },
  ],
  matrices: [
    {
      part: 1,
      damage_type: "financial",
      prompt: "Финансовый ущерб\nЕсли система не будет работать…",
      descriptions: [{ area: null, levels: { Низкий: "Потери меньше 50 млн.", Средний: "", Высокий: "", "Крайне высокий": "" } }],
      rows: [{ code: 20, label: "…30 мин?", period_label: "30 мин", period_hours: 0.5, weight: 0.3 }],
    },
  ],
  calculation_notes: "",
};

const survey: SurveyDetail = {
  id: "s1",
  system_id: "sys",
  system_name: "Платёжный шлюз",
  client_id: "c1",
  client_name: "ООО «Ромашка»",
  status: "draft",
  template_version: "v1",
  assignee_id: "u1",
  updated_at: "2026-12-14T00:00:00Z",
  submitted_at: null,
  answers: [{ question_code: 79, text: "24 часа", level: null, selections: null }],
  result: {
    overall_criticality: 0.8,
    criticality_by_type: {},
    mtpd_hours: 8,
    mtpd_beyond_scale: false,
    rto_hours: 4,
    rpo_hours: null,
    issues: [
      { code: 1, severity: "missing", message: "← заполните" },
      { code: 20, severity: "warning", message: "⚠ проверьте уровень" },
    ],
    progress: { required_total: 2, required_filled: 0, optional_total: 1, warnings: 1, complete: false },
  },
};

function renderSurvey(entry = "/surveys/s1") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/surveys/:surveyId" element={<SurveyPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BIA worksheet redesign", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    user.role = "consultant";
    vi.mocked(api.get).mockImplementation((path: string) => {
      if (path === "/template") return Promise.resolve(template);
      if (path === "/surveys/s1") return Promise.resolve(survey);
      return Promise.reject(new Error(path));
    });
  });

  it("shows one part, the recovery gap, and moves with the part URL", async () => {
    const userEvents = userEvent.setup();
    renderSurvey();

    expect(await screen.findByRole("heading", { name: /Ромашка/ })).toBeInTheDocument();
    expect(screen.getByText(/Шаблон v1/)).toBeInTheDocument();
    expect(screen.getByText(/Анна Соколова/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Имя" })).toBeInTheDocument();
    expect(screen.getByText("вес 0.30")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /Как быстро/ })).not.toBeInTheDocument();

    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText(/Отставание/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "1 сут" })).toHaveAttribute("href", "/surveys/s1?part=6#q79");
    expect(screen.getByRole("link", { name: "Ввести RTO" })).toHaveAttribute("href", "/surveys/s1?part=5#q77");
    expect(screen.getByRole("button", { name: /Текущие RTO \/ RPO/ })).toBeInTheDocument();

    await userEvents.click(screen.getByRole("button", { name: /Часть 6/ }));
    expect(await screen.findByRole("combobox", { name: /Как быстро/ })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Имя" })).not.toBeInTheDocument();
    expect(screen.queryByText("вес 0.30")).not.toBeInTheDocument();
  });

  it("shows every part to an admin, including the RTO fields other roles open separately", async () => {
    user.role = "admin";
    renderSurvey();
    expect(await screen.findByRole("textbox", { name: "Имя" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Текущий RTO/ })).toBeInTheDocument();
    expect(screen.getByText("вес 0.30")).toBeInTheDocument();
  });

  it("restores the part from the URL and keeps every issue reachable", async () => {
    renderSurvey("/surveys/s1?part=6");
    expect(await screen.findByRole("combobox", { name: /Как быстро/ })).toBeInTheDocument();
    const issues = screen.getAllByRole("link", { name: "№1" });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toHaveAttribute("href", "/surveys/s1?part=1#q1");
    expect(screen.getAllByRole("link", { name: "№20" })).toHaveLength(1);
  });
});
