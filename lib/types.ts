export type ViewKey =
  | "workspace"
  | "knowledge"
  | "mistakes"
  | "homework"
  | "courseware"
  | "typical"
  | "analytics";

export interface ApiSettings {
  apiKey: string;
  baseUrl: string;
  textModel: string;
  visionModel: string;
  proxyUrl: string;
}

export const DEFAULT_SETTINGS: ApiSettings = {
  apiKey: "",
  baseUrl:
    "https://ws-ug0f2h787944rrbw.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
  textModel: "qwen3.7-plus",
  visionModel: "qwen3-vl-plus",
  proxyUrl: "",
};

export type NodeType = "knowledge" | "example";
export type StructureType = "chapter" | "section" | "point";
export type QuestionType = "wrong" | "typical";

export interface ExampleItem {
  id: string;
  question: string;
  answer: string;
  hint?: string;
  source?: "seed" | "courseware" | "homework" | "ai" | "manual";
  createdAt?: string;
}

export interface KnowledgeNode {
  id: string;
  name: string;
  parent_id: string | null;
  type?: NodeType;
  structureType?: StructureType;
  level?: number;
  note?: string;
  definition?: string;
  properties?: string[];
  theorems?: string[];
  formulas?: string[];
  examples?: ExampleItem[];
}

export interface Subject {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface KnowledgeGraph {
  id: string;
  subjectId: string;
  name: string;
  nodes: KnowledgeNode[];
  createdAt: string;
  updatedAt: string;
}

export interface ExampleBankItem {
  id: string;
  graphId: string;
  nodeId?: string;
  nodeName?: string;
  question: string;
  answer: string;
  source: "homework" | "courseware" | "ai" | "manual";
  createdAt: string;
}

export interface StudyLibrary {
  subjects: Subject[];
  graphs: KnowledgeGraph[];
  activeSubjectId: string;
  activeGraphId: string;
  exampleBank: ExampleBankItem[];
}

export interface ParsedSource {
  fileName: string;
  kind: "pdf" | "image" | "pptx";
  chars: number;
  method: "pdf-text" | "client-ocr" | "vision-ocr" | "pptx-text";
  note?: string;
}

export interface ParseResult {
  nodes: KnowledgeNode[];
  sources: ParsedSource[];
  model: string;
  truncated: boolean;
}

export interface Explanation {
  answer: string;
  keyPoints: string[];
  example: string;
  similarQuestions: {
    question: string;
    hint: string;
    answer: string;
  }[];
}

export interface PracticeQuestion {
  question: string;
  answer: string;
  hint: string;
  knowledgePoint?: string;
}

export type StepStatus = "correct" | "wrong" | "stuck";

export interface DiagnosisStep {
  step: string;
  status: StepStatus;
  comment: string;
}

export interface DiagnosisAnnotation {
  x: number;
  y: number;
  label: string;
  severity: "high" | "medium" | "low";
}

export interface Diagnosis {
  summary: string;
  errorType: string;
  whereStuck: string;
  steps: DiagnosisStep[];
  annotations: DiagnosisAnnotation[];
  correctSolution: string[];
  advice: string;
}

export interface MistakeRecord {
  id: string;
  createdAt: string;
  image: string;
  question: string;
  standardAnswer: string;
  diagnosis: Diagnosis;
  knowledgePoint?: string;
  difficulty?: string;
  question_type?: QuestionType;
}

export interface TypicalQuestion {
  id: string;
  question_type: "typical";
  createdAt: string;
  image: string;
  question: string;
  answer: string;
  explanation: string;
  knowledgePoint: string;
  subject?: string;
  source: "homework" | "manual";
}

export interface SolvedQuestion {
  question: string;
  answer: string;
  knowledgePoint: string;
  difficulty: string;
}

export interface GradeItem {
  number: string;
  question: string;
  studentAnswer: string;
  correctAnswer: string;
  correct: boolean;
  comment: string;
  knowledgePoint: string;
}

export interface HomeworkGrade {
  summary: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  fullyCorrect: boolean;
  items: GradeItem[];
  advice: string;
}

export interface CoursewareParseResult {
  nodes: KnowledgeNode[];
  fileName: string;
  chars: number;
  truncated: boolean;
  model: string;
  pages?: number;
  scanned?: boolean;
  warnings?: string[];
  pageStart?: number;
  pageEnd?: number;
  totalPages?: number;
  hasMore?: boolean;
  nextPageStart?: number;
  nextPageEnd?: number;
  batchNodeCount?: number;
}

export interface ReportDimension {
  key: string;
  name: string;
  score: number;
  comment: string;
}

export interface StudyReport {
  summary: string;
  longReport?: string;
  dimensions: ReportDimension[];
  patterns: string[];
  suggestions: string[];
  plan: { title: string; detail: string }[];
  encouragement: string;
  createdAt: string;
}

export interface ProgressEvent {
  type: "progress" | "result" | "error";
  progress?: number;
  message?: string;
  data?: ParseResult;
  error?: string;
  code?: string;
}

export type CoursewareStage =
  | "reading"
  | "rendering"
  | "vision"
  | "structuring"
  | "merging"
  | "saving";

export interface CoursewareProgressEvent {
  type: "progress" | "result" | "error";
  progress?: number;
  stage?: CoursewareStage;
  message?: string;
  page?: number;
  totalPages?: number;
  data?: CoursewareParseResult;
  error?: string;
  code?: string;
}

