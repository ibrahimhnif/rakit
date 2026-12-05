export type CellChemistry = 'NMC' | 'NCA' | 'LiFePO4' | 'LiPo'
export type CellFormFactor = '18650' | '21700' | '26650' | '32700' | 'prismatic' | 'pouch'
export type LayoutMode = 'hex' | 'grid'
export type ServiceKind = 'new_pack' | 'repack' | 'bms_service' | 'qc_test'
export type ConnectorKind = 'XT60' | 'XT90' | 'Anderson50' | 'DC5521'
export type NickelSpecId = 'ni-015-8' | 'ni-020-10' | 'ni-020-10-2x' | 'ni-cu-sandwich'
export type BmsModelId = 'jbd-smart' | 'daly-red' | 'jk-active' | 'basic-pcb'
export type BmsMount = 'front' | 'top' | 'side'

export interface BmsModelSpec {
  id: BmsModelId
  name: string
  shortName: string
  tagline: string
  smartBluetooth: boolean
  activeBalanceA: number
  waterproof: boolean
  priceMultiplier: number
  minAmps: number
  maxAmps: number
  baseWidthMm: number
  baseHeightMm: number
  depthMm: number
}

export interface CellSpec {
  id: string
  name: string
  shortName: string
  brand: string
  chemistry: CellChemistry
  formFactor: CellFormFactor
  /** Diameter (cylindrical) or width (prismatic/pouch) in mm */
  diameterMm: number
  /** Thickness for prismatic/pouch in mm (equals diameterMm for cylindrical) */
  thicknessMm: number
  /** Height / length in mm */
  heightMm: number
  nominalVoltage: number
  maxVoltage: number
  cutoffVoltage: number
  capacityMah: number
  maxContinuousA: number
  internalResistanceMohm: number
  weightGrams: number
  wrapColor: string
  labelColor: string
  defaultPriceIdr: number
  custom?: boolean
}

export interface NickelSpec {
  id: NickelSpecId
  label: string
  thicknessMm: number
  widthMm: number
  layers: number
  copperBacked: boolean
  continuousAmpacity: number
  pricePerMeterIdr: number
}

export interface PackConfig {
  series: number
  parallel: number
  layers: number
  cellId: string
  layout: LayoutMode
  useHolders: boolean
  includeBms: boolean
  bmsAmps: number
  bmsModel: BmsModelId
  bmsMount: BmsMount
  nickelSpecId: NickelSpecId
  connector: ConnectorKind
  showWrap: boolean
  wrapColor: string
  service: ServiceKind
  /** Indices disabled in 2D custom footprint editor (e.g. e-bike triangle frame). */
  disabledSlots: number[]
}

export interface SellerCellStock {
  cellId: string
  stockQty: number
  priceIdr: number
  batchNote: string
}

export interface SellerServiceOffer {
  kind: ServiceKind
  enabled: boolean
  label: string
  baseFeeIdr: number
  perCellFeeIdr: number
}

export interface SellerPayoutAccount {
  bankName: string
  accountNumber: string
  accountHolder: string
}

export interface Seller {
  id: string
  slug: string
  name: string
  city: string
  whatsapp: string
  rating: number
  completedPacks: number
  leadTime: string
  warranty: string
  verified: boolean
  bmsBasePriceIdr: number
  accessoriesPackIdr: number
  holderPairPriceIdr: number
  nickelPriceMultiplier: number
  services: SellerServiceOffer[]
  stock: Record<string, SellerCellStock>
  payoutAccount?: SellerPayoutAccount | null
  notifyWebhookUrl?: string | null
  telegramChatId?: string | null
}

export interface CellPlacement {
  index: number
  seriesIndex: number
  parallelIndex: number
  layerIndex: number
  x: number
  y: number
  z: number
  flipped: boolean
}

export interface NickelSegment {
  side: 'top' | 'bottom'
  kind: 'parallel' | 'series'
  x1: number
  z1: number
  x2: number
  z2: number
  y: number
  lengthMm: number
}

export interface PackLayoutResult {
  cells: CellPlacement[]
  nickelSegments: NickelSegment[]
  totalNickelMeters: number
  spotWeldCount: number
  widthMm: number
  depthMm: number
  heightMm: number
}

export interface SafetyCheck {
  id: string
  label: string
  status: 'ok' | 'warn' | 'danger'
  detail: string
  reading: string
}

export interface ElectricalSummary {
  activeCells: number
  nominalVoltage: number
  fullVoltage: number
  cutoffVoltage: number
  capacityAh: number
  energyWh: number
  maxCellPackA: number
  recommendedContA: number
  cRateAtTarget: number
  packWeightKg: number
  energyDensityWhKg: number
  checks: SafetyCheck[]
}

export interface BomLineItem {
  id: string
  label: string
  detail: string
  amountIdr: number
}

export interface QuoteEstimate {
  sellerId: string
  sellerName: string
  totalIdr: number
  pricePerWhIdr: number
  stockQty: number
  neededCells: number
  stockEnough: boolean
  lines: BomLineItem[]
}

export type QuoteStatus =
  | 'quote_submitted'
  | 'negotiating_wa'
  | 'fix_price_ready'
  | 'paid_building'
  | 'qc_testing'
  | 'shipped'
  | 'completed'

export interface QuotePayment {
  billId: string
  status: 'pending' | 'paid' | 'expired'
  amountIdr: number
  qrCode: string
  paymentUrl: string | null
  expiresAt: string
  paidAt: string | null
}

export interface QuoteRecord {
  code: string
  createdAt: string
  updatedAt: string
  status: QuoteStatus
  sellerId: string
  sellerName: string
  sellerWhatsapp: string
  customerName: string
  customerWhatsapp: string
  customerNote: string
  pack: PackConfig
  cellSnapshot: CellSpec
  estimatedTotalIdr: number
  fixAmountIdr: number | null
  shippingIdr: number | null
  dealNote: string | null
  trackingNumber: string | null
  qcProofUrl?: string | null
  qcNote?: string | null
  completedAt?: string | null
  reviewRating?: number | null
  reviewComment?: string | null
  payment: QuotePayment | null
}

export interface ViewState {
  exploded: number
  cameraPreset: 'iso' | 'top' | 'bms'
  showNickel: boolean
  showBms: boolean
  showHolders: boolean
  showWrap: boolean
  show2DMap: boolean
  buildStep: number | null
}

export interface McpToolLogEntry {
  id: string
  timestamp: string
  tool: string
  args: Record<string, unknown>
  summary: string
}
