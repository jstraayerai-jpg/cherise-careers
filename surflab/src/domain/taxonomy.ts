// The default skill map. Provisional and editable: categories follow the brief,
// refined against the coaching material the owner has received (see docs).
// Forehand/backhand is a property of each skill, not a category of its own.
// Prerequisites are generic surf-coaching knowledge and drive "downstream impact".

import type { Side, Skill, SkillCategory } from './types'

interface SkillSeed {
  id: string
  name: string
  side?: Side
  description: string
  prerequisites?: string[]
  keywords: string[]
}

interface CategorySeed {
  id: string
  name: string
  description: string
  skills: SkillSeed[]
}

export const TAXONOMY: CategorySeed[] = [
  {
    id: 'positioning',
    name: 'Positioning & wave reading',
    description: 'Where you take off, and seeing the next section before it arrives.',
    skills: [
      {
        id: 'pos-takeoff',
        name: 'Takeoff & positioning',
        description: 'Being in the right spot and getting to your feet with speed and a line in mind.',
        keywords: ['takeoff', 'take off', 'take-off', 'pop up', 'pop-up', 'popup', 'position', 'positioning', 'lineup', 'paddle'],
      },
      {
        id: 'pos-sections',
        name: 'Reading sections',
        description: 'Seeing pockets and sections early so every turn has a place to happen; not missing sections.',
        keywords: ['section', 'sections', 'pocket', 'read', 'reading', 'missing sections', 'missed', 'line', 'wave reading'],
      },
    ],
  },
  {
    id: 'speed',
    name: 'Speed generation',
    description: 'Making and keeping speed between moves.',
    skills: [
      {
        id: 'speed-create',
        name: 'Speed creation (unweighting & pumping)',
        description: 'Creating horizontal speed at takeoff and between moves.',
        keywords: ['speed', 'pump', 'pumping', 'unweight', 'unweighting', 'generate', 'fast', 'slow', 'bog', 'bogged', 'drive'],
      },
      {
        id: 'speed-link',
        name: 'Linking sections',
        description: 'Carrying speed from one part of the wave to the next so the ride connects.',
        prerequisites: ['speed-create', 'pos-sections'],
        keywords: ['link', 'linking', 'connect', 'connected', 'down the line', 'flow', 'next section'],
      },
    ],
  },
  {
    id: 'compression',
    name: 'Compression & extension',
    description: 'Getting low, holding it, and extending to project.',
    skills: [
      {
        id: 'ce-compress',
        name: 'Compression',
        description: 'A genuinely low "set position" (knees and waist), not standing tall; held through the turn.',
        keywords: ['compress', 'compressed', 'compression', 'low', 'lower', 'crouch', 'tall', 'standing tall', 'bend', 'knees', 'set position'],
      },
      {
        id: 'ce-project',
        name: 'Extension & projection',
        description: 'Extending out of the low position to throw speed and direction into the next move.',
        prerequisites: ['ce-compress'],
        keywords: ['extend', 'extension', 'projection', 'project', 'drive out', 'explode', 'spring'],
      },
    ],
  },
  {
    id: 'rail',
    name: 'Rail surfing',
    description: 'Turning on the rail rather than skidding off the fins.',
    skills: [
      {
        id: 'rail-engage',
        name: 'Rail engagement & carving',
        description: 'Setting the rail and holding it through a carve.',
        prerequisites: ['ce-compress'],
        keywords: ['rail', 'rails', 'carve', 'carving', 'arc', 'engage', 'bury', 'skid', 'skidding'],
      },
    ],
  },
  {
    id: 'bottom-turns',
    name: 'Bottom turns',
    description: 'The turn that sets up everything after it.',
    skills: [
      {
        id: 'bt-fh',
        name: 'Forehand bottom turn',
        side: 'forehand',
        description: 'One committed movement off the bottom, compressed, with projection into the next move.',
        prerequisites: ['ce-compress', 'rail-engage', 'pos-sections'],
        keywords: ['bottom turn', 'bottom-turn', 'bottomturn', 'bottom turns', 'front foot', 'off the bottom'],
      },
      {
        id: 'bt-bh',
        name: 'Backhand bottom turn',
        side: 'backhand',
        description: 'A backhand bottom turn that sets a vertical line.',
        prerequisites: ['ce-compress', 'rail-engage', 'pos-sections'],
        keywords: ['backhand bottom turn', 'backside bottom turn'],
      },
    ],
  },
  {
    id: 'top-turns',
    name: 'Top turns',
    description: 'Redirecting off the top of the wave.',
    skills: [
      {
        id: 'tt-fh',
        name: 'Forehand top turn',
        side: 'forehand',
        description: 'Redirecting off the top with control, not getting caught in the lip.',
        prerequisites: ['bt-fh', 'rot-upper', 'rot-head'],
        keywords: ['top turn', 'top-turn', 'off the top', 'redirect', 'caught in the lip', 'lip'],
      },
      {
        id: 'tt-bh',
        name: 'Backhand top turn',
        side: 'backhand',
        description: 'Backhand redirect off the top.',
        prerequisites: ['bt-bh', 'rot-upper', 'rot-head'],
        keywords: ['backhand top turn', 'backside top turn', 'backside hit'],
      },
    ],
  },
  {
    id: 'snaps',
    name: 'Snaps & re-entries',
    description: 'Vertical, committed turns in the pocket and off the lip.',
    skills: [
      {
        id: 'snap-fh',
        name: 'Forehand snap / re-entry',
        side: 'forehand',
        description: 'A full, confident snap or re-entry that takes you back into the pocket.',
        prerequisites: ['tt-fh', 'rot-arms'],
        keywords: ['snap', 'snaps', 're-entry', 'reentry', 're-entries', 'reo', 'reos', "reo's", 'off the lip', 'smash', 'hit the lip', 'vertical'],
      },
      {
        id: 'snap-bh',
        name: 'Backhand snap / re-entry',
        side: 'backhand',
        description: 'Backhand vertical hit.',
        prerequisites: ['tt-bh', 'rot-arms'],
        keywords: ['backhand snap', 'backside snap', 'backside re-entry'],
      },
    ],
  },
  {
    id: 'cutbacks',
    name: 'Cutbacks',
    description: 'Turning back to the source of the wave.',
    skills: [
      {
        id: 'cut-fh',
        name: 'Forehand roundhouse cutback',
        side: 'forehand',
        description: 'A full roundhouse: low set position, leading arm guiding the turn, opening all the way to the foam.',
        prerequisites: ['rail-engage', 'rot-arms', 'ce-compress', 'speed-create'],
        keywords: ['cutback', 'cutbacks', 'cut back', 'cut-back', 'roundhouse', 'cutty', 'carve back', 'open up', 'whitewash', 'whitewater'],
      },
      {
        id: 'cut-bh',
        name: 'Backhand cutback',
        side: 'backhand',
        description: 'Backhand cutback back to the curl.',
        prerequisites: ['rail-engage', 'rot-arms', 'ce-compress', 'speed-create'],
        keywords: ['backhand cutback', 'backside cutback'],
      },
      {
        id: 'cut-rebound',
        name: 'Foam rebound',
        side: 'forehand',
        description: 'Finishing the roundhouse with a high, aggressive rebound off the foam.',
        prerequisites: ['cut-fh', 'ce-project'],
        keywords: ['rebound', 'foam', 'whitewash', 'whitewater', 'bounce', 'hit the foam'],
      },
    ],
  },
  {
    id: 'rotation',
    name: 'Rotation & upper body',
    description: 'Head, shoulders and arms: what steers the turn.',
    skills: [
      {
        id: 'rot-upper',
        name: 'Shoulder rotation',
        description: 'Rotating the shoulders fully and keeping them going around through the turn.',
        keywords: ['rotation', 'rotate', 'rotating', 'shoulders', 'shoulder', 'wind up', 'twist', 'upper body'],
      },
      {
        id: 'rot-arms',
        name: 'Arm placement (leading arm)',
        description: 'The leading arm as an anchor and guide; arms in place rather than flailing.',
        keywords: ['arm', 'arms', 'leading arm', 'left arm', 'right arm', 'hand', 'hands', 'reach', 'anchor'],
      },
      {
        id: 'rot-head',
        name: 'Head & eye line',
        description: 'Head position and where you look; not too far forward.',
        keywords: ['head', 'eyes', 'look', 'looking', 'eye line', 'spot', 'vision', 'head forward'],
      },
    ],
  },
  {
    id: 'combos',
    name: 'Maneuver combinations',
    description: 'Turns that set each other up.',
    skills: [
      {
        id: 'combo-bt-tt',
        name: 'Bottom turn → top turn combo',
        description: 'A bottom turn that delivers you to the top with speed and the right angle.',
        prerequisites: ['bt-fh', 'tt-fh'],
        keywords: ['combo', 'combination', 'bottom turn top turn', 'set up', 'setup'],
      },
      {
        id: 'combo-linking',
        name: 'Linking three or more maneuvers',
        description: 'Top-to-bottom surfing where each turn sets up the next.',
        prerequisites: ['combo-bt-tt', 'speed-link', 'cut-fh'],
        keywords: ['top to bottom', 'linking turns', 'three turns', 'whole wave', 'full wave', 'top-to-bottom'],
      },
    ],
  },
  {
    id: 'flow',
    name: 'Flow & style',
    description: 'How it looks and feels as a whole.',
    skills: [
      {
        id: 'flow-style',
        name: 'Flow & style',
        description: 'Smooth, powerful, connected surfing; nothing forced.',
        prerequisites: ['combo-linking'],
        keywords: ['flow', 'style', 'smooth', 'power', 'powerful', 'stiff', 'sluggish', 'fluid', 'relaxed'],
      },
    ],
  },
  {
    id: 'aerials',
    name: 'Aerial progression',
    description: 'Leaving the face and landing.',
    skills: [
      {
        id: 'air-basics',
        name: 'Aerial basics',
        description: 'Small airs and landings.',
        prerequisites: ['speed-create', 'snap-fh', 'ce-project'],
        keywords: ['air', 'airs', 'aerial', 'aerials', 'punt', 'boost', 'landing', 'land it'],
      },
    ],
  },
]

export function defaultTaxonomy(now: string): { categories: SkillCategory[]; skills: Skill[] } {
  const categories: SkillCategory[] = []
  const skills: Skill[] = []
  let skillOrder = 0
  TAXONOMY.forEach((c, i) => {
    categories.push({ id: c.id, name: c.name, order: i, description: c.description, createdAt: now, updatedAt: now })
    for (const s of c.skills) {
      skills.push({
        id: s.id,
        categoryId: c.id,
        name: s.name,
        description: s.description,
        side: s.side ?? 'both',
        prerequisites: s.prerequisites ?? [],
        keywords: s.keywords,
        state: 'unassessed',
        stateHistory: [],
        order: skillOrder++,
        createdAt: now,
        updatedAt: now,
      })
    }
  })
  return { categories, skills }
}
