import type {
  ColumnMapping,
  CsvPreview,
  CsvUpload,
} from "../src/hooks/import/useCsvImport";
import type { SessionSummary } from "../src/hooks/sessions/useSessionSummary";
import type {
  SessionTask,
  TaskQueue,
} from "../src/hooks/sessions/useTaskQueue";
import type { CurrentTask } from "../src/hooks/sessions/useVoting";
import { sessionFixtures } from "./host";

const session = sessionFixtures.IN_PROGRESS;
const previewFields = {
  description: null,
  youtrackUrl: null,
  priority: null,
  notes: null,
  tags: [],
  attributes: {},
};
const common = {
  ...previewFields,
  sessionId: session.id,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
};

export const tasks: [SessionTask, SessionTask] = [
  {
    ...common,
    id: "d35f6f05-7821-4f28-8974-fa12dfc82250",
    externalId: "DEMO-17",
    title: "Сверить список задач",
    position: 1,
    status: "ESTIMATED",
    finalStoryPoints: 0,
  },
  {
    ...common,
    id: "7c18a519-e94e-4acc-8853-d134e5db4512",
    externalId: "DEMO-25",
    title: "Подготовить отчёт",
    position: 2,
    status: "ESTIMATING",
    finalStoryPoints: null,
  },
];

export const emptyQueue: TaskQueue = { totalTasks: 0, tasks: [] };
export const partialQueue: TaskQueue = { totalTasks: tasks.length, tasks };
export const currentTask = {
  state: "ready",
  task: tasks[1],
  progress: { current: 2, total: 2 },
  storyPointScale: [0, 0.5, 1, 2, 3, 5, 8, 13, 20, 40, 100],
} satisfies CurrentTask;

export const partialSummary: SessionSummary = {
  sessionId: session.id,
  sessionName: session.name,
  status: "IN_PROGRESS",
  totalTasks: tasks.length,
  estimatedTasks: 1,
  totalStoryPoints: 0,
  agreement: null,
  averageVotingTime: null,
  tasks,
};

export const completedSummary: SessionSummary = {
  ...partialSummary,
  status: "COMPLETED",
  estimatedTasks: 2,
  totalStoryPoints: 0.5,
  tasks: [
    tasks[0],
    { ...tasks[1], status: "ESTIMATED", finalStoryPoints: 0.5 },
  ],
};

export const demoCsv =
  "Задача,Задача,SP,,   , Теги \nDEMO-17,Сверить список задач,old,,A,inbox\nDEMO-25,Подготовить отчёт,,,,\nDEMO-25,,,,,\n";
export const csvUpload: CsvUpload = {
  previewId: "fd515e5c-e943-4ec7-9ce1-4e9dec8f4908",
  columns: ["Задача", "Задача", "SP", "", "   ", " Теги "].map(
    (name, index) => ({
      index,
      name,
    }),
  ),
  totalRows: 3,
};
export const csvMapping: ColumnMapping[] = [
  { columnIndex: 0, role: "TASK_ID" },
  { columnIndex: 1, role: "TITLE" },
  { columnIndex: 2, role: "FINAL_SP_TARGET" },
  { columnIndex: 4, role: "ATTRIBUTE", attributeName: "Команда" },
  { columnIndex: 5, role: "TAGS" },
];
export const csvPreview: CsvPreview = {
  previewId: "aa0d28ca-353f-4545-9e7a-fc64a07fa295",
  totalRows: 3,
  validTasks: 2,
  invalidRows: 1,
  warning:
    "Старые SP игнорируются. При экспорте выбранная колонка получит итоговые SP.",
  tasks: [
    {
      ...previewFields,
      externalId: tasks[0].externalId,
      title: tasks[0].title,
      rowNumber: 2,
      isValid: true,
      errors: [],
    },
    {
      ...previewFields,
      externalId: tasks[1].externalId,
      title: tasks[1].title,
      rowNumber: 3,
      isValid: true,
      errors: [],
    },
    {
      ...previewFields,
      externalId: tasks[1].externalId,
      title: "",
      rowNumber: 4,
      isValid: false,
      errors: [
        {
          field: "externalId",
          message: "Повторный ID задачи в файле.",
          sourceColumn: "Задача",
          columnIndex: 0,
        },
        {
          field: "title",
          message: "Укажите заголовок.",
          sourceColumn: "Задача",
          columnIndex: 1,
        },
      ],
    },
  ],
};

export const csvRemappedPreview: CsvPreview = {
  ...csvPreview,
  previewId: "36d56971-6a0c-41b9-a6ac-35449857a889",
};
