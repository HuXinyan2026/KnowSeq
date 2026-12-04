"use client";

import {
  DEFAULT_SETTINGS,
  type ApiSettings,
  type KnowledgeGraph,
  type KnowledgeNode,
  type MistakeRecord,
  type StudyLibrary,
  type StudyReport,
  type Subject,
  type TypicalQuestion,
} from "@/lib/types";
import {
  createLibraryFromLegacy,
} from "@/lib/demo-data";

export const STORAGE_KEYS = {
  settings: "zhixu.settings.v1",
  knowledge: "zhixu.knowledge.v1",
  library: "zhixu.library.v2",
  mistakes: "zhixu.mistakes.v1",
  typical: "zhixu.typical.v1",
  report: "zhixu.report.v1",
} as const;

export function readJSON<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJSON(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): ApiSettings {
  const stored = readJSON<Partial<ApiSettings>>(STORAGE_KEYS.settings, {});
  return {
    apiKey:
      typeof stored.apiKey === "string"
        ? stored.apiKey
        : DEFAULT_SETTINGS.apiKey,
    baseUrl:
      typeof stored.baseUrl === "string" && stored.baseUrl.trim()
        ? stored.baseUrl
        : DEFAULT_SETTINGS.baseUrl,
    textModel:
      typeof stored.textModel === "string" && stored.textModel.trim()
        ? stored.textModel
        : DEFAULT_SETTINGS.textModel,
    visionModel:
      typeof stored.visionModel === "string"
        ? stored.visionModel
        : DEFAULT_SETTINGS.visionModel,
    proxyUrl:
      typeof stored.proxyUrl === "string" ? stored.proxyUrl : "",
  };
}

export function saveSettings(settings: ApiSettings): boolean {
  return writeJSON(STORAGE_KEYS.settings, settings);
}

function isSubject(value: unknown): value is Subject {
  if (!value || typeof value !== "object") return false;
  const item = value as Subject;
  return typeof item.id === "string" && typeof item.name === "string";
}

function isGraph(value: unknown): value is KnowledgeGraph {
  if (!value || typeof value !== "object") return false;
  const item = value as KnowledgeGraph;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.subjectId === "string" &&
    Array.isArray(item.nodes)
  );
}

function normalizeLibrary(value: unknown): StudyLibrary | null {
  if (!value || typeof value !== "object") return null;
  const stored = value as Partial<StudyLibrary>;
  if (!Array.isArray(stored.subjects) || !Array.isArray(stored.graphs)) {
    return null;
  }

  const subjects = stored.subjects.filter(isSubject);
  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const graphs = stored.graphs
    .filter(isGraph)
    .filter((graph) => subjectIds.has(graph.subjectId));

  // 升级后不再预置示例数据：旧版本留下的演示科目直接视为空库。
  const DEMO_SUBJECT_IDS = new Set(["subj-math", "subj-physics", "subj-linear"]);
  if (
    subjects.length > 0 &&
    subjects.every((subject) => DEMO_SUBJECT_IDS.has(subject.id))
  ) {
    return {
      subjects: [],
      graphs: [],
      activeSubjectId: "",
      activeGraphId: "",
      exampleBank: [],
    };
  }

  let activeSubjectId =
    typeof stored.activeSubjectId === "string" &&
    subjectIds.has(stored.activeSubjectId)
      ? stored.activeSubjectId
      : (subjects[0]?.id ?? "");

  let activeGraphId =
    typeof stored.activeGraphId === "string" &&
    graphs.some((graph) => graph.id === stored.activeGraphId)
      ? stored.activeGraphId
      : "";

  const activeGraph = graphs.find((graph) => graph.id === activeGraphId);
  if (!activeGraph) {
    activeGraphId =
      graphs.find((graph) => graph.subjectId === activeSubjectId)?.id ?? "";
  }

  if (activeGraph && activeGraph.subjectId !== activeSubjectId) {
    activeSubjectId = activeGraph.subjectId;
  }

  return {
    subjects,
    graphs,
    activeSubjectId,
    activeGraphId,
    exampleBank: Array.isArray(stored.exampleBank)
      ? stored.exampleBank.filter(
          (item) =>
            item &&
            typeof item === "object" &&
            typeof item.id === "string" &&
            typeof item.question === "string",
        )
      : [],
  };
}

export function loadLibrary(): StudyLibrary {
  const stored = readJSON<unknown>(STORAGE_KEYS.library, null);
  const normalized = normalizeLibrary(stored);
  if (normalized) return normalized;
  return createLibraryFromLegacy(loadKnowledge());
}

export function loadKnowledge(): KnowledgeNode[] {
  const stored = readJSON<unknown>(STORAGE_KEYS.knowledge, []);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (item): item is KnowledgeNode =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as KnowledgeNode).id === "string" &&
      typeof (item as KnowledgeNode).name === "string",
  );
}

export function saveLibrary(library: StudyLibrary): boolean {
  return writeJSON(STORAGE_KEYS.library, library);
}

export function createEmptyLibrary(): StudyLibrary {
  return {
    subjects: [],
    graphs: [],
    activeSubjectId: "",
    activeGraphId: "",
    exampleBank: [],
  };
}

export function loadMistakes(): MistakeRecord[] {
  const stored = readJSON<unknown>(STORAGE_KEYS.mistakes, []);
  if (!Array.isArray(stored)) return [];
  return stored
    .filter(
      (item): item is MistakeRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as MistakeRecord).id === "string" &&
        Boolean((item as MistakeRecord).diagnosis),
    )
    .map((item) => ({
      ...item,
      question_type: item.question_type ?? "wrong",
    }));
}

export function loadReport(): StudyReport | null {
  const stored = readJSON<StudyReport | null>(STORAGE_KEYS.report, null);
  if (!stored || typeof stored !== "object") return null;
  if (!Array.isArray(stored.dimensions) || stored.dimensions.length === 0) {
    return null;
  }
  return stored;
}

export function loadTypicalQuestions(): TypicalQuestion[] {
  const stored = readJSON<unknown>(STORAGE_KEYS.typical, []);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (item): item is TypicalQuestion =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as TypicalQuestion).id === "string" &&
      typeof (item as TypicalQuestion).question === "string" &&
      (item as TypicalQuestion).question_type === "typical",
  );
}

export function saveTypicalQuestions(
  questions: TypicalQuestion[],
): boolean {
  return writeJSON(STORAGE_KEYS.typical, questions);
}

export function saveMistakes(mistakes: MistakeRecord[]): boolean {
  return writeJSON(STORAGE_KEYS.mistakes, mistakes);
}

export function saveReport(report: StudyReport | null): boolean {
  return writeJSON(STORAGE_KEYS.report, report);
}
