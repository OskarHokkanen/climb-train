// Starter content: exercise library + sample workouts.
// Everything here can be edited or deleted in the app.

export const SCHEMA_VERSION = 1;

export const CATEGORIES = [
  { id: 'fingers', name: 'Fingers', color: '#f2994a' },
  { id: 'pull', name: 'Pull strength', color: '#56ccf2' },
  { id: 'power', name: 'Power', color: '#eb5757' },
  { id: 'antagonist', name: 'Antagonist', color: '#6fcf97' },
  { id: 'core', name: 'Core', color: '#bb6bd9' },
  { id: 'flexibility', name: 'Flexibility', color: '#f2c94c' },
  { id: 'warmup', name: 'Warm-up', color: '#a0aec0' },
];

export const TYPES = {
  hang: 'Hang (fingerboard / timed with load)',
  strength: 'Weight × reps',
  time: 'Timed (holds, stretches)',
};

export const GRIPS = [
  'Half crimp',
  'Open hand (4F)',
  'Full crimp',
  'Front 3',
  '3-finger drag',
  'Middle 2',
  'Front 2',
  'Pinch',
  'Sloper',
  'Jug',
];

const D = (o) => ({
  sets: 3,
  reps: 1,
  work: 10,
  restRep: 0,
  restSet: 120,
  weight: 0,
  edge: 20,
  grip: 'Half crimp',
  arms: 2,
  ...o,
});

let n = 0;
const ex = (name, category, type, defaults, description, cues, extra = {}) => ({
  id: `ex-${++n}`,
  name,
  category,
  type,
  bodyweightBased: type === 'hang' || extra.bw === true,
  description,
  cues,
  image: null,
  videoUrl: '',
  defaults: D(defaults),
  builtin: true,
});

export function seedExercises() {
  n = 0;
  return [
    // ---------- Fingers ----------
    ex('Max hangs', 'fingers', 'hang',
      { sets: 5, reps: 1, work: 10, restSet: 180, edge: 20, grip: 'Half crimp' },
      'Short, near-maximal hangs on a medium edge for finger strength. Pick a load you could hold about 13 seconds and hang for 10. Rest fully between sets.',
      'Shoulders engaged, slight bend in the elbows. Pull your weight on slowly, don\'t drop onto the edge. Stop the set if your grip opens or you feel pain.'),
    ex('Repeaters 7:3', 'fingers', 'hang',
      { sets: 3, reps: 6, work: 7, restRep: 3, restSet: 180, edge: 20, grip: 'Half crimp' },
      'Strength-endurance protocol: 7 seconds on, 3 seconds off, repeated 6 times per set. Load should be hard but completable on the last rep of the last set.',
      'Keep the same grip position for every rep. Relax your fingers fully in the 3-second rest without letting go of tension in the shoulders.'),
    ex('Open hand max hangs', 'fingers', 'hang',
      { sets: 4, reps: 1, work: 10, restSet: 180, edge: 20, grip: 'Open hand (4F)' },
      'Max hangs with an open-hand (drag) grip. Builds strength on slopey edges and pockets and is gentler on the pulleys than crimping.',
      'Fingers flat on the edge, no thumb wrap. Wrist neutral.'),
    ex('One-arm hangs', 'fingers', 'hang',
      { sets: 4, reps: 2, work: 7, restRep: 60, restSet: 180, edge: 20, grip: 'Half crimp', arms: 1, weight: -10 },
      'One-arm hangs, assisted with a pulley and counterweight if needed (negative weight). One rep per arm, rest between arms.',
      'Shoulder packed, slight elbow bend, hips square. Use the free hand only for safety.'),
    ex('No-hang lifts', 'fingers', 'hang',
      { sets: 4, reps: 2, work: 7, restRep: 30, restSet: 120, edge: 20, grip: 'Half crimp', arms: 1, weight: 30 },
      'Lift a loading pin or block off the floor with one hand on an edge. Lets you train each arm separately with exact loads. The weight here is the total weight lifted.',
      'Stand tall, lift with the fingers (not by shrugging). Set it down with control.',
      { bw: false }),
    ex('Fingerboard warm-up hangs', 'warmup', 'hang',
      { sets: 3, reps: 4, work: 7, restRep: 3, restSet: 60, edge: 25, grip: 'Open hand (4F)', weight: -15 },
      'Easy assisted hangs to warm up the fingers before hard hangboarding. Raise the intensity a little each set.',
      'Should feel easy. Feet on a chair or a pulley for assistance.'),

    // ---------- Pull ----------
    ex('Weighted pull-ups', 'pull', 'strength',
      { sets: 4, reps: 5, restSet: 180, weight: 10 },
      'Pull-ups with added weight for maximum pulling strength. Weight is the load added to your bodyweight.',
      'Start from a dead hang with shoulders engaged. Chin over the bar, lower under control.',
      { bw: true }),
    ex('Pull-ups', 'pull', 'strength',
      { sets: 3, reps: 8, restSet: 120, weight: 0 },
      'Bodyweight pull-ups. Add weight (or use a band, negative weight) to stay in your rep range.',
      'Full range of motion, no kipping.',
      { bw: true }),
    ex('Lock-off holds', 'pull', 'time',
      { sets: 3, reps: 3, work: 5, restRep: 10, restSet: 120 },
      'Hold a lock-off at 90° and at full lock (chin over bar). Good for steep climbing and holding positions while reaching.',
      'Elbows tight, shoulders down. Alternate the lock-off angle each rep.'),
    ex('Front lever progression', 'core', 'time',
      { sets: 4, reps: 1, work: 8, restSet: 120 },
      'Tuck, advanced tuck, one leg or full front lever hold, depending on your level. Builds core and lat tension for steep terrain.',
      'Straight arms, push the bar down toward your hips, posterior pelvic tilt.'),

    // ---------- Power ----------
    ex('Campus ladders', 'power', 'strength',
      { sets: 5, reps: 1, restSet: 180, weight: 0 },
      'Climb up the campus board rungs without feet (e.g. 1-3-5). Reps = moves completed. Only do this if you are an experienced climber with healthy fingers.',
      'Use an open grip on the rungs, be explosive, stop before you get sloppy.',
      { bw: true }),
    ex('Explosive pull-ups', 'power', 'strength',
      { sets: 4, reps: 4, restSet: 150, weight: 0 },
      'Pull-ups as fast as possible from a dead hang, trying to pull your chest to the bar or let go at the top.',
      'Full rest between sets. Quality over quantity.',
      { bw: true }),

    // ---------- Antagonist ----------
    ex('Push-ups', 'antagonist', 'strength',
      { sets: 3, reps: 15, restSet: 90 },
      'Balances out all the pulling. Shoulders and triceps.',
      'Body in a straight line, elbows about 45° from the body.',
      { bw: true }),
    ex('Overhead press', 'antagonist', 'strength',
      { sets: 3, reps: 8, restSet: 120, weight: 20 },
      'Dumbbell or barbell press overhead for shoulder strength and stability.',
      'Ribs down, squeeze your glutes, press straight up.'),
    ex('Dips', 'antagonist', 'strength',
      { sets: 3, reps: 8, restSet: 120 },
      'Dips on parallel bars or rings. Good for mantles and pressing moves.',
      'Shoulders away from the ears. Only go as deep as is comfortable for your shoulders.',
      { bw: true }),
    ex('Reverse wrist curls', 'antagonist', 'strength',
      { sets: 3, reps: 15, restSet: 60, weight: 4 },
      'Forearm extensors, often recommended for elbow health in climbers.',
      'Forearm on your thigh, palm down. Slow on the way down.'),
    ex('Band external rotations', 'antagonist', 'strength',
      { sets: 3, reps: 15, restSet: 60 },
      'Rotator cuff work with a resistance band. Elbow at your side, rotate your forearm outwards.',
      'Keep the elbow glued to your side. Light resistance, controlled tempo.'),

    // ---------- Core ----------
    ex('Hanging leg raises', 'core', 'strength',
      { sets: 3, reps: 10, restSet: 90 },
      'Raise your legs (straight or bent) from a dead hang. Core strength for keeping your feet on steep ground.',
      'Avoid swinging. Curl your pelvis up at the top.',
      { bw: true }),
    ex('Hollow body hold', 'core', 'time',
      { sets: 3, reps: 1, work: 30, restSet: 60 },
      'Lie on your back, lift your shoulders and legs and press your lower back into the floor.',
      'Lower back stays on the floor. Bend your knees to make it easier.'),

    // ---------- Flexibility ----------
    ex('Frog stretch', 'flexibility', 'time',
      { sets: 2, reps: 1, work: 60, restSet: 20 },
      'Hip opener for turnout and getting your hips close to the wall.',
      'Knees wide, ankles in line with knees. Rock gently back and forth.'),
    ex('Pancake stretch', 'flexibility', 'time',
      { sets: 2, reps: 1, work: 60, restSet: 20 },
      'Seated straddle forward fold for hamstrings and adductors. Helps with high steps and wide stems.',
      'Hinge from the hips with a flat back rather than rounding.'),
    ex('Hip flexor stretch', 'flexibility', 'time',
      { sets: 2, reps: 2, work: 45, restRep: 5, restSet: 15 },
      'Half-kneeling lunge stretch. Reps = each side.',
      'Squeeze the glute of the back leg and tuck the pelvis.'),
    ex('Pigeon stretch', 'flexibility', 'time',
      { sets: 1, reps: 2, work: 60, restRep: 5, restSet: 15 },
      'Outer hip and glute stretch. Reps = each side.',
      'Keep your hips square, use a pad under your hip if needed.'),
    ex('Shoulder dislocates', 'flexibility', 'strength',
      { sets: 2, reps: 10, restSet: 30 },
      'Pass a band or stick from in front of you to behind you with straight arms. Shoulder mobility.',
      'Wide grip to start, narrow it gradually. No pain.'),
    ex('Forearm stretches', 'flexibility', 'time',
      { sets: 1, reps: 4, work: 30, restRep: 5, restSet: 0 },
      'Wrist flexor and extensor stretches, each arm. Good after hangboarding.',
      'Gentle stretch, never painful.'),

    // ---------- Warm-up ----------
    ex('General warm-up', 'warmup', 'time',
      { sets: 1, reps: 1, work: 300, restSet: 0 },
      'Light cardio, arm circles, scapular pull-ups and easy climbing to raise your temperature before training.',
      'Gradually increase the intensity.'),
    ex('Scapular pull-ups', 'warmup', 'strength',
      { sets: 2, reps: 10, restSet: 60 },
      'From a dead hang, pull your shoulder blades down and back without bending your elbows.',
      'Small, controlled motion.',
      { bw: true }),
  ];
}

const item = (exerciseId, o = {}) => ({ exerciseId, ...o });

export function seedWorkouts(exs) {
  const fromDefaults = (name, o = {}) => {
    const e = exs.find((x) => x.name === name);
    return item(e.id, { ...e.defaults, ...o });
  };
  return [
    {
      id: 'wo-1',
      name: 'Max hangs + pull strength',
      description: 'Finger strength first, while you are fresh, then strength work for pulling.',
      videoUrl: '',
      items: [
        fromDefaults('General warm-up'),
        fromDefaults('Fingerboard warm-up hangs'),
        fromDefaults('Max hangs'),
        fromDefaults('Weighted pull-ups'),
        fromDefaults('Lock-off holds'),
        fromDefaults('Reverse wrist curls'),
      ],
    },
    {
      id: 'wo-2',
      name: 'Repeaters 7:3',
      description: 'Strength-endurance for the fingers, plus some core.',
      videoUrl: '',
      items: [
        fromDefaults('General warm-up'),
        fromDefaults('Fingerboard warm-up hangs'),
        fromDefaults('Repeaters 7:3'),
        fromDefaults('Hanging leg raises'),
        fromDefaults('Front lever progression'),
      ],
    },
    {
      id: 'wo-3',
      name: 'Antagonist & core',
      description: 'Pushing and shoulder health to balance out climbing.',
      videoUrl: '',
      items: [
        fromDefaults('Push-ups'),
        fromDefaults('Overhead press'),
        fromDefaults('Dips'),
        fromDefaults('Band external rotations'),
        fromDefaults('Hollow body hold'),
      ],
    },
    {
      id: 'wo-4',
      name: 'Mobility for climbers',
      description: 'Hips and shoulders. Works well on a rest day.',
      videoUrl: '',
      items: [
        fromDefaults('Frog stretch'),
        fromDefaults('Pancake stretch'),
        fromDefaults('Hip flexor stretch'),
        fromDefaults('Pigeon stretch'),
        fromDefaults('Shoulder dislocates'),
        fromDefaults('Forearm stretches'),
      ],
    },
    {
      id: 'wo-5',
      name: 'Follow-along video (add your link)',
      description: 'Edit this workout and paste a YouTube link to any follow-along session, e.g. a yoga or mobility video.',
      videoUrl: '',
      items: [],
    },
  ].filter((w) => w.items.every((i) => i.exerciseId));
}

export function seedState() {
  const exercises = seedExercises();
  return {
    version: SCHEMA_VERSION,
    exercises,
    workouts: seedWorkouts(exercises),
    sessions: [],
    bodyweight: [],
    active: null,
    settings: {
      sound: true,
      voice: true,
      ignoreSilent: false,
      prepSeconds: 5,
      lastBackup: null,
    },
  };
}
