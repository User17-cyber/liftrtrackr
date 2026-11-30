// Common exercise names, grouped by main muscle. They fill the exercise picker on the Lifting tab and
// tell the coach which names to use, so its suggestions match what gets logged. Names with "assisted"
// log the help as the weight (progression.js).
export const EXERCISE_GROUPS = {
  Chest: ['Bench press', 'Incline bench press', 'Decline bench press', 'Close-grip bench press', 'Dumbbell bench press', 'Incline dumbbell press',
    'Machine chest press', 'Smith machine bench press', 'Cable fly', 'Dumbbell fly', 'Pec deck', 'Push-up', 'Assisted push-up', 'Dip', 'Assisted dip'],
  Back: ['Pull-up', 'Chin-up', 'Assisted pull-up', 'Assisted chin-up', 'Lat pulldown', 'Close-grip lat pulldown', 'Straight-arm pulldown',
    'Barbell row', 'Pendlay row', 'Dumbbell row', 'Chest-supported row', 'T-bar row', 'Seated cable row', 'Machine row', 'Inverted row',
    'Deadlift', 'Rack pull', 'Back extension', 'Shrug'],
  Shoulders: ['Overhead press', 'Seated dumbbell press', 'Arnold press', 'Machine shoulder press', 'Landmine press', 'Lateral raise',
    'Cable lateral raise', 'Front raise', 'Rear delt fly', 'Reverse pec deck', 'Face pull', 'Upright row'],
  Arms: ['Biceps curl', 'Dumbbell curl', 'Hammer curl', 'Incline dumbbell curl', 'Preacher curl', 'Cable curl', 'Concentration curl',
    'Triceps pushdown', 'Overhead triceps extension', 'Skull crusher', 'Dumbbell kickback', 'Wrist curl'],
  Legs: ['Back squat', 'Front squat', 'Goblet squat', 'Hack squat', 'Smith machine squat', 'Leg press', 'Bulgarian split squat', 'Split squat',
    'Walking lunge', 'Reverse lunge', 'Step-up', 'Leg extension', 'Romanian deadlift', 'Stiff-leg deadlift', 'Sumo deadlift', 'Trap bar deadlift',
    'Good morning', 'Leg curl', 'Seated leg curl', 'Nordic curl', 'Hip thrust', 'Glute bridge', 'Cable kickback', 'Hip abduction',
    'Hip adduction', 'Calf raise', 'Seated calf raise'],
  Core: ['Plank', 'Side plank', 'Hanging leg raise', 'Cable crunch', 'Ab wheel rollout', 'Pallof press', 'Dead bug', 'Russian twist'],
  'Full body': ['Power clean', 'Kettlebell swing', 'Farmer’s carry', 'Sled push', 'Thruster'],
};
export const EXERCISES = Object.values(EXERCISE_GROUPS).flat();
