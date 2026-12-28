import { Category, Task } from '../types';
import { generateUniqueId } from './repairTaskIds';

export const SEED_COURSES_FLAG = 'seed-courses-2026-10-30';

const ENT_BASE = 'https://canvas.esmt.berlin/courses/658/modules/items/';
const EPS_BASE = 'https://canvas.esmt.berlin/courses/820/modules/items/';

export const COURSE_ENT_TASKS: { title: string; link?: string }[] = [
  { title: '4.6 Testing Ideas', link: undefined },
  { title: '5.9.1 Analysing Competition', link: undefined },
  { title: '6.1 Introduction', link: `${ENT_BASE}49756` },
  { title: '6.2 Knowing the Market', link: `${ENT_BASE}49757` },
  { title: '6.2.1 Entrepreneurial Marketing', link: `${ENT_BASE}49758` },
  { title: '6.3 Methods of Customer Discovery', link: `${ENT_BASE}49759` },
  { title: '6.3.1 Advantages and Disadvantages of Market Types', link: `${ENT_BASE}49760` },
  { title: '6.3.2 Advantages and Disadvantages of Market Types – Feedback', link: `${ENT_BASE}49761` },
  { title: '6.3.3 Sources of Market Information', link: `${ENT_BASE}49762` },
  { title: '6.3.4 Market Forecasts', link: `${ENT_BASE}49763` },
  { title: '6.4 Market Segmentation', link: `${ENT_BASE}49764` },
  { title: '6.4.1 Identifying Market Segments in a Real Business', link: `${ENT_BASE}49765` },
  { title: '6.5 Positioning', link: `${ENT_BASE}49766` },
  { title: '6.5.1 Examples of Positioning', link: `${ENT_BASE}49767` },
  { title: '6.6 Attracting Customers', link: `${ENT_BASE}49768` },
  { title: '6.6.1 Pricing and Market Sides', link: `${ENT_BASE}49769` },
  { title: '6.6.2 One-sided or Two-sided Market?', link: `${ENT_BASE}49770` },
  { title: '6.6.3 Attracting Customers and Customer Lifetime Value', link: `${ENT_BASE}49771` },
  { title: '6.7 Average Lifetime Value', link: `${ENT_BASE}49772` },
  { title: '6.8 Over to You: Marketing Ideas (Group Activity)', link: `${ENT_BASE}49773` },
  { title: '6.9 Tools and Resources', link: `${ENT_BASE}49774` },
  { title: '6.10 Session Review', link: `${ENT_BASE}49775` },
  { title: '6.10.1 Session 6 Reflection', link: `${ENT_BASE}53304` },
  { title: '7.1 Introduction', link: `${ENT_BASE}49777` },
  { title: '7.2 Revenue Streams', link: `${ENT_BASE}49778` },
  { title: '7.3 Cost Structures', link: `${ENT_BASE}49779` },
  { title: '7.4 Key Metrics', link: `${ENT_BASE}49780` },
  { title: '7.5 Entrepreneurial Finance', link: `${ENT_BASE}49781` },
  { title: '7.5.1 Sources of Startup Funding', link: `${ENT_BASE}49782` },
  { title: '7.5.2 Sources of Startup Funding – Feedback', link: `${ENT_BASE}49783` },
  { title: '7.6 Developing a Financial Model', link: `${ENT_BASE}49784` },
  { title: '7.7 Over to You: Financing Ideas (Group Activity)', link: `${ENT_BASE}49785` },
  { title: '7.8 Tools and Resources', link: `${ENT_BASE}49786` },
  { title: '7.9 Session Review', link: `${ENT_BASE}49787` },
  { title: '7.9.1 Session 7 Reflection', link: `${ENT_BASE}53306` },
  { title: '8.1 Introduction', link: `${ENT_BASE}49789` },
  { title: '8.2 Why Do We Remember Some Ideas and Not Others?', link: `${ENT_BASE}49790` },
  { title: '8.3 How to Get Ideas to Stick', link: `${ENT_BASE}49791` },
  { title: '8.4 Elements of a Pitch', link: `${ENT_BASE}49792` },
  { title: '8.4.1 Evaluate the Pitches', link: `${ENT_BASE}49793` },
  { title: '8.5 Problem and Solution: Creating a Hook', link: `${ENT_BASE}49794` },
  { title: '8.5.1 Examples of Effective Hooks', link: `${ENT_BASE}49795` },
  { title: '8.6 Market and Competition', link: `${ENT_BASE}49796` },
  { title: '8.7 Revenue Model and Finances', link: `${ENT_BASE}49797` },
  { title: '8.8 The Team', link: `${ENT_BASE}49798` },
  { title: '8.9 Call to Action', link: `${ENT_BASE}49799` },
  { title: '8.10 Learning from More Examples', link: `${ENT_BASE}49800` },
  { title: '8.11 Live Class', link: `${ENT_BASE}49805` },
  { title: '8.12 Tools and Resources', link: `${ENT_BASE}49802` },
  { title: '8.13 Session Review', link: `${ENT_BASE}49803` },
  { title: '8.13.1 Session 8 Reflection', link: `${ENT_BASE}53308` },
  { title: '9.1 Introduction', link: `${ENT_BASE}49808` },
  { title: '9.2 Session 9 Reflection', link: `${ENT_BASE}53309` },
  { title: '10.1 Introduction', link: `${ENT_BASE}49827` },
  { title: '10.2 Group Pitch and Extended Decks – Group Submission', link: `${ENT_BASE}53311` },
  { title: '10.3 Review of the Course', link: `${ENT_BASE}49828` },
  { title: '10.4 Reflection on Experience', link: `${ENT_BASE}49829` },
  { title: '10.4.1 Sharing Your Learnings', link: `${ENT_BASE}49830` },
  { title: '10.5 Tools and Resources', link: `${ENT_BASE}49831` },
  { title: '10.6 Final Inspiration', link: `${ENT_BASE}49832` },
  { title: '10.7 Session Review', link: `${ENT_BASE}49833` },
  { title: '10.7.1 Session 10 Reflection', link: `${ENT_BASE}53310` },
];

export const COURSE_EPS_TASKS: { title: string; link?: string }[] = [
  { title: '6.1 Introduction', link: `${EPS_BASE}53920` },
  { title: '6.2 Innovation as a Mechanism to Create More Value', link: `${EPS_BASE}53921` },
  { title: '6.2.1 Innovation and Value Creation', link: `${EPS_BASE}53922` },
  { title: '6.2.2 Innovation and Value Creation - Feedback', link: `${EPS_BASE}53923` },
  { title: '6.3 The Idea-Invention-Innovation-Imitation Cycle', link: `${EPS_BASE}53924` },
  { title: '6.3.1 Searching for Failed Inventions', link: `${EPS_BASE}53925` },
  { title: '6.4 The Industry Life Cycle', link: `${EPS_BASE}53926` },
  { title: '6.5 Disruptive Versus Non-Disruptive Creation', link: `${EPS_BASE}55704` },
  { title: '6.6 Value Capture and Appropriability Mechanisms', link: `${EPS_BASE}53928` },
  { title: '6.6.1 Appropriability Mechanisms Discussion', link: `${EPS_BASE}53929` },
  { title: '6.6.2 Capturing Value from Collaborations', link: `${EPS_BASE}53930` },
  { title: '6.7 A Broader View: Different Types of New', link: `${EPS_BASE}53931` },
  { title: '6.8 Live Class: Business Model Innovation', link: `${EPS_BASE}53932` },
  { title: '6.9 Session Review', link: `${EPS_BASE}53933` },
  { title: '6.9.1 Session 6 Reflection', link: `${EPS_BASE}53934` },
  { title: '7.1 Introduction', link: `${EPS_BASE}53935` },
  { title: '7.2 Structural Entry Barriers and Strategic Entry Barriers', link: `${EPS_BASE}53936` },
  { title: '7.2.1 Barriers to Entry: Discussion', link: `${EPS_BASE}53937` },
  { title: '7.3 Overcoming Structural Barriers', link: `${EPS_BASE}53938` },
  { title: '7.3.1 Overcoming Structural Barriers: Question', link: `${EPS_BASE}53939` },
  { title: '7.3.2 Overcoming Structural Barriers - Feedback', link: `${EPS_BASE}53940` },
  { title: '7.4 Disruptive Innovation', link: `${EPS_BASE}53941` },
  { title: '7.4.1 Using Disruptive Innovation', link: `${EPS_BASE}53942` },
  { title: '7.5 Judo Strategy', link: `${EPS_BASE}53943` },
  { title: '7.6 First and Late Mover Advantages', link: `${EPS_BASE}53944` },
  { title: '7.6.1 Lipitor Case', link: `${EPS_BASE}53945` },
  { title: '7.7 Session Review', link: `${EPS_BASE}53946` },
  { title: '7.7.1 Session 7 Reflection', link: `${EPS_BASE}53947` },
  { title: '8.1 Introduction', link: `${EPS_BASE}53948` },
  { title: '8.2 Case Study: Netflix', link: `${EPS_BASE}53949` },
  { title: '8.2.1 Group Case Analysis: Netflix', link: `${EPS_BASE}53950` },
  { title: '8.3 Session Review', link: `${EPS_BASE}53951` },
  { title: '8.3.1 Session 8 Reflection', link: `${EPS_BASE}53952` },
  { title: '9.1 Introduction', link: `${EPS_BASE}53953` },
  { title: '9.2 Residency Materials - Worksheets and Slides', link: `${EPS_BASE}53984` },
  { title: '9.3 Post Residency: Scaling Corporate Ventures', link: `${EPS_BASE}55705` },
  { title: '9.4 Session Review', link: `${EPS_BASE}53966` },
  { title: '9.4.1 Session 9 Reflection', link: `${EPS_BASE}53967` },
  { title: '10.1 Introduction', link: `${EPS_BASE}53968` },
  { title: '10.2 Vertical Integration', link: `${EPS_BASE}53969` },
  { title: '10.2.1 Examples of Vertical Integration', link: `${EPS_BASE}53970` },
  { title: '10.3 Horizontal Diversification', link: `${EPS_BASE}53971` },
  { title: '10.3.1 Finding Synergies', link: `${EPS_BASE}53972` },
  { title: '10.4 Daimler Car2Go Case', link: `${EPS_BASE}53973` },
  { title: '10.4.1 Daimler Car2Go Case Discussion', link: `${EPS_BASE}53974` },
  { title: '10.4.2 Interview with Kai Sibert', link: `${EPS_BASE}53975` },
  { title: '10.5 Final Assignment: Entrepreneurial Strategy', link: `${EPS_BASE}53976` },
  { title: '10.6 Your Ideas', link: `${EPS_BASE}53977` },
  { title: '10.6.1 Session Review', link: `${EPS_BASE}53978` },
  { title: '10.6.2 Session 10 Reflection', link: `${EPS_BASE}53979` },
];

export const COURSE_BIDA_TASKS: { title: string; link?: string }[] = [
  { title: '6. Tableau Fundamentals', link: undefined },
  { title: '7. Tableau Fundamentals Case Study', link: undefined },
  { title: '8. Data visualisation & Dashboard basics', link: undefined },
  { title: '9. SQL Fundamentals', link: undefined },
  { title: '10. SQL Case Study WOWI Sales Analysis', link: undefined },
  { title: '11. Getting Started with Python', link: undefined },
  { title: '12. Data Analysis with Python', link: undefined },
  { title: '13. Regression Analysis Fundamentals & Practical Applications', link: undefined },
  { title: '14. Portfolio Optimisation with Python Case Study', link: undefined },
  { title: '15. Data Analysis in Power BI', link: undefined },
  { title: '16. Visual and Design in Power BI', link: undefined },
  { title: '17. Power BI Case Study CFI Capital Partners', link: undefined },
  { title: '18. Advanced SQL for Analysts', link: undefined },
];

/**
 * Executes one-time seeding of ENT, EPS, and BIDA course tasks.
 * Guarded by localStorage flag "seed-courses-2026-10-30".
 * Skips any task where a task with the same category and title (trimmed, case-insensitive) already exists.
 * Preserves all existing tasks, categories, and logs.
 */
export function seedCoursesIfNeeded(
  currentCategories: Category[],
  currentTasks: Task[],
  userId = 'local'
): { updatedCategories: Category[]; updatedTasks: Task[]; didSeed: boolean } {
  try {
    if (localStorage.getItem(SEED_COURSES_FLAG)) {
      return { updatedCategories: currentCategories, updatedTasks: currentTasks, didSeed: false };
    }
  } catch {
    // ignore
  }

  const updatedCategories = [...currentCategories];
  const updatedTasks = [...currentTasks];

  // Helper to get or create required category (ENT, EPS, BIDA)
  const ensureCategory = (
    name: 'ENT' | 'EPS' | 'BIDA',
    color: string,
    icon: string,
    monthlyTarget = 20
  ): Category => {
    let cat = updatedCategories.find(
      (c) => c.name.trim().toUpperCase() === name || c.type.toUpperCase() === name
    );
    if (!cat) {
      cat = {
        id: `cat_${name}`,
        userId,
        name,
        type: name,
        color,
        icon,
        monthlyTarget,
        monthlyTaskGoal: 20,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updatedCategories.push(cat);
    }
    return cat;
  };

  const catENT = ensureCategory('ENT', '#FB923C', '🚀', 20);
  const catEPS = ensureCategory('EPS', '#818CF8', '♟️', 20);
  const catBIDA = ensureCategory('BIDA', '#38BDF8', '📊', 30);

  const seedList = [
    { cat: catENT, items: COURSE_ENT_TASKS },
    { cat: catEPS, items: COURSE_EPS_TASKS },
    { cat: catBIDA, items: COURSE_BIDA_TASKS },
  ];

  seedList.forEach(({ cat, items }) => {
    // Find highest order in this category
    const catTasks = updatedTasks.filter((t) => t.categoryId === cat.id);
    let nextOrder = catTasks.reduce((max, t) => Math.max(max, t.order ?? 0), -1) + 1;

    items.forEach((item) => {
      const trimmedTitle = item.title.trim().toLowerCase();
      const exists = updatedTasks.some(
        (t) =>
          t.categoryId === cat.id &&
          t.title.trim().toLowerCase() === trimmedTitle
      );

      if (!exists) {
        const newTask: Task = {
          id: generateUniqueId('task'),
          userId,
          categoryId: cat.id,
          title: item.title,
          link: item.link,
          itemType: 'reminder',
          status: 'todo',
          priority: 'medium',
          dueDate: undefined, // NO date
          dueTime: undefined, // NO time
          duration: undefined, // NO duration
          completed: false, // NOT completed
          reminderEnabled: false, // push reminder off
          order: nextOrder++,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        updatedTasks.push(newTask);
      }
    });
  });

  try {
    localStorage.setItem(SEED_COURSES_FLAG, 'true');
  } catch (e) {
    console.warn('Failed to set seed flag', e);
  }

  return {
    updatedCategories,
    updatedTasks,
    didSeed: true,
  };
}
