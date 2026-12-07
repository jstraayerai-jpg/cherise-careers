// The seam where the surfer's own Visual Intelligence Pipeline (VIP) plugs in.
// SurfLab does no computer vision itself. A provider receives a clip and the
// surfer's objectives and returns timestamped findings; SurfLab stores them as
// AI moments that stay unverified until the surfer checks the frame.
import type { Footage, FootageMoment, Objective, Skill } from '../domain/types'
import { newId } from '../domain/util'

export interface VisualFinding {
  /** Seconds from the start of the clip. */
  t: number
  /** Short label, e.g. "Roundhouse cutback". */
  label: string
  /** A SurfLab skill id, when the provider can map it. */
  skillId?: string
  /** What the provider saw, in words. */
  observation: string
  confidence?: 'low' | 'medium' | 'high'
  /** Optional still the provider extracted (stored by SurfLab as a blob). */
  frame?: Blob
}

export interface VisualAnalysisRequest {
  footage: Footage
  /** The clip itself, when it is stored on this device. */
  video?: Blob
  objectives: Objective[]
  skills: Pick<Skill, 'id' | 'name'>[]
  /** Earlier clips of the same skills, for comparison. */
  previous: Footage[]
}

export interface VisualAnalysisProvider {
  id: string
  name: string
  available(): Promise<{ ok: boolean; reason?: string }>
  analyze(req: VisualAnalysisRequest): Promise<VisualFinding[]>
}

/** Default: nothing connected. The UI shows what is needed instead of pretending. */
export const notConnected: VisualAnalysisProvider = {
  id: 'none',
  name: 'Visual Intelligence Pipeline',
  async available() {
    return { ok: false, reason: 'Not connected. SurfLab needs the pipeline’s location and interface (an HTTP endpoint or an export format) to connect it.' }
  },
  async analyze() {
    throw new Error('No visual analysis provider is connected.')
  },
}

/** Findings become AI moments; frames are stored by the caller. */
export function findingsToMoments(findings: VisualFinding[], now: string, frameKeys: (string | undefined)[] = []): FootageMoment[] {
  return findings.map((f, i) => ({
    id: newId('mom'),
    t: Math.max(0, f.t),
    label: f.label,
    skillId: f.skillId,
    note: `${f.observation}${f.confidence ? ` (provider confidence: ${f.confidence})` : ''}`,
    frameKey: frameKeys[i],
    evidence: 'ai',
    createdAt: now,
  }))
}
