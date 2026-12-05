import type { PackLayoutResult } from './types'

export interface EnclosureSpec {
  innerWidthMm: number
  innerDepthMm: number
  innerHeightMm: number
  outerWidthMm: number
  outerDepthMm: number
  outerHeightMm: number
  wallMm: number
  clearanceMm: number
  estimatedMaterialVolumeCm3: number
  estimatedWeightGramsPetg: number
  recommendedFilament: 'PETG' | 'ABS'
}

/**
 * Computes exact 3D-printable battery enclosure dimensions (hollow box with open top for lid/wrap)
 * plus estimated PETG/ABS filament weight for printing on print.liostech.id.
 */
export function estimateEnclosureSpec(
  layout: Pick<PackLayoutResult, 'widthMm' | 'depthMm' | 'heightMm'>,
  opts?: { clearanceMm?: number; wallMm?: number },
): EnclosureSpec {
  const clearanceMm = opts?.clearanceMm ?? 3
  const wallMm = opts?.wallMm ?? 2.4
  const innerWidthMm = Math.max(20, Math.round(layout.widthMm + clearanceMm * 2))
  const innerDepthMm = Math.max(20, Math.round(layout.depthMm + clearanceMm * 2))
  const innerHeightMm = Math.max(20, Math.round(layout.heightMm + clearanceMm))

  const outerWidthMm = Number((innerWidthMm + wallMm * 2).toFixed(1))
  const outerDepthMm = Number((innerDepthMm + wallMm * 2).toFixed(1))
  const outerHeightMm = Number((innerHeightMm + wallMm).toFixed(1))

  // Volume of solid outer box minus inner cavity (mm^3 -> cm^3)
  const outerVolMm3 = outerWidthMm * outerDepthMm * outerHeightMm
  const innerVolMm3 = innerWidthMm * innerDepthMm * innerHeightMm
  const materialVolCm3 = Math.max(1, (outerVolMm3 - innerVolMm3) / 1000)
  // PETG density ~1.27 g/cm^3, typical 90% effective wall/infill fill factor
  const estimatedWeightGramsPetg = Math.round(materialVolCm3 * 1.27 * 0.92)
  const recommendedFilament = outerWidthMm > 200 || outerHeightMm > 120 ? 'PETG' : 'ABS'

  return {
    innerWidthMm,
    innerDepthMm,
    innerHeightMm,
    outerWidthMm,
    outerDepthMm,
    outerHeightMm,
    wallMm,
    clearanceMm,
    estimatedMaterialVolumeCm3: Number(materialVolCm3.toFixed(1)),
    estimatedWeightGramsPetg,
    recommendedFilament,
  }
}

type Vec3 = [number, number, number]

function pushBoxTriangles(
  tris: [Vec3, Vec3, Vec3][],
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
) {
  const p000: Vec3 = [x0, y0, z0]
  const p100: Vec3 = [x1, y0, z0]
  const p110: Vec3 = [x1, y1, z0]
  const p010: Vec3 = [x0, y1, z0]
  const p001: Vec3 = [x0, y0, z1]
  const p101: Vec3 = [x1, y0, z1]
  const p111: Vec3 = [x1, y1, z1]
  const p011: Vec3 = [x0, y1, z1]

  // Bottom (-Z)
  tris.push([p000, p010, p110], [p000, p110, p100])
  // Top (+Z)
  tris.push([p001, p101, p111], [p001, p111, p011])
  // Front (-Y)
  tris.push([p000, p100, p101], [p000, p101, p001])
  // Back (+Y)
  tris.push([p010, p011, p111], [p010, p111, p110])
  // Left (-X)
  tris.push([p000, p001, p011], [p000, p011, p010])
  // Right (+X)
  tris.push([p100, p110, p111], [p100, p111, p101])
}

/**
 * Generates a valid binary STL (`Uint8Array`) of a hollow 5-wall battery pack enclosure
 * (base plate + 4 perimeter walls, Z-up for FDM slicers & print.liostech.id).
 */
export function generateEnclosureStl(
  layout: Pick<PackLayoutResult, 'widthMm' | 'depthMm' | 'heightMm'>,
  opts?: { clearanceMm?: number; wallMm?: number },
): { stlBytes: Uint8Array; spec: EnclosureSpec } {
  const spec = estimateEnclosureSpec(layout, opts)
  const W = spec.outerWidthMm
  const D = spec.outerDepthMm
  const H = spec.outerHeightMm
  const t = spec.wallMm

  const tris: [Vec3, Vec3, Vec3][] = []
  // 1. Floor slab (0..W, 0..D, 0..t)
  pushBoxTriangles(tris, 0, 0, 0, W, D, t)
  // 2. Front wall (0..W, 0..t, t..H)
  pushBoxTriangles(tris, 0, 0, t, W, t, H)
  // 3. Back wall (0..W, D-t..D, t..H)
  pushBoxTriangles(tris, 0, D - t, t, W, D, H)
  // 4. Left wall (0..t, t..D-t, t..H)
  pushBoxTriangles(tris, 0, t, t, t, D - t, H)
  // 5. Right wall (W-t..W, t..D-t, t..H)
  pushBoxTriangles(tris, W - t, t, t, W, D - t, H)

  const buf = new ArrayBuffer(84 + tris.length * 50)
  const view = new DataView(buf)
  const header = `LiosRakit Enclosure ${W}x${D}x${H}mm (print.liostech.id)`
  for (let i = 0; i < Math.min(80, header.length); i++) {
    view.setUint8(i, header.charCodeAt(i))
  }
  view.setUint32(80, tris.length, true)

  let offset = 84
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = c[0] - a[0]
    const vy = c[1] - a[1]
    const vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len

    view.setFloat32(offset, nx, true)
    view.setFloat32(offset + 4, ny, true)
    view.setFloat32(offset + 8, nz, true)
    view.setFloat32(offset + 12, a[0], true)
    view.setFloat32(offset + 16, a[1], true)
    view.setFloat32(offset + 20, a[2], true)
    view.setFloat32(offset + 24, b[0], true)
    view.setFloat32(offset + 28, b[1], true)
    view.setFloat32(offset + 32, b[2], true)
    view.setFloat32(offset + 36, c[0], true)
    view.setFloat32(offset + 40, c[1], true)
    view.setFloat32(offset + 44, c[2], true)
    view.setUint16(offset + 48, 0, true)
    offset += 50
  }

  return { stlBytes: new Uint8Array(buf), spec }
}
