export type Lab = [number, number, number]

export function toLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function fromLinear(value: number): number {
  const c = Math.min(1, Math.max(0, value))
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
}

const WHITE = [0.95047, 1, 1.08883]
const EPSILON = 216 / 24389
const KAPPA = 24389 / 27

const f = (t: number) => (t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116)
const fInverse = (t: number) => (t ** 3 > EPSILON ? t ** 3 : (116 * t - 16) / KAPPA)

/** Компоненты — линейный RGB 0..1, не sRGB 0..255. */
export function linearToLab(r: number, g: number, b: number): Lab {
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / WHITE[0])
  const y = f((0.2126729 * r + 0.7151522 * g + 0.072175 * b) / WHITE[1])
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / WHITE[2])
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

/** Диапазон только светлый, чтобы чёрный и тёмно-серый выбранный цвет не терялся среди серых. */
export function toMutedGray(hex: string): string {
  const [r, g, b] = hexToRgb(hex)
  const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const gray = Math.round(190 + 38 * brightness).toString(16)
  return `#${gray}${gray}${gray}`
}

export function hexToLab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex)
  return linearToLab(toLinear(r), toLinear(g), toLinear(b))
}

export function labToHex([l, a, b]: Lab): string {
  const fy = (l + 16) / 116
  const x = fInverse(fy + a / 500) * WHITE[0]
  const y = fInverse(fy) * WHITE[1]
  const z = fInverse(fy - b / 200) * WHITE[2]
  const rgb = [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ]
  return '#' + rgb.map((v) => fromLinear(v).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function squaredDistance(p: Lab, q: Lab): number {
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
}

const RAD = Math.PI / 180

/** CIEDE2000: различие цветов, близкое к восприятию глазом. */
export function deltaE([l1, a1, b1]: Lab, [l2, a2, b2]: Lab): number {
  const meanC7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7
  const g = 0.5 * (1 - Math.sqrt(meanC7 / (meanC7 + 25 ** 7)))
  const ap1 = a1 * (1 + g)
  const ap2 = a2 * (1 + g)
  const c1 = Math.hypot(ap1, b1)
  const c2 = Math.hypot(ap2, b2)
  const hue = (a: number, b: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / RAD + 360) % 360)
  const h1 = hue(ap1, b1)
  const h2 = hue(ap2, b2)

  let dh = 0
  let meanH = h1 + h2
  if (c1 * c2 !== 0) {
    dh = h2 - h1
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
    if (Math.abs(h1 - h2) <= 180) meanH /= 2
    else meanH = (meanH + (meanH < 360 ? 360 : -360)) / 2
  }

  const dL = l2 - l1
  const dC = c2 - c1
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * RAD)
  const meanL = (l1 + l2) / 2
  const meanC = (c1 + c2) / 2
  const t =
    1 -
    0.17 * Math.cos((meanH - 30) * RAD) +
    0.24 * Math.cos(2 * meanH * RAD) +
    0.32 * Math.cos((3 * meanH + 6) * RAD) -
    0.2 * Math.cos((4 * meanH - 63) * RAD)
  const sL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2)
  const sC = 1 + 0.045 * meanC
  const sH = 1 + 0.015 * meanC * t
  const c7 = meanC ** 7
  const rT =
    -2 *
    Math.sqrt(c7 / (c7 + 25 ** 7)) *
    Math.sin(60 * Math.exp(-(((meanH - 275) / 25) ** 2)) * RAD)

  return Math.sqrt((dL / sL) ** 2 + (dC / sC) ** 2 + (dH / sH) ** 2 + rT * (dC / sC) * (dH / sH))
}
