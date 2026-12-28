import { Task, BurnsBand, BurnsChecklistEntry, BURNS_QUESTIONS } from '../types';

/**
 * Generates a collision-free unique identifier.
 */
export function generateUniqueId(prefix = 'task'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Checks for and repairs duplicate task IDs at startup.
 * Keeps the first occurrence unchanged, and re-assigns new unique IDs
 * (crypto.randomUUID()) to subsequent duplicates without deleting any tasks.
 */
export function repairDuplicateTaskIds(tasks: Task[]): {
  repairedTasks: Task[];
  idReplacements: Map<string, string>;
  didRepair: boolean;
} {
  const seenIds = new Set<string>();
  const idReplacements = new Map<string, string>();
  let didRepair = false;

  const repairedTasks = tasks.map((task) => {
    if (!task.id || seenIds.has(task.id)) {
      didRepair = true;
      const newId = generateUniqueId('task');
      idReplacements.set(task.id, newId);
      return {
        ...task,
        id: newId,
        updatedAt: new Date().toISOString(),
      };
    }
    seenIds.add(task.id);
    return task;
  });

  return { repairedTasks, idReplacements, didRepair };
}

/**
 * Calculates Burns Depression Checklist scores and band categorization.
 */
export function computeBurnsScore(answers: number[]): {
  totalScore: number;
  band: BurnsBand;
  subscores: BurnsChecklistEntry['subscores'];
  hasSuicidalUrge: boolean;
} {
  // Pad or slice to exactly 25
  const validAnswers = Array.from({ length: 25 }, (_, i) => Math.min(4, Math.max(0, answers[i] ?? 0)));

  const totalScore = validAnswers.reduce((sum, v) => sum + v, 0);

  // Subscores
  const thoughtsAndFeelings = validAnswers.slice(0, 10).reduce((sum, v) => sum + v, 0);
  const activitiesAndRelationships = validAnswers.slice(10, 17).reduce((sum, v) => sum + v, 0);
  const physicalSymptoms = validAnswers.slice(17, 22).reduce((sum, v) => sum + v, 0);
  const suicidalUrges = validAnswers.slice(22, 25).reduce((sum, v) => sum + v, 0);

  // Band bands: 0-5 No depression, 6-10 Normal but unhappy, 11-25 Mild, 26-50 Moderate, 51-75 Severe, 76-100 Extreme
  let band: BurnsBand = 'No depression';
  if (totalScore >= 76) {
    band = 'Extreme depression';
  } else if (totalScore >= 51) {
    band = 'Severe depression';
  } else if (totalScore >= 26) {
    band = 'Moderate depression';
  } else if (totalScore >= 11) {
    band = 'Mild depression';
  } else if (totalScore >= 6) {
    band = 'Normal but unhappy';
  }

  const hasSuicidalUrge = validAnswers[22] > 0 || validAnswers[23] > 0 || validAnswers[24] > 0;

  return {
    totalScore,
    band,
    subscores: {
      thoughtsAndFeelings,
      activitiesAndRelationships,
      physicalSymptoms,
      suicidalUrges,
    },
    hasSuicidalUrge,
  };
}
