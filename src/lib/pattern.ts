import { deltaE, labToHex, linearToLab, squaredDistance, toLinear, type Lab } from './color'
import { nearestThread, type Thread } from './threads'

export type Mode = 'original' | 'threads'

export interface PaletteColor {
  /** Цвет фотографии до подбора нитки. */
  lab: Lab
  hex: string
  thread: Thread | null
  count: number
}

export interface Pattern {
  cols: number
  rows: number
  /** Индекс цвета в palette для каждой клетки, построчно. */
  cells: Uint8Array
  palette: PaletteColor[]
}

export interface Grid {
  cols: number
  rows: number
  labs: Lab[]
}

const MAX_SOURCE_SIDE = 1200
const INITIAL_CLUSTERS = 128
const MAX_SAMPLES = 12000
const ITERATIONS = 10

export async function readImage(file: File): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  // Прозрачные области PNG без заливки читаются как чёрные.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return ctx.getImageData(0, 0, width, height)
}

export function gridSize(width: number, height: number, longSide: number) {
  const scale = longSide / Math.max(width, height)
  return {
    cols: Math.max(1, Math.round(width * scale)),
    rows: Math.max(1, Math.round(height * scale)),
  }
}

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i))

export function makeGrid({ data, width, height }: ImageData, longSide: number): Grid {
  const { cols, rows } = gridSize(width, height, longSide)
  const labs: Lab[] = []
  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor((row * height) / rows)
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * height) / rows))
    for (let col = 0; col < cols; col++) {
      const x0 = Math.floor((col * width) / cols)
      const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * width) / cols))
      // Усреднение в sRGB затемняет границы контрастных областей, поэтому — в линейном RGB.
      let r = 0
      let g = 0
      let b = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4
          r += LINEAR[data[i]]
          g += LINEAR[data[i + 1]]
          b += LINEAR[data[i + 2]]
        }
      }
      const n = (y1 - y0) * (x1 - x0)
      labs.push(linearToLab(r / n, g / n, b / n))
    }
  }
  return { cols, rows, labs }
}

interface Cluster {
  lab: Lab
  count: number
  thread: Thread | null
}

/** Генератор с постоянным seed: одинаковые настройки дают одинаковую схему. */
function seededRandom() {
  let state = 0x2f6e2b1
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function nearestIndex(lab: Lab, centers: Lab[]): number {
  let best = 0
  let bestDistance = Infinity
  for (let i = 0; i < centers.length; i++) {
    const distance = squaredDistance(lab, centers[i])
    if (distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}

function kMeans(labs: Lab[]): Cluster[] {
  const random = seededRandom()
  const samples =
    labs.length <= MAX_SAMPLES
      ? labs
      : Array.from({ length: MAX_SAMPLES }, () => labs[Math.floor(random() * labs.length)])

  let centers: Lab[] = [samples[Math.floor(random() * samples.length)]]
  const distances = samples.map((s) => squaredDistance(s, centers[0]))
  while (centers.length < INITIAL_CLUSTERS) {
    const total = distances.reduce((sum, d) => sum + d, 0)
    if (total < 1e-6) break
    let target = random() * total
    let index = 0
    while (index < samples.length - 1 && (target -= distances[index]) > 0) index++
    const center = samples[index]
    centers.push(center)
    samples.forEach((s, i) => {
      distances[i] = Math.min(distances[i], squaredDistance(s, center))
    })
  }

  let clusters: Cluster[] = []
  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const s of samples) {
      const sum = sums[nearestIndex(s, centers)]
      sum[0] += s[0]
      sum[1] += s[1]
      sum[2] += s[2]
      sum[3]++
    }
    clusters = sums
      .filter((s) => s[3] > 0)
      .map((s) => ({ lab: [s[0] / s[3], s[1] / s[3], s[2] / s[3]], count: s[3], thread: null }))
    centers = clusters.map((c) => c.lab)
  }
  return clusters
}

const visibleLab = (c: Cluster) => c.thread?.lab ?? c.lab

function mergePair(clusters: Cluster[], i: number, j: number, mode: Mode): Cluster[] {
  const p = clusters[i]
  const q = clusters[j]
  const count = p.count + q.count
  const mean = (k: 0 | 1 | 2) => (p.lab[k] * p.count + q.lab[k] * q.count) / count
  const lab: Lab = [mean(0), mean(1), mean(2)]
  const merged: Cluster = { lab, count, thread: mode === 'threads' ? nearestThread(lab) : null }
  const rest = clusters.filter((_, k) => k !== i && k !== j)
  return mode === 'threads' ? joinSameThreads([...rest, merged]) : [...rest, merged]
}

function joinSameThreads(clusters: Cluster[]): Cluster[] {
  const byCode = new Map<string, Cluster>()
  for (const c of clusters) {
    const code = c.thread!.code
    const same = byCode.get(code)
    if (!same) {
      byCode.set(code, c)
      continue
    }
    const count = same.count + c.count
    const mean = (k: 0 | 1 | 2) => (same.lab[k] * same.count + c.lab[k] * c.count) / count
    byCode.set(code, { lab: [mean(0), mean(1), mean(2)], count, thread: c.thread })
  }
  return [...byCode.values()]
}

function cheapestPair(clusters: Cluster[], cost: (p: Cluster, q: Cluster) => number) {
  let best = { i: 0, j: 1, cost: Infinity }
  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      const value = cost(clusters[i], clusters[j])
      if (value < best.cost) best = { i, j, cost: value }
    }
  }
  return best
}

export interface PatternOptions {
  mode: Mode
  maxColors: number
  /** Цвета с различием CIEDE2000 меньше этого значения объединяются; 0 — не объединяются. */
  mergeDistance: number
}

export function buildPattern(grid: Grid, { mode, maxColors, mergeDistance }: PatternOptions): Pattern {
  let clusters = kMeans(grid.labs)
  if (mode === 'threads') {
    clusters = joinSameThreads(clusters.map((c) => ({ ...c, thread: nearestThread(c.lab) })))
  }

  while (clusters.length > maxColors) {
    const { i, j } = cheapestPair(
      clusters,
      (p, q) => ((p.count * q.count) / (p.count + q.count)) * squaredDistance(visibleLab(p), visibleLab(q)),
    )
    clusters = mergePair(clusters, i, j, mode)
  }

  // Цвета с различием меньше 0.5 глаз не различает, а их HEX может совпасть.
  const threshold = mode === 'original' ? Math.max(0.5, mergeDistance) : mergeDistance
  while (clusters.length > 1) {
    const { i, j, cost } = cheapestPair(clusters, (p, q) => deltaE(visibleLab(p), visibleLab(q)))
    if (cost >= threshold) break
    clusters = mergePair(clusters, i, j, mode)
  }

  const centers = clusters.map(visibleLab)
  const assigned = grid.labs.map((lab) => nearestIndex(lab, centers))
  const counts = centers.map(() => 0)
  for (const index of assigned) counts[index]++

  const order = clusters
    .map((_, i) => i)
    .filter((i) => counts[i] > 0)
    .sort((p, q) => counts[q] - counts[p])
  const position = new Map(order.map((index, i) => [index, i]))

  return {
    cols: grid.cols,
    rows: grid.rows,
    cells: Uint8Array.from(assigned, (index) => position.get(index)!),
    palette: order.map((i) => ({
      lab: clusters[i].lab,
      hex: labToHex(clusters[i].lab),
      thread: clusters[i].thread,
      count: counts[i],
    })),
  }
}
