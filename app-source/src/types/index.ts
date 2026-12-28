export type ItemType = 'reminder' | 'goal' | 'habit';

export type TaskStatus = 'todo' | 'in_progress' | 'completed';

export type Priority = 'low' | 'medium' | 'high';

/** What kind of focus a task needs. deep = hard thinking work, shallow = admin/email, light = errands, sport, calls. */
export type EnergyType = 'deep' | 'shallow' | 'light';

export type Frequency = 'daily' | 'weekly' | 'weekdays' | 'monthly' | 'once';

export type CategoryType = 'ENT' | 'EPS' | 'BIDA' | 'COD' | 'MEN' | 'SPORT' | 'custom';

export interface Category {
  id: string;
  userId: string;
  name: string; // e.g. "ENT", "EPS", "BIDA", "COD", "MEN", "SPORT"
  type: string;
  color: string;
  icon: string;
  monthlyTarget?: number;
  monthlyTaskGoal?: number; // Target number of completed tasks per month (default 20)
  unit?: string;
  createdAt: string;
  updatedAt?: string;
}

/** One session of a bigger task (e.g. 1 of 6 x 1.5h). Ticking it logs its minutes as an effort log (logId). */
export interface TaskUnit {
  id: string;
  minutes: number;
  done?: boolean;
  logId?: string;
  date?: string; // YYYY-MM-DD planned day (optional)
}

export interface Task {
  id: string;
  userId: string;
  categoryId: string;
  title: string;
  description?: string;
  link?: string; // Optional URL opened in default browser
  itemType: ItemType;
  status: TaskStatus;
  priority?: Priority;
  dueDate?: string; // YYYY-MM-DD - optional!
  missedFrom?: string; // YYYY-MM-DD the day it was planned for and not done; it went back to the backlog (shown with !)
  dueTime?: string; // HH:mm - optional!
  duration?: number; // duration in minutes - optional!
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  repeatDays?: (number | string)[]; // e.g. [1, 3, 5]
  frequency?: Frequency;
  targetValue?: number;
  currentValue?: number;
  unit?: string;
  reminderEnabled?: boolean;
  streakCount?: number;
  bestStreak?: number;
  completed?: boolean;
  completedAt?: string;
  wellbeing?: boolean; // Counts for wellbeing tag
  order?: number; // Manual order number
  dayRank?: number; // 1,2,3… order of attack for the day in dayRankDate
  dayRankDate?: string; // YYYY-MM-DD the rank applies to
  createdAt: string;
  updatedAt?: string;
  // ---- planning fields (all optional, so older saved tasks keep working) ----
  scheduledStart?: string; // 'YYYY-MM-DDTHH:mm' local time: when the task is planned to start (Gantt + scheduler). Separate from startDate, which habits/goals use for ranges.
  dependencies?: string[]; // ids of tasks that must be finished before this one starts ("after X")
  locked?: boolean; // the auto-scheduler never moves a locked task
  energyType?: EnergyType;
  units?: TaskUnit[]; // sessions inside ONE task, ticked off one by one (each tick logs its minutes)
  totalMinutes?: number; // the whole job (e.g. SQL fundamentals = 540). Logged time comes from effort logs with this taskId; remaining = total - logged drives the Gantt bar
}

export interface HistoryStep {
  id: string;
  description: string;
  timestamp: number;
  tasksBefore: Task[];
  tasksAfter: Task[];
  categoriesBefore?: Category[];
  categoriesAfter?: Category[];
}

export interface HabitLog {
  id: string;
  userId: string;
  taskId: string;
  categoryId?: string;
  date: string; // YYYY-MM-DD
  completed: boolean;
  value?: number;
  note?: string;
  createdAt: string;
}

/** Time spent, logged by the user or by the agent ("I spent 8h on 6.2 for EPS") */
export interface EffortLog {
  id: string;
  date: string; // YYYY-MM-DD
  minutes: number;
  categoryId: string;
  taskId?: string;
  note?: string;
  createdAt: string;
}

export interface ProgressMetric {
  id: string;
  userId: string;
  categoryId: string;
  taskId?: string;
  metricType?: string;
  date: string; // YYYY-MM-DD
  value: number;
  note?: string;
  createdAt: string;
}

export interface EmotionalDistortionDef {
  name: string;
  definition: string;
}

export const COGNITIVE_DISTORTIONS: EmotionalDistortionDef[] = [
  {
    name: 'All-or-nothing thinking',
    definition: 'You see things in black and white. Anything short of perfect counts as a total failure.',
  },
  {
    name: 'Overgeneralization',
    definition: 'You treat one bad event as a never-ending pattern ("always", "never").',
  },
  {
    name: 'Mental filter',
    definition: 'You pick out one negative detail and dwell on it until everything looks dark.',
  },
  {
    name: 'Disqualifying the positive',
    definition: 'You dismiss good experiences as flukes or as not counting.',
  },
  {
    name: 'Jumping to conclusions',
    definition: 'You reach a negative conclusion without evidence. Divided into Mind reading & Fortune telling.',
  },
  {
    name: 'Mind reading',
    definition: 'Assuming people think badly of you.',
  },
  {
    name: 'Fortune telling',
    definition: 'Predicting things will go badly and treating that as fact.',
  },
  {
    name: 'Magnification and minimization',
    definition: 'You blow up your mistakes and shrink your strengths. Burns calls this the "binocular trick".',
  },
  {
    name: 'Emotional reasoning',
    definition: '"I feel it, so it must be true." Feeling worthless becomes proof that you are worthless.',
  },
  {
    name: 'Should statements',
    definition: 'You push yourself with "should", "must" and "ought". Aimed at yourself they produce guilt; aimed at others they produce resentment.',
  },
  {
    name: 'Labeling and mislabeling',
    definition: 'Instead of describing a mistake, you attach a label to yourself ("I\'m a loser").',
  },
  {
    name: 'Personalization',
    definition: 'You take responsibility for things that aren\'t mainly your fault.',
  },
];

export interface MentalCheckIn {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  situation: string;
  emotion: string;
  voteBefore?: number; // 1 to 100
  distortion1?: string;
  distortion2?: string;
  distortion3?: string;
  afterThought?: string;
  voteAfter: number; // 1 to 100
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  pushEnabled?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  taskId?: string;
}

export type ViewMode = 'list' | 'kanban' | 'calendar' | 'analytics' | 'wellbeing' | 'agent' | 'projects';

export type ThemeMode = 'dark' | 'light' | 'system';

export type BurnsBand =
  | 'No depression'
  | 'Normal but unhappy'
  | 'Mild depression'
  | 'Moderate depression'
  | 'Severe depression'
  | 'Extreme depression';

export type BurnsScheduleInterval = '1_week' | '2_weeks' | '1_month';

export interface BurnsQuestion {
  id: number;
  text: string;
  group: 'Thoughts and Feelings' | 'Activities and Personal Relationships' | 'Physical Symptoms' | 'Suicidal Urges';
}

export const BURNS_QUESTIONS: BurnsQuestion[] = [
  // Thoughts and Feelings (1-10)
  { id: 1, text: 'Feeling sad or down in the dumps', group: 'Thoughts and Feelings' },
  { id: 2, text: 'Feeling unhappy or blue', group: 'Thoughts and Feelings' },
  { id: 3, text: 'Crying spells or tearfulness', group: 'Thoughts and Feelings' },
  { id: 4, text: 'Feeling discouraged', group: 'Thoughts and Feelings' },
  { id: 5, text: 'Feeling hopeless', group: 'Thoughts and Feelings' },
  { id: 6, text: 'Low self-esteem', group: 'Thoughts and Feelings' },
  { id: 7, text: 'Feeling worthless or inadequate', group: 'Thoughts and Feelings' },
  { id: 8, text: 'Guilt or shame', group: 'Thoughts and Feelings' },
  { id: 9, text: 'Criticizing yourself or blaming yourself', group: 'Thoughts and Feelings' },
  { id: 10, text: 'Difficulty making decisions', group: 'Thoughts and Feelings' },
  // Activities and Personal Relationships (11-17)
  { id: 11, text: 'Loss of interest in family, friends, or colleagues', group: 'Activities and Personal Relationships' },
  { id: 12, text: 'Loneliness', group: 'Activities and Personal Relationships' },
  { id: 13, text: 'Spending less time with family or friends', group: 'Activities and Personal Relationships' },
  { id: 14, text: 'Loss of motivation', group: 'Activities and Personal Relationships' },
  { id: 15, text: 'Loss of interest in work or other activities', group: 'Activities and Personal Relationships' },
  { id: 16, text: 'Avoiding work or other activities', group: 'Activities and Personal Relationships' },
  { id: 17, text: 'Loss of pleasure or satisfaction in life', group: 'Activities and Personal Relationships' },
  // Physical Symptoms (18-22)
  { id: 18, text: 'Feeling tired or fatigued', group: 'Physical Symptoms' },
  { id: 19, text: 'Difficulty sleeping or sleeping too much', group: 'Physical Symptoms' },
  { id: 20, text: 'Decreased or increased appetite', group: 'Physical Symptoms' },
  { id: 21, text: 'Loss of interest in sex', group: 'Physical Symptoms' },
  { id: 22, text: 'Worrying about your health', group: 'Physical Symptoms' },
  // Suicidal Urges (23-25)
  { id: 23, text: 'Do you have any suicidal thoughts?', group: 'Suicidal Urges' },
  { id: 24, text: 'Would you like to end your life?', group: 'Suicidal Urges' },
  { id: 25, text: 'Do you have a plan for harming yourself?', group: 'Suicidal Urges' },
];

export interface BurnsChecklistEntry {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  answers: number[]; // 25 integers: 0, 1, 2, 3, or 4
  totalScore: number; // 0-100
  band: BurnsBand;
  subscores: {
    thoughtsAndFeelings: number; // sum items 1-10 (max 40)
    activitiesAndRelationships: number; // sum items 11-17 (max 28)
    physicalSymptoms: number; // sum items 18-22 (max 20)
    suicidalUrges: number; // sum items 23-25 (max 12)
  };
  hasSuicidalUrge: boolean; // items 23, 24, or 25 > 0
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}
