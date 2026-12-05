import { useEffect, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { BMS_MODELS, NICKEL_SPECS } from '../core/catalog'
import type { BmsModelId, CellSpec, PackConfig, PackLayoutResult, ViewState } from '../core/types'

interface Props {
  pack: PackConfig
  cell: CellSpec
  layout: PackLayoutResult
  view: ViewState
  exportRef?: MutableRefObject<(() => Promise<Blob>) | null>
}

const sleeveTexCache = new Map<string, THREE.CanvasTexture>()
const bmsLabelCache = new Map<string, THREE.CanvasTexture>()

function getSleeveTexture(cell: CellSpec): THREE.CanvasTexture {
  const key = `${cell.id}:${cell.wrapColor}:${cell.name}:${cell.capacityMah}`
  const cached = sleeveTexCache.get(key)
  if (cached) return cached

  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = cell.wrapColor
    ctx.fillRect(0, 0, 512, 256)
    const grad = ctx.createLinearGradient(0, 0, 512, 0)
    grad.addColorStop(0, 'rgba(0,0,0,0.12)')
    grad.addColorStop(0.5, 'rgba(255,255,255,0.06)')
    grad.addColorStop(1, 'rgba(0,0,0,0.12)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 512, 256)

    ctx.fillStyle = cell.labelColor
    ctx.globalAlpha = 0.9
    ctx.font = 'bold 19px ui-monospace, monospace'
    ctx.fillText(`${cell.brand.toUpperCase()} ${cell.shortName.toUpperCase()}`, 32, 114)
    ctx.font = '600 15px ui-monospace, monospace'
    ctx.globalAlpha = 0.76
    ctx.fillText(
      `${cell.nominalVoltage}V  ${cell.capacityMah}mAh  ${cell.maxContinuousA}A  ${cell.chemistry}`,
      32,
      142,
    )
    ctx.fillRect(32, 42, 16, 4)
    ctx.fillRect(38, 36, 4, 16)
    ctx.fillRect(32, 206, 16, 4)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  sleeveTexCache.set(key, tex)
  return tex
}

function getBmsLabelTexture(modelId: BmsModelId, series: number, amps: number, chemistry: string): THREE.CanvasTexture {
  const key = `${modelId}:${series}:${amps}:${chemistry}`
  const cached = bmsLabelCache.get(key)
  if (cached) return cached

  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const ctx = c.getContext('2d')
  if (ctx) {
    if (modelId === 'daly-red') {
      ctx.fillStyle = '#B81D24'
      ctx.fillRect(0, 0, 512, 256)
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'
      ctx.lineWidth = 6
      ctx.strokeRect(18, 18, 476, 220)
      ctx.fillStyle = '#FFFFFF'
      ctx.font = '900 44px ui-sans-serif, system-ui, sans-serif'
      ctx.fillText('DALY', 42, 92)
      ctx.font = '700 22px ui-monospace, monospace'
      ctx.fillText(`${series}S ${amps}A · ${chemistry}`, 42, 146)
      ctx.fillStyle = 'rgba(255,255,255,0.78)'
      ctx.font = '600 17px ui-monospace, monospace'
      ctx.fillText('WATERPROOF SMART BMS · B− / P−', 42, 194)
    } else if (modelId === 'jk-active') {
      ctx.fillStyle = '#181C22'
      ctx.fillRect(0, 0, 512, 256)
      ctx.fillStyle = '#F59E0B'
      ctx.fillRect(0, 0, 512, 16)
      ctx.fillStyle = '#F3F4F6'
      ctx.font = '900 38px ui-sans-serif, system-ui, sans-serif'
      ctx.fillText('JK-BMS ACTIVE', 34, 86)
      ctx.fillStyle = '#38BDF8'
      ctx.font = '700 24px ui-monospace, monospace'
      ctx.fillText(`${series}S · ${amps}A · 1A BALANCER`, 34, 140)
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '600 16px ui-monospace, monospace'
      ctx.fillText(`BT · UART · RS485 · ${chemistry}`, 34, 196)
    } else if (modelId === 'jbd-smart') {
      ctx.fillStyle = '#1D5EA8'
      ctx.fillRect(0, 0, 512, 256)
      ctx.fillStyle = 'rgba(255,255,255,0.12)'
      for (let y = 26; y < 236; y += 30) ctx.fillRect(24, y, 464, 6)
      ctx.fillStyle = '#FFFFFF'
      ctx.font = '900 40px ui-sans-serif, system-ui, sans-serif'
      ctx.fillText('JBD SMART', 36, 92)
      ctx.font = '700 24px ui-monospace, monospace'
      ctx.fillText(`${series}S ${amps}A · ${chemistry}`, 36, 146)
      ctx.fillStyle = '#DCEBFF'
      ctx.font = '600 17px ui-monospace, monospace'
      ctx.fillText('BT APP · NTC TEMP · COMMON PORT', 36, 196)
    } else {
      ctx.fillStyle = '#145A32'
      ctx.fillRect(0, 0, 512, 256)
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'
      ctx.lineWidth = 3
      ctx.strokeRect(14, 14, 484, 228)
      ctx.fillStyle = '#E8F8EE'
      ctx.font = '700 26px ui-monospace, monospace'
      ctx.fillText(`BMS-${series}S-${amps}A REV2`, 32, 74)
      ctx.font = '600 18px ui-monospace, monospace'
      ctx.fillText('B−   C−   P−   NTC', 32, 212)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  bmsLabelCache.set(key, tex)
  return tex
}

function makeBrushedTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#9298a0'
    ctx.fillRect(0, 0, 256, 64)
    for (let y = 0; y < 64; y++) {
      const v = 136 + ((y * 37) % 44)
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`
      ctx.fillRect(0, y, 256, 1)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

function clearGroup(g: THREE.Group): void {
  while (g.children.length > 0) {
    const ch = g.children.pop()
    if (!ch) continue
    ch.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose()
    })
  }
}

export function PackViewport3D({ pack, cell, layout, view, exportRef }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<THREE.Group | null>(null)
  const explodedRef = useRef({ current: view.exploded, target: view.exploded })
  const ledMatRef = useRef<THREE.MeshStandardMaterial | null>(null)
  const bmsMountRef = useRef(pack.bmsMount ?? 'front')
  bmsMountRef.current = pack.bmsMount ?? 'front'

  const cameraRef = useRef({
    yaw: 0.54,
    pitch: 0.48,
    dist: 420,
    targetYaw: 0.54,
    targetPitch: 0.48,
    targetDist: 420,
    lookAt: new THREE.Vector3(0, 34, 0),
  })
  const groupsRef = useRef<{
    botHold: THREE.Group
    botNi: THREE.Group
    cells: THREE.Group
    rings: THREE.Group
    topHold: THREE.Group
    topNi: THREE.Group
    bms: THREE.Group
    wrap: THREE.Group
  } | null>(null)
  const materialsRef = useRef<{
    nickel: THREE.MeshStandardMaterial
    copper: THREE.MeshStandardMaterial
    weld: THREE.MeshStandardMaterial
    cap: THREE.MeshStandardMaterial
    ring: THREE.MeshStandardMaterial
    holder: THREE.MeshStandardMaterial
    bmsDark: THREE.MeshStandardMaterial
    bmsRed: THREE.MeshStandardMaterial
    bmsBlue: THREE.MeshStandardMaterial
    pcb: THREE.MeshStandardMaterial
    chip: THREE.MeshStandardMaterial
    jst: THREE.MeshStandardMaterial
    xt: THREE.MeshStandardMaterial
    anderson: THREE.MeshStandardMaterial
    gold: THREE.MeshStandardMaterial
    wrap: THREE.MeshPhysicalMaterial
  } | null>(null)

  useEffect(() => {
    const el = mountRef.current
    if (!el) return

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.88

    const camera = new THREE.PerspectiveCamera(32, 1, 1, 3200)

    const keyLight = new THREE.DirectionalLight(0xfff6ea, 2.3)
    keyLight.position.set(220, 340, 220)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    Object.assign(keyLight.shadow.camera, { near: 60, far: 1100, left: -260, right: 260, top: 260, bottom: -260 })
    keyLight.shadow.bias = -0.0005
    scene.add(keyLight)

    const fill = new THREE.DirectionalLight(0xcfe0ff, 0.95)
    fill.position.set(-220, 150, 110)
    scene.add(fill)

    const rim = new THREE.DirectionalLight(0xffeedd, 1.05)
    rim.position.set(-70, 180, -250)
    scene.add(rim)

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: 0.36 }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    const grid = new THREE.GridHelper(640, 32, 0x4b5563, 0x2b313c)
    grid.position.y = 0.1
    if (Array.isArray(grid.material)) {
      grid.material.forEach((m) => {
        m.opacity = 0.24
        m.transparent = true
      })
    } else {
      grid.material.opacity = 0.24
      grid.material.transparent = true
    }
    scene.add(grid)

    const root = new THREE.Group()
    root.name = 'LiosRakitBatteryPack'
    rootRef.current = root
    scene.add(root)
    const groups = {
      botHold: new THREE.Group(),
      botNi: new THREE.Group(),
      cells: new THREE.Group(),
      rings: new THREE.Group(),
      topHold: new THREE.Group(),
      topNi: new THREE.Group(),
      bms: new THREE.Group(),
      wrap: new THREE.Group(),
    }
    root.add(
      groups.botHold,
      groups.botNi,
      groups.cells,
      groups.rings,
      groups.topHold,
      groups.topNi,
      groups.bms,
      groups.wrap,
    )
    groupsRef.current = groups

    const brushed = makeBrushedTexture()
    materialsRef.current = {
      nickel: new THREE.MeshStandardMaterial({ color: 0xdce2ea, metalness: 0.92, roughness: 0.23, roughnessMap: brushed }),
      copper: new THREE.MeshStandardMaterial({ color: 0xd98448, metalness: 0.9, roughness: 0.26, roughnessMap: brushed }),
      weld: new THREE.MeshStandardMaterial({ color: 0x3b4048, metalness: 0.85, roughness: 0.45 }),
      cap: new THREE.MeshStandardMaterial({ color: 0xe6ebf2, metalness: 0.95, roughness: 0.16 }),
      ring: new THREE.MeshStandardMaterial({ color: 0x3ea04d, roughness: 0.75 }),
      holder: new THREE.MeshStandardMaterial({ color: 0x1a1d23, roughness: 0.62 }),
      bmsDark: new THREE.MeshStandardMaterial({ color: 0x1c2028, metalness: 0.78, roughness: 0.28 }),
      bmsRed: new THREE.MeshStandardMaterial({ color: 0xc22229, metalness: 0.76, roughness: 0.25 }),
      bmsBlue: new THREE.MeshStandardMaterial({ color: 0x2060ab, metalness: 0.78, roughness: 0.24 }),
      pcb: new THREE.MeshStandardMaterial({ color: 0x145333, roughness: 0.48, metalness: 0.12 }),
      chip: new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.4, metalness: 0.2 }),
      jst: new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.55 }),
      xt: new THREE.MeshStandardMaterial({ color: 0xe8b517, roughness: 0.36 }),
      anderson: new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.42 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xf4c430, metalness: 0.94, roughness: 0.18 }),
      wrap: new THREE.MeshPhysicalMaterial({
        color: 0x2563eb,
        roughness: 0.16,
        transmission: 0.52,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    }

    const resize = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    let dragging = false
    let lx = 0
    let ly = 0
    const onDown = (e: PointerEvent) => {
      dragging = true
      lx = e.clientX
      ly = e.clientY
    }
    const onUp = () => {
      dragging = false
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging) return
      const c = cameraRef.current
      c.targetYaw -= (e.clientX - lx) * 0.008
      c.targetPitch = Math.max(0.14, Math.min(1.42, c.targetPitch + (e.clientY - ly) * 0.007))
      lx = e.clientX
      ly = e.clientY
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = cameraRef.current
      c.targetDist = Math.max(140, Math.min(1150, c.targetDist + e.deltaY * 0.35))
    }

    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointermove', onMove)
    el.addEventListener('wheel', onWheel, { passive: false })

    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const c = cameraRef.current
      c.yaw += (c.targetYaw - c.yaw) * 0.14
      c.pitch += (c.targetPitch - c.pitch) * 0.14
      c.dist += (c.targetDist - c.dist) * 0.14
      const exp = explodedRef.current
      exp.current += (exp.target - exp.current) * 0.14

      const e = exp.current
      groups.botNi.position.y = -e * 24
      groups.botHold.position.y = -e * 12
      groups.rings.position.y = e * 14
      groups.topHold.position.y = e * 22
      groups.topNi.position.y = e * 38
      groups.wrap.position.y = e * 56

      // Explode BMS outward along its mount axis
      const mount = bmsMountRef.current
      groups.bms.position.set(
        mount === 'side' ? e * 32 : 0,
        mount === 'top' ? e * 48 : 0,
        mount === 'front' ? e * 30 : 0,
      )

      // Gentle realtime heartbeat pulse on BMS status LED
      if (ledMatRef.current) {
        const pulse = 0.65 + 0.55 * Math.sin((now - t0) / 380)
        ledMatRef.current.emissiveIntensity = pulse
      }

      camera.position.set(
        c.lookAt.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist,
        c.lookAt.y + Math.sin(c.pitch) * c.dist,
        c.lookAt.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist,
      )
      camera.lookAt(c.lookAt)
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      rootRef.current = null
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointermove', onMove)
      el.removeEventListener('wheel', onWheel)
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement)
    }
  }, [])

  useEffect(() => {
    explodedRef.current.target = view.exploded
    const c = cameraRef.current
    if (view.cameraPreset === 'iso') {
      c.targetYaw = 0.54
      c.targetPitch = 0.48
    } else if (view.cameraPreset === 'top') {
      c.targetYaw = 0.02
      c.targetPitch = 1.4
    } else {
      const mount = pack.bmsMount ?? 'front'
      if (mount === 'side') {
        c.targetYaw = 1.38
        c.targetPitch = 0.34
      } else if (mount === 'top') {
        c.targetYaw = 0.25
        c.targetPitch = 1.05
      } else {
        c.targetYaw = 0.14
        c.targetPitch = 0.26
      }
    }
  }, [view.exploded, view.cameraPreset, pack.bmsMount])

  useEffect(() => {
    const groups = groupsRef.current
    const mats = materialsRef.current
    if (!groups || !mats) return

    Object.values(groups).forEach(clearGroup)
    ledMatRef.current = null
    if (layout.cells.length === 0) return

    const isPrismatic = cell.formFactor === 'prismatic' || cell.formFactor === 'pouch'
    const r = cell.diameterMm / 2
    const h = cell.heightMm
    const step = view.buildStep

    const showHolders = view.showHolders && pack.useHolders && !isPrismatic
    const showRings = !isPrismatic && (step === null || step >= 2)
    const showBotNi = view.showNickel && (step === null || step >= 3)
    const showTopNi = view.showNickel && (step === null || step >= 4)
    const showBms = view.showBms && pack.includeBms && (step === null || step >= 5)
    const showWrap = (view.showWrap || pack.showWrap) && (step === null || step >= 6)

    const sleeveMat = new THREE.MeshStandardMaterial({
      map: getSleeveTexture(cell),
      roughness: 0.34,
      metalness: 0.08,
    })

    const bodyGeo = isPrismatic
      ? new THREE.BoxGeometry(cell.thicknessMm, h - 2, cell.diameterMm)
      : new THREE.CylinderGeometry(r, r, h - 1.4, 24)
    const bodyInst = new THREE.InstancedMesh(bodyGeo, sleeveMat, layout.cells.length)
    bodyInst.castShadow = true
    bodyInst.receiveShadow = true

    const capGeo = isPrismatic
      ? new THREE.CylinderGeometry(3.2, 3.2, 5.5, 16)
      : new THREE.CylinderGeometry(r * 0.46, r * 0.5, 1.8, 18)
    const capInst = new THREE.InstancedMesh(capGeo, mats.cap, layout.cells.length)

    const ringGeo = new THREE.RingGeometry(r * 0.56, r * 0.96, 22)
    ringGeo.rotateX(-Math.PI / 2)
    const ringInst = new THREE.InstancedMesh(ringGeo, mats.ring, layout.cells.length)

    const pitchX = cell.diameterMm + 1.8
    const pitchZ = pack.layout === 'hex' ? pitchX * 0.866 : pitchX
    const holderGeo = new THREE.BoxGeometry(pitchX + 0.5, 7.2, pitchZ + 0.5)
    const holdTop = new THREE.InstancedMesh(holderGeo, mats.holder, layout.cells.length)
    const holdBot = new THREE.InstancedMesh(holderGeo, mats.holder, layout.cells.length)
    holdBot.castShadow = true

    const dummy = new THREE.Object3D()
    layout.cells.forEach((pt, i) => {
      const baseY = pt.y
      dummy.position.set(pt.x, baseY + h / 2 + 4, pt.z)
      dummy.rotation.set(0, isPrismatic ? 0 : -0.5, !isPrismatic && pt.flipped ? Math.PI : 0)
      dummy.updateMatrix()
      bodyInst.setMatrixAt(i, dummy.matrix)

      dummy.rotation.set(0, 0, 0)
      dummy.position.set(pt.x, baseY + (!isPrismatic && pt.flipped ? 4.2 : h + 4.1), pt.z)
      dummy.updateMatrix()
      capInst.setMatrixAt(i, dummy.matrix)

      if (showRings) {
        dummy.position.set(pt.x, baseY + (pt.flipped ? 3.85 : h + 4.25), pt.z)
        dummy.rotation.set(pt.flipped ? Math.PI : 0, 0, 0)
        dummy.updateMatrix()
        ringInst.setMatrixAt(i, dummy.matrix)
      }
      if (showHolders) {
        dummy.rotation.set(0, 0, 0)
        dummy.position.set(pt.x, baseY + 8.2, pt.z)
        dummy.updateMatrix()
        holdBot.setMatrixAt(i, dummy.matrix)
        dummy.position.set(pt.x, baseY + h - 1.2, pt.z)
        dummy.updateMatrix()
        holdTop.setMatrixAt(i, dummy.matrix)
      }
    })

    groups.cells.add(bodyInst, capInst)
    if (showRings) groups.rings.add(ringInst)
    if (showHolders) {
      groups.botHold.add(holdBot)
      groups.topHold.add(holdTop)
    }

    // Nickel strips / copper busbars + spot welds
    const niSpec = NICKEL_SPECS[pack.nickelSpecId]
    const stripMat = isPrismatic || niSpec.copperBacked ? mats.copper : mats.nickel
    const stripThick = isPrismatic ? 2.4 : niSpec.layers === 2 ? 1.2 : 0.65
    const stripW = isPrismatic ? 14 : Math.min(cell.diameterMm * 0.46, niSpec.widthMm)

    for (const seg of layout.nickelSegments) {
      if (seg.side === 'top' && !showTopNi) continue
      if (seg.side === 'bottom' && !showBotNi) continue
      const dx = seg.x2 - seg.x1
      const dz = seg.z2 - seg.z1
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(seg.lengthMm, stripThick, stripW), stripMat)
      mesh.position.set((seg.x1 + seg.x2) / 2, seg.y, (seg.z1 + seg.z2) / 2)
      mesh.rotation.y = -Math.atan2(dz, dx)
      mesh.castShadow = true
      if (seg.side === 'top') groups.topNi.add(mesh)
      else groups.botNi.add(mesh)
    }

    if (showTopNi && !isPrismatic) {
      const topLayerCells = layout.cells.filter((c) => c.layerIndex === pack.layers - 1)
      const weldGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.35, 10)
      const weldInst = new THREE.InstancedMesh(weldGeo, mats.weld, topLayerCells.length * 2)
      let wi = 0
      for (const pt of topLayerCells) {
        for (const ox of [-2.2, 2.2]) {
          dummy.position.set(pt.x + ox, pt.y + h + 5.1 + stripThick * 0.55, pt.z)
          dummy.rotation.set(0, 0, 0)
          dummy.updateMatrix()
          weldInst.setMatrixAt(wi++, dummy.matrix)
        }
      }
      groups.topNi.add(weldInst)
    }

    // --- REALTIME DYNAMIC 3D BMS ARCHITECTURE ---
    if (showBms) {
      const modelId: BmsModelId = pack.bmsModel ?? 'jbd-smart'
      const mount = pack.bmsMount ?? 'front'
      const spec = BMS_MODELS[modelId] ?? BMS_MODELS['jbd-smart']

      // Physical dimensions scale dynamically with Series count & Amp rating
      const ampRatio = Math.max(0.75, Math.min(1.55, pack.bmsAmps / 45))
      const seriesRatio = Math.max(0.8, Math.min(1.35, pack.series / 12))
      const bmsW = Math.min(Math.max(46, spec.baseWidthMm * ampRatio * 0.88 + pack.series * 1.1), Math.max(66, layout.widthMm * 0.72))
      const bmsH = Math.min(Math.max(32, spec.baseHeightMm * (0.85 + seriesRatio * 0.14)), Math.max(44, layout.heightMm * 0.78))
      const bmsD = spec.depthMm * (0.9 + ampRatio * 0.12)

      // Build BMS unit in local coordinates (+Z faces outward, +Y is up)
      const bmsUnit = new THREE.Group()
      const labelTex = getBmsLabelTexture(modelId, pack.series, pack.bmsAmps, cell.chemistry)
      const labelMat = new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.36, metalness: 0.25 })

      if (modelId === 'daly-red') {
        // Iconic red anodized aluminum waterproof shell with black epoxy potted back & bevel
        const shell = new THREE.Mesh(new THREE.BoxGeometry(bmsW, bmsH, bmsD), mats.bmsRed)
        shell.castShadow = true
        const epoxyBack = new THREE.Mesh(new THREE.BoxGeometry(bmsW - 2, bmsH - 2, 2.4), mats.bmsDark)
        epoxyBack.position.set(0, 0, -bmsD / 2 - 0.6)
        const facePlate = new THREE.Mesh(new THREE.PlaneGeometry(bmsW - 5, bmsH - 5), labelMat)
        facePlate.position.set(0, 0, bmsD / 2 + 0.15)
        // Side heatsink grooves
        for (let i = -2; i <= 2; i++) {
          const groove = new THREE.Mesh(new THREE.BoxGeometry(bmsW + 0.6, 1.4, 2.2), mats.bmsDark)
          groove.position.set(0, i * (bmsH * 0.15), bmsD * 0.15)
          bmsUnit.add(groove)
        }
        bmsUnit.add(shell, epoxyBack, facePlate)
      } else if (modelId === 'jk-active') {
        // Dark metallic extruded aluminum finned chassis + amber accent + capacitor bar + active LED
        const body = new THREE.Mesh(new THREE.BoxGeometry(bmsW, bmsH, bmsD), mats.bmsDark)
        body.castShadow = true
        const facePlate = new THREE.Mesh(new THREE.PlaneGeometry(bmsW - 8, bmsH - 12), labelMat)
        facePlate.position.set(0, 0, bmsD / 2 + 0.2)
        // Vertical extruded cooling fins on top/bottom rims
        const finCount = Math.max(6, Math.round(bmsW / 7))
        for (let i = 0; i < finCount; i++) {
          const fx = -bmsW / 2 + 4 + (i / (finCount - 1)) * (bmsW - 8)
          const fin = new THREE.Mesh(new THREE.BoxGeometry(1.6, bmsH + 1.4, 2.2), mats.bmsDark)
          fin.position.set(fx, 0, bmsD / 2 - 1.2)
          bmsUnit.add(fin)
        }
        // Tactile power button on right edge
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 2.5, 12), mats.bmsRed)
        btn.rotation.x = Math.PI / 2
        btn.position.set(bmsW / 2 - 7, -bmsH / 2 + 7, bmsD / 2 + 0.8)
        bmsUnit.add(body, facePlate, btn)
      } else if (modelId === 'basic-pcb') {
        // Bare emerald green PCB with real rows of black SMD MOSFETs scaling with bmsAmps
        const board = new THREE.Mesh(new THREE.BoxGeometry(bmsW, bmsH, bmsD), mats.pcb)
        board.castShadow = true
        const mosfetCols = Math.max(3, Math.min(10, Math.round(pack.bmsAmps / 10)))
        for (let i = 0; i < mosfetCols; i++) {
          const mx = -bmsW * 0.36 + (i / Math.max(1, mosfetCols - 1)) * (bmsW * 0.72)
          for (const my of [-bmsH * 0.16, bmsH * 0.18]) {
            const mos = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.4, 1.8), mats.chip)
            mos.position.set(mx, my, bmsD / 2 + 0.9)
            bmsUnit.add(mos)
          }
        }
        // Copper solder pads B- and P-
        for (const px of [-bmsW * 0.28, bmsW * 0.28]) {
          const pad = new THREE.Mesh(new THREE.BoxGeometry(7.5, 5.5, 0.8), mats.copper)
          pad.position.set(px, -bmsH * 0.34, bmsD / 2 + 0.4)
          bmsUnit.add(pad)
        }
        bmsUnit.add(board)
      } else {
        // JBD Smart BMS: dark frame + green PCB backing + blue anodized finned aluminum heatsink + BT dongle
        const pcb = new THREE.Mesh(new THREE.BoxGeometry(bmsW + 3, bmsH + 2, 2.0), mats.pcb)
        pcb.position.set(0, 0, -bmsD / 2 + 1)
        const housing = new THREE.Mesh(new THREE.BoxGeometry(bmsW, bmsH, bmsD - 2), mats.bmsDark)
        housing.castShadow = true
        const bluePlate = new THREE.Mesh(new THREE.BoxGeometry(bmsW - 5, bmsH - 9, 2.4), mats.bmsBlue)
        bluePlate.position.set(0, 1, bmsD / 2 - 0.5)
        const facePlate = new THREE.Mesh(new THREE.PlaneGeometry(bmsW - 8, bmsH - 12), labelMat)
        facePlate.position.set(0, 1, bmsD / 2 + 0.85)
        bmsUnit.add(pcb, housing, bluePlate, facePlate)
      }

      // Live pulsing status LED (emerald green)
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      })
      ledMatRef.current = ledMat
      const led = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 10), ledMat)
      led.position.set(-bmsW / 2 + 6, bmsH / 2 - 5, bmsD / 2 + 0.8)
      bmsUnit.add(led)

      // Exact JST-XH Balance Socket sized dynamically to (Series + 1) pins!
      const pinCount = pack.series + 1
      const jstW = Math.min(bmsW * 0.84, Math.max(16, pinCount * 2.55))
      const jst = new THREE.Mesh(new THREE.BoxGeometry(jstW, 5.2, 5.8), mats.jst)
      jst.position.set(0, bmsH / 2 + 1.8, 0)
      bmsUnit.add(jst)

      // Position & orient the BMS assembly according to bmsMount ('front' | 'top' | 'side')
      const bodyDepth = Math.max(20, layout.depthMm - 16)
      if (mount === 'top') {
        bmsUnit.rotation.x = -Math.PI / 2
        bmsUnit.position.set(0, layout.heightMm + bmsD / 2 + 7, 0)
      } else if (mount === 'side') {
        bmsUnit.rotation.y = Math.PI / 2
        bmsUnit.position.set(layout.widthMm / 2 + bmsD / 2 + 5, layout.heightMm * 0.5, 0)
      } else {
        bmsUnit.position.set(0, layout.heightMm * 0.5, bodyDepth / 2 + bmsD / 2 + 5)
      }
      groups.bms.add(bmsUnit)

      // Bluetooth dongle module on JBD Smart BMS
      if (spec.smartBluetooth && modelId === 'jbd-smart') {
        const btPos = new THREE.Vector3(-bmsW / 2 - 11, bmsH * 0.2, 0).applyMatrix4(
          new THREE.Matrix4().compose(bmsUnit.position, bmsUnit.quaternion, new THREE.Vector3(1, 1, 1)),
        )
        const dongle = new THREE.Mesh(new THREE.BoxGeometry(10, 18, 4.5), mats.bmsDark)
        dongle.position.copy(btPos)
        dongle.castShadow = true
        groups.bms.add(dongle)
      }

      // Compute world transform matrix of the BMS unit for exact wire routing
      bmsUnit.updateMatrix()
      const bmsMatWorld = bmsUnit.matrix.clone()
      const toWorld = (v: THREE.Vector3) => v.clone().applyMatrix4(bmsMatWorld)

      // Route ALL (Series + 1) real balance leads: B− (black) + B1..Bn (colored) directly to every series column!
      const topCells = layout.cells.filter((c) => c.layerIndex === pack.layers - 1)
      const wirePalette = [0x14171d, 0xdc2626, 0xeab308, 0x2563eb, 0x16a34a, 0xf97316, 0x9333ea, 0x06b6d4]
      for (let wi = 0; wi < pinCount; wi++) {
        const si = Math.min(pack.series - 1, wi === 0 ? 0 : wi - 1)
        const pt =
          topCells.find((p) => p.seriesIndex === si && p.parallelIndex === pack.parallel - 1) ||
          topCells.find((p) => p.seriesIndex === si)
        if (!pt) continue

        const frac = pinCount > 1 ? wi / (pinCount - 1) - 0.5 : 0
        const start = toWorld(new THREE.Vector3(frac * (jstW - 2.4), bmsH / 2 + 4.4, 0))
        const endX = wi === 0 ? pt.x - cell.diameterMm * 0.22 : pt.x
        const end = new THREE.Vector3(endX, pt.y + h + 5.4, pt.z)
        const mid1 = start.clone().add(new THREE.Vector3(0, mount === 'top' ? 9 : 11, mount === 'front' ? -5 : 0))
        const mid2 = new THREE.Vector3(end.x, Math.max(start.y, end.y) + 6 + (wi % 3) * 1.4, end.z + (mount === 'front' ? 8 : 0))
        const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end])
        const col = wi === 0 ? wirePalette[0] : wirePalette[1 + ((wi - 1) % (wirePalette.length - 1))]
        groups.bms.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(curve, 14, 0.72, 6, false),
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.48 }),
          ),
        )
      }

      // Main heavy silicone output cables (gauge scales live with bmsAmps!) + accurate Connector model
      const wireRadius = pack.bmsAmps >= 80 ? 3.0 : pack.bmsAmps >= 45 ? 2.35 : 1.75
      const outOriginPos = toWorld(new THREE.Vector3(bmsW / 2 - 2, -bmsH * 0.24, 0))
      const xtOffset =
        mount === 'side'
          ? new THREE.Vector3(24, -14, 24)
          : mount === 'top'
            ? new THREE.Vector3(bmsW * 0.4 + 26, -12, 18)
            : new THREE.Vector3(30, -14, 14)
      const connPos = outOriginPos.clone().add(xtOffset)
      connPos.y = Math.max(12, connPos.y)

      const connGroup = new THREE.Group()
      connGroup.position.copy(connPos)
      connGroup.rotation.y = -0.35

      if (pack.connector === 'Anderson50') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(24, 15, 22), mats.anderson)
        body.castShadow = true
        const tongue = new THREE.Mesh(new THREE.BoxGeometry(8, 11, 18), mats.bmsDark)
        tongue.position.set(13, 0, 0)
        connGroup.add(body, tongue)
      } else if (pack.connector === 'DC5521') {
        const plug = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 18, 16), mats.bmsDark)
        plug.rotation.z = Math.PI / 2
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 9, 14), mats.cap)
        tip.rotation.z = Math.PI / 2
        tip.position.set(12, 0, 0)
        connGroup.add(plug, tip)
      } else {
        // XT60 / XT90 yellow housing + dual gold bullet pins
        const sc = pack.connector === 'XT90' ? 1.28 : 1.0
        connGroup.scale.setScalar(sc)
        const xtBody = new THREE.Mesh(new THREE.BoxGeometry(15.5, 15.2, 8.2), mats.xt)
        xtBody.castShadow = true
        const pinGeo = new THREE.CylinderGeometry(1.65, 1.65, 4.4, 12)
        pinGeo.rotateZ(Math.PI / 2)
        const p1 = new THREE.Mesh(pinGeo, mats.gold)
        p1.position.set(7.4, 3.5, 0)
        const p2 = new THREE.Mesh(pinGeo, mats.gold)
        p2.position.set(7.4, -3.5, 0)
        connGroup.add(xtBody, p1, p2)
      }
      groups.bms.add(connGroup)

      for (const [col, yo, zo] of [
        [0xdc2626, 3.4, 2.2],
        [0x16191f, -3.4, -2.2],
      ] as const) {
        const pStart = toWorld(new THREE.Vector3(bmsW / 2 - 2, -bmsH * 0.24 + yo, 0))
        const pEnd = connPos.clone().add(new THREE.Vector3(-7, yo * 0.65, zo * 0.35))
        const pMid = pStart.clone().lerp(pEnd, 0.5).add(new THREE.Vector3(4, -5, zo * 1.4))
        const curve = new THREE.CatmullRomCurve3([pStart, pMid, pEnd])
        groups.bms.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(curve, 16, wireRadius, 8, false),
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.44 }),
          ),
        )
      }
    }

    if (showWrap) {
      mats.wrap.color.set(pack.wrapColor || '#2563eb')
      const wm = new THREE.Mesh(
        new THREE.BoxGeometry(layout.widthMm + 2, layout.heightMm + 2, Math.max(20, layout.depthMm - 14)),
        mats.wrap,
      )
      wm.position.set(0, layout.heightMm / 2 + 2, 0)
      groups.wrap.add(wm)
    }

    const rad = Math.hypot(layout.widthMm, layout.depthMm, layout.heightMm) * 0.52
    cameraRef.current.targetDist = Math.max(245, rad * 2.58)
    cameraRef.current.lookAt.set(0, layout.heightMm * 0.46, 0)
  }, [pack, cell, layout, view.showHolders, view.showNickel, view.showBms, view.showWrap, view.buildStep])

  useEffect(() => {
    if (!exportRef) return
    exportRef.current = () =>
      new Promise<Blob>((resolve, reject) => {
        const root = rootRef.current
        if (!root) {
          reject(new Error('Scene 3D belum siap.'))
          return
        }
        const exporter = new GLTFExporter()
        exporter.parse(
          root,
          (result) => {
            if (result instanceof ArrayBuffer) {
              resolve(new Blob([result], { type: 'model/gltf-binary' }))
            } else {
              resolve(new Blob([JSON.stringify(result)], { type: 'model/gltf+json' }))
            }
          },
          (err) => reject(err),
          { binary: true },
        )
      })
    return () => {
      exportRef.current = null
    }
  }, [exportRef])

  return <div ref={mountRef} className="gl-canvas-mount" aria-label="Preview 3D Battery Pack PBR" />
}
