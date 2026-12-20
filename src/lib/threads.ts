import dmc from '../data/dmc.json'
import { deltaE, hexToLab, type Lab } from './color'

export interface Thread {
  code: string
  name: string
  hex: string
  lab: Lab
}

export const THREADS: Thread[] = dmc.map((t) => ({ ...t, lab: hexToLab(t.hex) }))

export function nearestThread(lab: Lab): Thread {
  let best = THREADS[0]
  let bestDistance = Infinity
  for (const thread of THREADS) {
    const distance = deltaE(lab, thread.lab)
    if (distance < bestDistance) {
      best = thread
      bestDistance = distance
    }
  }
  return best
}

export function sortByCloseness(lab: Lab, threads: Thread[] = THREADS): Thread[] {
  return threads
    .map((thread) => ({ thread, distance: deltaE(lab, thread.lab) }))
    .sort((p, q) => p.distance - q.distance)
    .map(({ thread }) => thread)
}

export function searchThreads(query: string): Thread[] {
  const q = query.trim().toLowerCase()
  return THREADS.filter((t) => t.code.toLowerCase().startsWith(q) || t.name.toLowerCase().includes(q))
}
