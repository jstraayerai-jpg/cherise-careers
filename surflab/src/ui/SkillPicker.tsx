import type { DataSnapshot } from '../data/store'
import { Chip } from './kit'

export function SkillPicker({ d, value, onChange, multiple = true }: { d: DataSnapshot; value: string[]; onChange: (ids: string[]) => void; multiple?: boolean }) {
  return (
    <div className="space-y-4">
      {d.categories.map((c) => {
        const skills = d.skills.filter((s) => s.categoryId === c.id)
        if (!skills.length) return null
        return (
          <div key={c.id}>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-3">{c.name}</div>
            <div className="flex flex-wrap gap-1.5">
              {skills.map((s) => {
                const on = value.includes(s.id)
                return (
                  <Chip
                    key={s.id}
                    selected={on}
                    className="min-h-9 px-3 text-[14px]"
                    onClick={() => onChange(multiple ? (on ? value.filter((x) => x !== s.id) : [...value, s.id]) : [s.id])}
                  >
                    {s.name}
                  </Chip>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
