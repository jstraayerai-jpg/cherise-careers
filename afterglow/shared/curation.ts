/**
 * How much each signal counts when choosing photographs. One definition, used by the
 * server's curator and by the inbox's side-by-side comparison.
 *
 * Feeling and story outweigh technical quality on purpose: a slightly soft photograph of
 * a real moment should beat a sharp, empty one.
 */
export const WEIGHTS = {
  emotion: 0.26,
  story: 0.2,
  novelty: 0.14,
  favorite: 0.12,
  quality: 0.1,
  interaction: 0.08,
  note: 0.06,
  milestone: 0.2, // a bonus on top: a first the parent confirmed outranks almost anything
} as const;
