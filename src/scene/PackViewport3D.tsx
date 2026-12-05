import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { NICKEL_SPECS } from '../core/catalog'
import type { CellSpec, PackConfig, PackLayoutResult, ViewState } from '../core/types'

interface Props {
  pack: PackConfig
  cell: CellSpec
  layout: PackLayoutResult
  view: ViewState
}

const sleeveTexCache = new Map<string, THREE.CanvasTexture>()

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
    // Polarity + and - marks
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

export function PackViewport3D({ pack, cell, layout, view }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const explodedRef = useRef({ current: view.exploded, target: view.exploded })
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
    bmsBody: THREE.MeshStandardMaterial
    bmsFin: THREE.MeshStandardMaterial
    pcb: THREE.MeshStandardMaterial
    xt: THREE.MeshStandardMaterial
    gold: THREE.MeshStandardMaterial
    wrap: THREE.MeshPhysicalMaterial
  } | null>(null)

  // Mount WebGL2 PBR Studio once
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
      bmsBody: new THREE.MeshStandardMaterial({ color: 0x1f252e, metalness: 0.72, roughness: 0.32 }),
      bmsFin: new THREE.MeshStandardMaterial({ color: 0x2563a8, metalness: 0.78, roughness: 0.25 }),
      pcb: new THREE.MeshStandardMaterial({ color: 0x164a32, roughness: 0.5 }),
      xt: new THREE.MeshStandardMaterial({ color: 0xe8b517, roughness: 0.38 }),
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
      c.targetDist = Math.max(140, Math.min(1100, c.targetDist + e.deltaY * 0.35))
    }

    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointermove', onMove)
    el.addEventListener('wheel', onWheel, { passive: false })

    let raf = 0
    const tick = () => {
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
      groups.bms.position.z = e * 26
      groups.wrap.position.y = e * 56

      camera.position.set(
        c.lookAt.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist,
        c.lookAt.y + Math.sin(c.pitch) * c.dist,
        c.lookAt.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist,
      )
      camera.lookAt(c.lookAt)
      renderer.render(scene, camera)
    }
    tick()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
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

  // Sync camera presets & exploded target smoothly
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
      c.targetYaw = 0.12
      c.targetPitch = 0.24
    }
  }, [view.exploded, view.cameraPreset])

  // Rebuild instanced 3D geometry whenever pack/cell/layout/layers change
  useEffect(() => {
    const groups = groupsRef.current
    const mats = materialsRef.current
    if (!groups || !mats) return

    Object.values(groups).forEach(clearGroup)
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

    // Nickel strips or copper busbars + spot welds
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

    // Finned anodized BMS + curved rainbow balance harness + XT60 gold connector
    if (showBms) {
      const bmsW = Math.min(layout.widthMm * 0.42, 68)
      const bmsH = Math.min(layout.heightMm * 0.68, 52)
      const bmsD = 12
      const bmsZ = (layout.depthMm - 16) / 2 + 11
      const bmsY = layout.heightMm * 0.5

      const body = new THREE.Mesh(new THREE.BoxGeometry(bmsW, bmsH, bmsD), mats.bmsBody)
      body.position.set(0, bmsY, bmsZ)
      body.castShadow = true
      groups.bms.add(body)

      const fin = new THREE.Mesh(new THREE.BoxGeometry(bmsW - 6, bmsH - 12, 2.4), mats.bmsFin)
      fin.position.set(0, bmsY + 2, bmsZ + 6.8)
      groups.bms.add(fin)

      for (let i = -3; i <= 3; i++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(bmsW - 10, 1.5, 1.8), mats.bmsBody)
        rib.position.set(0, bmsY + 2 + i * 5, bmsZ + 8)
        groups.bms.add(rib)
      }

      const pcb = new THREE.Mesh(new THREE.BoxGeometry(bmsW + 2, bmsH + 2, 2), mats.pcb)
      pcb.position.set(0, bmsY, bmsZ - 5)
      groups.bms.add(pcb)

      const wireColors = [0xdc2626, 0xeab308, 0x2563eb, 0x16a34a, 0xf97316, 0x9333ea]
      const stride = Math.max(1, Math.floor(pack.series / 6))
      let wIdx = 0
      const topCells = layout.cells.filter((c) => c.layerIndex === pack.layers - 1)
      for (let si = 0; si < pack.series; si += stride) {
        const pt =
          topCells.find((p) => p.seriesIndex === si && p.parallelIndex === pack.parallel - 1) ||
          topCells.find((p) => p.seriesIndex === si)
        if (!pt) continue
        const xStart = -bmsW * 0.34 + wIdx * 8.5
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xStart, bmsY + bmsH / 2, bmsZ),
          new THREE.Vector3(xStart, layout.heightMm + 8, bmsZ - 6),
          new THREE.Vector3(pt.x, layout.heightMm + 4, pt.z + 10),
          new THREE.Vector3(pt.x, pt.y + h + 5.4, pt.z),
        ])
        const wireMat = new THREE.MeshStandardMaterial({ color: wireColors[wIdx % wireColors.length], roughness: 0.5 })
        groups.bms.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.85, 7, false), wireMat))
        wIdx++
      }

      // Main 10AWG silicone leads + XT60/XT90 yellow connector with gold bullet pins
      const xtScale = pack.connector === 'XT90' ? 1.25 : 1.0
      const xtGroup = new THREE.Group()
      xtGroup.position.set(bmsW / 2 + 28, 14, bmsZ + 10)
      xtGroup.rotation.y = -0.35
      xtGroup.scale.setScalar(xtScale)
      const xtBody = new THREE.Mesh(new THREE.BoxGeometry(15, 15, 8), mats.xt)
      xtBody.castShadow = true
      const pinGeo = new THREE.CylinderGeometry(1.6, 1.6, 4.2, 12)
      pinGeo.rotateZ(Math.PI / 2)
      const p1 = new THREE.Mesh(pinGeo, mats.gold)
      p1.position.set(7.2, 3.4, 0)
      const p2 = new THREE.Mesh(pinGeo, mats.gold)
      p2.position.set(7.2, -3.4, 0)
      xtGroup.add(xtBody, p1, p2)
      groups.bms.add(xtGroup)

      for (const [col, yo, zo] of [
        [0xdc2626, 3.2, 2],
        [0x181b20, -3.2, -2],
      ] as const) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(bmsW / 2 - 2, bmsY - 12 + yo, bmsZ),
          new THREE.Vector3(bmsW / 2 + 12, bmsY - 16 + yo, bmsZ + 7 + zo),
          new THREE.Vector3(bmsW / 2 + 21, 14 + yo * 0.5, bmsZ + 10 + zo * 0.3),
        ])
        groups.bms.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(curve, 14, 2.1, 8, false),
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 }),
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
    cameraRef.current.targetDist = Math.max(240, rad * 2.55)
    cameraRef.current.lookAt.set(0, layout.heightMm * 0.46, 0)
  }, [pack, cell, layout, view.showHolders, view.showNickel, view.showBms, view.showWrap, view.buildStep])

  return <div ref={mountRef} className="gl-canvas-mount" aria-label="Preview 3D Battery Pack PBR" />
}
