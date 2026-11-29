import { buildPackFromAgreement, type ContentPack, type PackTopic } from './pack'

// Fictional sample content. It exists so the app can be developed, tested and
// demonstrated without anyone's real family documents, and it is only offered
// in builds made with VITE_SAMPLE_CONTENT=true. Nothing here comes from a
// real household.

export const SAMPLE_AGREEMENT_TEXT = `HOUSEHOLD RESPONSIBILITY AGREEMENT
14 March 2026

HOME & GARDEN
Garden and lawn: You
  Mowing, weeds and watering
Outdoor areas: Joint
  Terrace, outdoor furniture and tidiness
House repairs: Joint
  Identify, organize and resolve repairs

KITCHEN & FOOD
Meal planning: Joint
  Decide what meals are being prepared
Grocery shopping: Joint
  Check supplies, maintain list and purchase
Dishwasher: Sam
  Load, run and empty

CLEANING
Floors and surfaces: Outsource
  Vacuuming, mopping and dusting
Evening reset: Joint
  Restore agreed shared spaces

ROBIN — DAILY CARE
Morning routine: You
  Wake-up, breakfast and getting dressed
Bedtime: Discuss
  Bath, story and settling
Weekend childcare: Discuss
  Independent blocks for both parents
`

const SAMPLE_TOPICS: PackTopic[] = [
  {
    key: 'principle-assume-good-intent',
    moduleKey: 'principles',
    position: 2,
    groupLabel: '',
    title: 'Assume good intent',
    purpose: 'Most things that go wrong at home are tiredness or oversight, not disregard.',
    proposedWording: 'When something is missed, we start from the assumption that the other person meant well, and we ask before we conclude.',
    scenario: 'The bins were not put out. One of you notices at 7am as the lorry passes.',
    decisionType: 'principle',
    questions: [
      { key: 'first_words', label: 'What would be a good first sentence in that moment?', kind: 'long_text' },
    ],
  },
  {
    key: 'schedule-weekday-mornings',
    moduleKey: 'parenting-time',
    position: 10,
    groupLabel: 'ROBIN — DAILY CARE',
    title: 'Weekday mornings',
    purpose: 'Mornings set the tone of the day. Knowing who is on makes them calmer for everyone.',
    proposedWording: 'One of us is fully “on” each weekday morning so the other can get ready without interruption.',
    scenario: '',
    decisionType: 'schedule',
    questions: [
      { key: 'handover', label: 'What time does the morning hand over?', kind: 'time' },
    ],
  },
  {
    key: 'rule-shoes-off',
    moduleKey: 'house-rules',
    position: 1,
    groupLabel: '',
    title: 'Shoes off at the door',
    purpose: 'A small rule that keeps floors clean for a child who plays on them.',
    proposedWording: 'Everyone takes their shoes off at the front door, including visitors.',
    scenario: '',
    decisionType: 'rule',
    questions: [
      { key: 'applies_to', label: 'Who does this apply to?', kind: 'multi_choice', options: ['Us', 'Family', 'Visitors', 'Tradespeople'] },
      { key: 'exceptions', label: 'Are there exceptions?', kind: 'yes_no' },
    ],
  },
  {
    key: 'standard-kitchen-reset',
    moduleKey: 'house-rules',
    position: 2,
    groupLabel: '',
    title: 'Kitchen at the evening reset',
    purpose: 'A photograph settles what “tidy” means better than a discussion does.',
    proposedWording: 'At the evening reset the kitchen looks like the reference photographs: counters clear, sink empty, floor swept.',
    scenario: '',
    decisionType: 'photo_standard',
    questions: [],
  },
  {
    key: 'rule-taking-a-pause',
    moduleKey: 'communication',
    position: 1,
    groupLabel: '',
    title: 'Taking a pause',
    purpose: 'Either of you can step away from a conversation that is getting too heated to be useful.',
    proposedWording: 'Either of us can call a pause at any time. The person who calls it says when they will come back to the conversation.',
    scenario: 'A discussion about the weekend is going in circles and voices are rising.',
    decisionType: 'rule',
    questions: [
      { key: 'signal', label: 'What words or signal mean “I need a pause”?', kind: 'short_text' },
      { key: 'return_within', label: 'How soon do we come back to it?', kind: 'single_choice', options: ['Within an hour', 'Same day', 'Within 24 hours'] },
    ],
  },
  {
    key: 'infra-shared-calendar',
    moduleKey: 'infrastructure',
    position: 1,
    groupLabel: '',
    title: 'Shared calendar',
    purpose: 'One place where appointments, visitors and commitments live.',
    proposedWording: '',
    scenario: '',
    decisionType: 'open_text',
    questions: [
      { key: 'tool', label: 'Which calendar will we use?', kind: 'short_text' },
    ],
  },
  {
    key: 'review-first-review',
    moduleKey: 'implementation',
    position: 1,
    groupLabel: '',
    title: 'Our first review',
    purpose: 'Agreements are a first draft of real life. A date to look at them again keeps them honest.',
    proposedWording: 'We will sit down together four weeks after starting, to see what is working and what needs changing.',
    scenario: '',
    decisionType: 'open_text',
    questions: [],
  },
]

export function buildSamplePack(): ContentPack {
  const pack = buildPackFromAgreement(SAMPLE_AGREEMENT_TEXT)
  return { ...pack, topics: [...pack.topics, ...SAMPLE_TOPICS] }
}
