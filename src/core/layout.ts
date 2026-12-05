import { NICKEL_SPECS } from './catalog'
import type { CellPlacement, CellSpec, NickelSegment, PackConfig, PackLayoutResult } from './types'

export type FootprintPreset = 'rect' | 'triangle' | 'l-shape'

/**
 * Computes `disabledSlots` for quick 2D pack shapes (applied across all layers).
 * Guarantees at least 1 active cell remains in every series group so the voltage stays valid.
 */
export function computeFootprintPreset(
  series: number,
  parallel: number,
  layers: number,
  preset: FootprintPreset,
): number[] {
  if (preset === 'rect' || parallel <= 1) return []
  const disabled: number[] = []
  const perLayer = series * parallel

  for (let li = 0; li < Math.max(1, layers); li++) {
    for (let si = 0; si < series; si++) {
      let activeRows = parallel
      if (preset === 'triangle') {
        // E-bike frame triangle: tapers linearly from bottom-right toward top-left, min 1 cell per series
        const frac = series > 1 ? si / (series - 1) : 1
        activeRows = Math.max(1, Math.round(1 + frac * (parallel - 1)))
      } else if (preset === 'l-shape') {
        // L-shape: first half uses full parallel depth, second half trims to ~half depth
        activeRows = si < Math.ceil(series / 2) ? parallel : Math.max(1, Math.floor(parallel / 2))
      }
      for (let pi = 0; pi < parallel - activeRows; pi++) {
        disabled.push(li * perLayer + si * parallel + pi)
      }
    }
  }
  return disabled
}

/**
 * Generates exact 3D coordinates for every cell, top/bottom nickel strip segments,
 * spot-weld count, and overall outer dimensions (mm).
 */
export function buildPackLayout(pack: PackConfig, cell: CellSpec): PackLayoutResult {
  const disabled = new Set(pack.disabledSlots)
  const isPrismatic = cell.formFactor === 'prismatic' || cell.formFactor === 'pouch'
  const gap = isPrismatic ? 1.5 : pack.useHolders ? 1.8 : 0.45
  const pitchX = (isPrismatic ? cell.thicknessMm : cell.diameterMm) + gap
  const pitchZ = isPrismatic
    ? cell.diameterMm + gap
    : pack.layout === 'hex'
      ? pitchX * 0.8660254
      : pitchX
  const layerGap = cell.heightMm + (pack.useHolders ? 12 : 8)

  const raw: CellPlacement[] = []
  const perLayer = pack.series * pack.parallel
  for (let li = 0; li < pack.layers; li++) {
    for (let si = 0; si < pack.series; si++) {
      for (let pi = 0; pi < pack.parallel; pi++) {
        const index = li * perLayer + si * pack.parallel + pi
        if (disabled.has(index)) continue
        const stagger = !isPrismatic && pack.layout === 'hex' && pi % 2 === 1 ? pitchX * 0.5 : 0
        raw.push({
          index,
          seriesIndex: si,
          parallelIndex: pi,
          layerIndex: li,
          x: si * pitchX + stagger,
          y: li * layerGap,
          z: pi * pitchZ,
          flipped: si % 2 === 1,
        })
      }
    }
  }

  if (raw.length === 0) {
    return {
      cells: [],
      nickelSegments: [],
      totalNickelMeters: 0,
      spotWeldCount: 0,
      widthMm: 0,
      depthMm: 0,
      heightMm: 0,
    }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const c of raw) {
    if (c.x < minX) minX = c.x
    if (c.x > maxX) maxX = c.x
    if (c.z < minZ) minZ = c.z
    if (c.z > maxZ) maxZ = c.z
  }
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const cells = raw.map((c) => ({ ...c, x: c.x - cx, z: c.z - cz }))

  const nickelSpec = NICKEL_SPECS[pack.nickelSpecId]
  const stripOverlap = Math.min(cell.diameterMm * 0.45, nickelSpec.widthMm)
  const nickelSegments: NickelSegment[] = []
  let totalNickelMm = 0

  for (let li = 0; li < pack.layers; li++) {
    const layerCells = cells.filter((c) => c.layerIndex === li)
    const byS = new Map<number, CellPlacement[]>()
    for (const c of layerCells) {
      const list = byS.get(c.seriesIndex) ?? []
      list.push(c)
      byS.set(c.seriesIndex, list)
    }

    const baseTopY = li * layerGap + cell.heightMm + 5.1
    const baseBotY = li * layerGap + 2.9

    for (const [si, group] of byS.entries()) {
      group.sort((a, b) => a.z - b.z)
      // Parallel busbars on both top and bottom
      for (let i = 0; i < group.length - 1; i++) {
        const a = group[i]
        const b = group[i + 1]
        const len = Math.hypot(b.x - a.x, b.z - a.z) + stripOverlap
        nickelSegments.push(
          { side: 'top', kind: 'parallel', x1: a.x, z1: a.z, x2: b.x, z2: b.z, y: baseTopY, lengthMm: len },
          { side: 'bottom', kind: 'parallel', x1: a.x, z1: a.z, x2: b.x, z2: b.z, y: baseBotY, lengthMm: len },
        )
        totalNickelMm += len * 2 * nickelSpec.layers
      }
      // Series bridge between adjacent groups (alternating top/bottom)
      const next = byS.get(si + 1)
      if (next && next.length > 0) {
        next.sort((a, b) => a.z - b.z)
        const side: 'top' | 'bottom' = si % 2 === 0 ? 'top' : 'bottom'
        const y = side === 'top' ? baseTopY + 0.15 : baseBotY - 0.15
        const bridges = Math.min(group.length, next.length)
        for (let k = 0; k < bridges; k++) {
          const a = group[k]
          const b = next[k]
          const len = Math.hypot(b.x - a.x, b.z - a.z) + stripOverlap
          nickelSegments.push({ side, kind: 'series', x1: a.x, z1: a.z, x2: b.x, z2: b.z, y, lengthMm: len })
          totalNickelMm += len * nickelSpec.layers
        }
      }
    }
  }

  // Add 15% practical cutting & tab margin
  const totalNickelMeters = Math.max(0.3, Number(((totalNickelMm / 1000) * 1.15).toFixed(2)))
  const spotWeldCount = isPrismatic ? cells.length * 2 : cells.length * 4 * nickelSpec.layers
  const pad = pack.useHolders ? 5 : 2
  const widthMm = Math.round(maxX - minX + (isPrismatic ? cell.thicknessMm : cell.diameterMm) + pad)
  const depthMm = Math.round(maxZ - minZ + cell.diameterMm + pad + (pack.includeBms ? 16 : 0))
  const heightMm = Math.round(pack.layers * cell.heightMm + (pack.layers - 1) * 10 + (pack.useHolders ? 8 : 5))

  return {
    cells,
    nickelSegments,
    totalNickelMeters,
    spotWeldCount,
    widthMm,
    depthMm,
    heightMm,
  }
}
