/**
 * Every everyday way of saying "I did sport", in one place. Used by the Sport habit counter,
 * the time check-in and the agent's sport rules. Mostly English, plus common Italian and German words.
 */
const ACTIVITIES = [
  // general
  'sport', 'sports', 'workout', 'workouts', 'work out', 'worked out', 'working out', 'exercise', 'exercised', 'exercising',
  'training', 'trained', 'training session', 'fitness', 'cardio', 'hiit', 'crossfit', 'circuit', 'conditioning', 'mobility',
  // gym
  'gym', 'weights', 'weightlifting', 'lifting', 'lifted', 'strength training', 'deadlifts?', 'squats?', 'bench press', 'leg day', 'arm day', 'abs workout', 'core training', 'core workout', 'push day', 'pull day',
  // water
  'swim', 'swam', 'swimming', 'pool', 'laps', 'rowing', 'rowed', 'surf', 'surfed', 'surfing', 'kayak(?:ing)?', 'sup',
  // running, walking, cycling
  'run', 'ran', 'running', 'jog', 'jogged', 'jogging', 'sprints?', 'marathon', 'parkrun', '\\d+\\s?k run',
  'walk', 'walked', 'hike', 'hiked', 'hiking', 'trek(?:king)?',
  'bike', 'biked', 'biking', 'bike ride', 'cycled', 'cycling', 'spin class', 'spinning',
  // classes and mind-body
  'yoga', 'pilates', 'barre', 'stretch', 'stretched', 'stretching', 'zumba', 'dance class', 'dancing', 'danced',
  // ball and racket sports
  'tennis', 'padel', 'squash', 'badminton', 'table tennis', 'ping pong', 'football', 'soccer', 'futsal', 'basketball',
  'volleyball', 'beach volley', 'handball', 'rugby', 'hockey', 'golf', 'baseball', 'cricket',
  // combat, climbing, winter
  'boxing', 'boxed', 'kickboxing', 'mma', 'bjj', 'jiu jitsu', 'judo', 'karate', 'muay thai', 'martial arts', 'fencing',
  'climb', 'climbed', 'climbing', 'boulder', 'bouldered', 'bouldering', 'ski', 'skied', 'skiing', 'snowboard(?:ed|ing)?', 'skate', 'skated', 'skating',
  // Italian / German
  'palestra', 'allenamento', 'allenato', 'nuoto', 'nuotato', 'corsa', 'Fitnessstudio', 'Training', 'schwimmen', 'geschwommen', 'laufen', 'gelaufen', 'joggen', 'Radfahren',
];
export const SPORT_RE = new RegExp(`\\b(${ACTIVITIES.join('|')})\\b`, 'i');

/** Past or done-today forms: "went to the gym", "played padel", "did yoga", "had a spin class", "hit the gym". */
export const SPORT_DONE_RE = new RegExp(
  [
    '\\b(went|been|got back|came back)\\b[^.?!]{0,25}\\b(to|for|from)\\b[^.?!]{0,20}' + SPORT_RE.source,
    '\\b(went|been)\\s+' + SPORT_RE.source,
    '\\b(did|done|had|finished|completed|played|hit|smashed|crushed|took|attended|joined|got in|squeezed in|fit in|logged)\\b[^.?!]{0,30}' + SPORT_RE.source,
    '\\b(worked out|trained|swam|ran|jogged|cycled|biked|rode|hiked|walked|lifted|rowed|climbed|bouldered|boxed|skied|surfed|skated|stretched|exercised|danced|sono andato|ho fatto|war im|war beim|habe trainiert)\\b',
  ].join('|'),
  'i'
);
