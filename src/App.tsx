import { useDeferredValue, useEffect, useMemo, useState, type DragEvent } from 'react'
import { PatternCanvas } from './components/PatternCanvas'
import { ThreadPicker } from './components/ThreadPicker'
import { buildPattern, makeGrid, readImage, type Mode, type PaletteColor } from './lib/pattern'
import { toMutedGray } from './lib/color'
import type { Thread } from './lib/threads'

interface Photo {
  image: ImageData
  url: string
}

const number = new Intl.NumberFormat('ru-RU')

export function App() {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)

  const [size, setSize] = useState(100)
  const [maxColors, setMaxColors] = useState(20)
  const [mergeDistance, setMergeDistance] = useState(0)
  const [mode, setMode] = useState<Mode>('threads')

  const [chosen, setChosen] = useState<Record<string, Thread>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)

  const deferredSize = useDeferredValue(size)
  const deferredColors = useDeferredValue(maxColors)
  const deferredMerge = useDeferredValue(mergeDistance)

  const grid = useMemo(() => photo && makeGrid(photo.image, deferredSize), [photo, deferredSize])
  const pattern = useMemo(
    () => grid && buildPattern(grid, { mode, maxColors: deferredColors, mergeDistance: deferredMerge }),
    [grid, mode, deferredColors, deferredMerge],
  )

  const keyOf = (color: PaletteColor) => `${mode}:${color.thread?.code ?? color.hex}`
  const palette = useMemo(
    () =>
      (pattern?.palette ?? []).map((color) => {
        const key = keyOf(color)
        return { color, key, thread: chosen[key] ?? color.thread }
      }),
    [pattern, chosen],
  )
  const colors = useMemo(() => palette.map(({ color, thread }) => thread?.hex ?? color.hex), [palette])

  const activeIndex = palette.findIndex(({ key }) => key === openKey)
  const shownColors = useMemo(() => {
    if (activeIndex < 0) return colors
    // Сравнение по цвету, а не по индексу: двум оттенкам может быть назначена одна нитка.
    return colors.map((hex) => (hex === colors[activeIndex] ? hex : toMutedGray(hex)))
  }, [colors, activeIndex])
  const toggle = (key: string) => setOpenKey(openKey === key ? null : key)

  const shopping = useMemo(() => {
    const rows = new Map<string, { thread: Thread; count: number }>()
    for (const { color, thread } of palette) {
      if (!thread) continue
      const row = rows.get(thread.code) ?? { thread, count: 0 }
      row.count += color.count
      rows.set(thread.code, row)
    }
    return [...rows.values()].sort((p, q) => q.count - p.count)
  }, [palette])
  const unmatched = palette.filter(({ thread }) => !thread).length

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo])

  async function load(file: File | undefined) {
    if (!file) return
    setError('')
    try {
      const image = await readImage(file)
      setPhoto({ image, url: URL.createObjectURL(file) })
      setChosen({})
      setOpenKey(null)
    } catch {
      setError('Браузер не смог открыть этот файл. Выберите фотографию в формате JPG, PNG или WebP.')
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    void load(event.dataTransfer.files[0])
  }

  const fileInput = (
    <input
      type="file"
      accept="image/*"
      onChange={(e) => {
        void load(e.target.files?.[0])
        e.target.value = ''
      }}
    />
  )

  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={drop}
    >
      <header>
        <h1>Threedle</h1>
        <p>Схема для вышивки крестиком из фотографии</p>
      </header>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {!pattern || !photo ? (
        <label className={dragging ? 'upload dragging' : 'upload'}>
          {fileInput}
          <strong>Выберите фотографию</strong>
          <span>или перетащите её сюда</span>
        </label>
      ) : (
        <main>
          <aside>
            <div className="photo">
              <img src={photo.url} alt="Исходная фотография" />
              <label className="button">
                {fileInput}
                Другая фотография
              </label>
            </div>

            <fieldset className="modes">
              <legend>Цвета схемы</legend>
              <label>
                <input type="radio" name="mode" checked={mode === 'threads'} onChange={() => setMode('threads')} />
                <span>
                  <b>Сразу в мулине DMC</b>
                  Каждый цвет заменяется ближайшей ниткой
                </span>
              </label>
              <label>
                <input type="radio" name="mode" checked={mode === 'original'} onChange={() => setMode('original')} />
                <span>
                  <b>Как на фотографии</b>
                  Нитки к цветам вы подбираете сами
                </span>
              </label>
            </fieldset>

            <Slider
              label="Крестиков по длинной стороне"
              hint="Больше крестиков — чётче рисунок"
              min={20}
              max={300}
              value={size}
              onChange={setSize}
            />
            <Slider label="Количество цветов, не более" min={2} max={80} value={maxColors} onChange={setMaxColors} />
            <Slider
              label="Объединять близкие цвета"
              hint="0 — похожие оттенки остаются отдельными"
              min={0}
              max={30}
              value={mergeDistance}
              onChange={setMergeDistance}
            />
          </aside>

          <PatternCanvas pattern={pattern} colors={shownColors} onPick={(index) => toggle(palette[index].key)} />

          <section className="palette">
            <h2>Оттенки</h2>
            <p className="note">
              Нажмите на цвет здесь или на схеме: остальные цвета схемы станут серыми, и можно будет выбрать
              нитку. Повторное нажатие вернёт все цвета. После изменения настроек цвета схемы рассчитываются заново, и
              выбор для изменившихся цветов нужно повторить.
            </p>
            <ul className="shades">
              {palette.map(({ color, key, thread }) => (
                <li key={key} className={openKey === key ? 'open' : undefined}>
                  <button
                    type="button"
                    className="shade"
                    aria-expanded={openKey === key}
                    onClick={() => toggle(key)}
                  >
                    <span className="compare">
                      <i style={{ background: color.hex }} />
                      <i style={{ background: thread?.hex ?? color.hex }} />
                    </span>
                    {thread ? <b>{thread.code}</b> : <span className="missing">выбрать нитку</span>}
                  </button>
                  {openKey === key && (
                    <ThreadPicker
                      color={color}
                      selected={thread}
                      onSelect={(next) => setChosen({ ...chosen, [key]: next })}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="shopping">
            <h2>Что купить: мулине DMC</h2>
            {unmatched > 0 && (
              <p className="note">
                Цветов без нитки: {unmatched}. Выберите для них нитки в разделе «Оттенки», и они появятся в таблице.
              </p>
            )}
            {shopping.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Цвет</th>
                    <th>Номер</th>
                    <th>Название</th>
                    <th className="num">Крестиков</th>
                  </tr>
                </thead>
                <tbody>
                  {shopping.map(({ thread, count }) => (
                    <tr key={thread.code}>
                      <td>
                        <i className="swatch" style={{ background: thread.hex }} />
                      </td>
                      <td>
                        <b>{thread.code}</b>
                      </td>
                      <td>{thread.name}</td>
                      <td className="num">{number.format(count)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Номеров в списке: {shopping.length}</td>
                    <td className="num">{number.format(shopping.reduce((sum, row) => sum + row.count, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            )}
            <p className="note">
              Цвет нитки на экране приблизительный: перед покупкой сравните его с мотком. Данные о цветах:
              craft-color-codes, <a href="https://makebead.com/">MakeBead</a>, CC BY 4.0.
            </p>
          </section>
        </main>
      )}
    </div>
  )
}

interface SliderProps {
  label: string
  hint?: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}

function Slider({ label, hint, min, max, value, onChange }: SliderProps) {
  return (
    <label className="slider">
      <span>
        {label}
        <output>{value}</output>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)} />
      {hint && <small>{hint}</small>}
    </label>
  )
}
