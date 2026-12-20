import { useState } from 'react'
import type { PaletteColor } from '../lib/pattern'
import { searchThreads, sortByCloseness, type Thread } from '../lib/threads'

interface Props {
  color: PaletteColor
  selected: Thread | null
  onSelect: (thread: Thread) => void
}

const VISIBLE = 12

export function ThreadPicker({ color, selected, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const found = sortByCloseness(color.lab, query.trim() ? searchThreads(query) : undefined).slice(0, VISIBLE)

  return (
    <div className="picker">
      <div className="picker-head">
        <span>{query.trim() ? 'Найденные нитки' : 'Ближайшие нитки, от самой похожей'}</span>
        <input
          type="search"
          placeholder="Номер или название"
          aria-label="Поиск нитки по номеру или названию"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {found.length === 0 && <p className="note">В базе DMC нет такого номера или названия.</p>}
      <ul className="options">
        {found.map((thread) => (
          <li key={thread.code}>
            <button
              type="button"
              aria-pressed={thread.code === selected?.code}
              title={thread.name}
              onClick={() => onSelect(thread)}
            >
              <span className="compare">
                <i style={{ background: color.hex }} />
                <i style={{ background: thread.hex }} />
              </span>
              {thread.code}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
