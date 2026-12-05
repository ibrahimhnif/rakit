import { NICKEL_SPECS } from './catalog'
import type { CellSpec, ElectricalSummary, PackConfig, PackLayoutResult, SafetyCheck } from './types'

/** Auto-solve series & parallel count from desired nominal voltage (V) and capacity (Ah). */
export function solveTopologyFromTarget(
  targetVoltage: number,
  targetAh: number,
  cell: CellSpec,
): { series: number; parallel: number } {
  const safeV = Math.max(cell.nominalVoltage, Math.min(120, targetVoltage))
  const safeAh = Math.max(cell.capacityMah / 1000, Math.min(400, targetAh))
  const series = Math.max(1, Math.min(24, Math.round(safeV / cell.nominalVoltage)))
  const parallel = Math.max(1, Math.min(12, Math.ceil((safeAh * 1000) / cell.capacityMah)))
  return { series, parallel }
}

/** Suggest a realistic nickel strip spec for a requested continuous discharge current. */
export function recommendNickelSpec(targetAmps: number): PackConfig['nickelSpecId'] {
  if (targetAmps <= 14) return 'ni-015-8'
  if (targetAmps <= 24) return 'ni-020-10'
  if (targetAmps <= 46) return 'ni-020-10-2x'
  return 'ni-cu-sandwich'
}

export function evaluatePackElectrical(
  pack: PackConfig,
  cell: CellSpec,
  layout: PackLayoutResult,
): ElectricalSummary {
  const activeCells = layout.cells.length
  const effectiveParallel = Math.max(1, Math.floor(activeCells / Math.max(1, pack.series)))
  const nominalVoltage = Number((pack.series * cell.nominalVoltage).toFixed(1))
  const fullVoltage = Number((pack.series * cell.maxVoltage).toFixed(2))
  const cutoffVoltage = Number((pack.series * cell.cutoffVoltage).toFixed(2))
  const capacityAh = Number(((effectiveParallel * cell.capacityMah) / 1000).toFixed(2))
  const energyWh = Math.round(nominalVoltage * capacityAh)
  const maxCellPackA = Math.round(effectiveParallel * cell.maxContinuousA)
  const recommendedContA = pack.includeBms ? Math.min(pack.bmsAmps, maxCellPackA) : Math.round(maxCellPackA * 0.8)
  const cRateAtTarget = capacityAh > 0 ? Number((recommendedContA / capacityAh).toFixed(2)) : 0

  const bmsGrams = pack.includeBms ? 160 + pack.series * 5 : 25
  const holderGrams = pack.useHolders && cell.formFactor !== 'prismatic' ? activeCells * 4.6 : 0
  const nickelGrams = layout.totalNickelMeters * 18
  const miscGrams = 95
  const packWeightKg = Number(((activeCells * cell.weightGrams + bmsGrams + holderGrams + nickelGrams + miscGrams) / 1000).toFixed(2))
  const energyDensityWhKg = packWeightKg > 0 ? Math.round(energyWh / packWeightKg) : 0

  const nickel = NICKEL_SPECS[pack.nickelSpecId]
  const checks: SafetyCheck[] = []

  // 1. Nickel ampacity check (prismatic uses copper busbar automatically)
  if (cell.formFactor === 'prismatic') {
    checks.push({
      id: 'busbar',
      label: 'Busbar Tembaga',
      status: 'ok',
      reading: `${recommendedContA}A OK`,
      detail: 'Sel prismatik memakai busbar tembaga baut M4/M6.',
    })
  } else {
    const ratio = recommendedContA / nickel.continuousAmpacity
    checks.push({
      id: 'nickel',
      label: nickel.label.replace('Pure Nickel ', 'Nikel '),
      status: ratio <= 0.9 ? 'ok' : ratio <= 1.15 ? 'warn' : 'danger',
      reading: `${recommendedContA}A / ${nickel.continuousAmpacity}A`,
      detail:
        ratio <= 0.9
          ? 'Ampacity strip aman dan dingin pada arus kontinu.'
          : ratio <= 1.15
            ? 'Mendekati batas arus strip; pertimbangkan 2 lapis atau copper-nickel.'
            : 'Arus melebihi batas aman nikel strip! Naikkan ketebalan atau pakai copper-nickel.',
    })
  }

  // 2. Cell discharge rating vs BMS
  if (pack.includeBms) {
    const bmsSafe = pack.bmsAmps <= maxCellPackA
    checks.push({
      id: 'bms',
      label: `BMS ${pack.series}S ${pack.bmsAmps}A`,
      status: bmsSafe ? 'ok' : 'danger',
      reading: bmsSafe ? 'Cocok' : `Maks sel ${maxCellPackA}A`,
      detail: bmsSafe
        ? `Arus BMS ${pack.bmsAmps}A berada di dalam kemampuan sel (${maxCellPackA}A).`
        : `BMS ${pack.bmsAmps}A melebihi rating kontinu sel (${maxCellPackA}A). Tambah parallel atau turunkan BMS.`,
    })
  } else {
    checks.push({
      id: 'bms',
      label: 'Tanpa BMS (Balance Only)',
      status: 'warn',
      reading: 'Cek manual',
      detail: 'Pastikan memakai charger balance & monitor tegangan per sel saat dipakai.',
    })
  }

  // 3. Footprint symmetry check (custom 2D mask)
  const expectedTotal = pack.series * pack.parallel * pack.layers
  if (activeCells !== expectedTotal) {
    const balanced = activeCells > 0 && activeCells % pack.series === 0
    checks.push({
      id: 'balance',
      label: 'Keseimbangan Grup Seri',
      status: balanced ? 'ok' : 'danger',
      reading: balanced ? `${activeCells} sel seimbang` : `${activeCells} sel timpang`,
      detail: balanced
        ? 'Jumlah sel tetap habis dibagi jumlah seri.'
        : `Custom footprint memiliki ${activeCells} sel (tidak habis dibagi ${pack.series}S). Pastikan tiap grup seri punya jumlah sel paralel sama.`,
    })
  }

  return {
    activeCells,
    nominalVoltage,
    fullVoltage,
    cutoffVoltage,
    capacityAh,
    energyWh,
    maxCellPackA,
    recommendedContA,
    cRateAtTarget,
    packWeightKg,
    energyDensityWhKg,
    checks,
  }
}
