import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { hexToRgb } from '../lib/color'
import type { Pattern } from '../lib/pattern'

interface Props {
  pattern: Pattern
  /** Цвет для каждого элемента palette с учётом выбранных ниток. */
  colors: string[]
  onPick: (paletteIndex: number) => void
}

const MIN_CELL_FOR_GRID = 5
const MAX_CELL = 24

export function PatternCanvas({ pattern, colors, onPick }: Props) {
  const { cols, rows, cells } = pattern
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(0)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setFrame({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(frameRef.current!)
    return () => observer.disconnect()
  }, [])

  const fit = Math.max(1, Math.min(MAX_CELL, Math.floor(Math.min(frame.width / cols, frame.height / rows))))
  const cell = Math.round(fit + (MAX_CELL - fit) * (zoom / 100))

  useEffect(() => {
    const small = document.createElement('canvas')
    small.width = cols
    small.height = rows
    const smallCtx = small.getContext('2d')!
    const image = smallCtx.createImageData(cols, rows)
    const rgb = colors.map(hexToRgb)
    cells.forEach((index, i) => {
      image.data.set(rgb[index], i * 4)
      image.data[i * 4 + 3] = 255
    })
    smallCtx.putImageData(image, 0, 0)

    const canvas = canvasRef.current!
    canvas.width = cols * cell + 1
    canvas.height = rows * cell + 1
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small, 0, 0, cols * cell, rows * cell)

    if (cell < MIN_CELL_FOR_GRID) return
    const line = (i: number) => (i % 10 === 0 ? 'rgba(20, 24, 40, 0.75)' : 'rgba(20, 24, 40, 0.18)')
    for (let x = 0; x <= cols; x++) {
      ctx.fillStyle = line(x)
      ctx.fillRect(x * cell, 0, 1, canvas.height)
    }
    for (let y = 0; y <= rows; y++) {
      ctx.fillStyle = line(y)
      ctx.fillRect(0, y * cell, canvas.width, 1)
    }
  }, [cols, rows, cells, colors, cell])

  function pick(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const col = Math.min(cols - 1, Math.floor((event.clientX - rect.left) / cell))
    const row = Math.min(rows - 1, Math.floor((event.clientY - rect.top) / cell))
    onPick(cells[row * cols + col])
  }

  return (
    <section className="chart" aria-label="Схема">
      <div className="chart-bar">
        <strong>
          {cols} × {rows} крестиков
        </strong>
        <label className="zoom">
          Масштаб
          <input type="range" min={0} max={100} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
        </label>
      </div>
      <div className="chart-frame" ref={frameRef}>
        <canvas ref={canvasRef} onClick={pick} />
      </div>
    </section>
  )
}
