import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  BODY_BASE_PRIMITIVES,
  MUSCLE_MESH_SPECS,
  type PrimitiveSpec,
} from '@/components/heatmap3d/muscleBody3dLayout'
import {
  normalizeAzimuth,
  parseMuscleMeshName,
  resolveMuscleMaterialStyle,
  resolveRedPulseIntensity,
  resolveTargetAzimuth,
  stepAzimuthTowards,
} from '@/components/heatmap3d/muscleBody3dMapping'
import { DEFAULT_THEME, getBody3dPalette, type ThemeMode } from '@/components/themeTokens'
import type { FatigueLevel, MuscleGroupKey, MuscleViewSide } from '@/services/types'

export interface MuscleRenderState {
  level: FatigueLevel
  hovered: boolean
  selected: boolean
}

export interface MuscleBody3dSceneOptions {
  reducedMotion: boolean
  theme?: ThemeMode
}

interface MuscleMeshRecord {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  muscleKey: MuscleGroupKey
  baseScale: readonly [number, number, number]
  baseEmissiveIntensity: number
  level: FatigueLevel
}

const CAMERA_FOV_DEG = 34
const CAMERA_INITIAL_POS = new THREE.Vector3(0, 1.02, 3.65)
const CONTROLS_TARGET = new THREE.Vector3(0, 0.9, 0)
const POLAR_OFFSET_RAD = (20 * Math.PI) / 180
const DAMPING_EPSILON = 1e-5
const TWEEN_DURATION_MS = 450

function createPrimitiveGeometry(spec: PrimitiveSpec): THREE.BufferGeometry {
  if (spec.kind === 'capsule') {
    return new THREE.CapsuleGeometry(spec.radius, spec.length ?? 0.08, 10, 20)
  }
  return new THREE.SphereGeometry(spec.radius, 24, 18)
}

export class MuscleBody3dScene {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointerNdc = new THREE.Vector2()
  private readonly spherical = new THREE.Spherical()
  private readonly offset = new THREE.Vector3()
  private readonly prevCamPos = new THREE.Vector3()

  private readonly muscleRecords: MuscleMeshRecord[] = []
  private readonly muscleMeshes: THREE.Mesh[] = []
  private readonly geometries = new Set<THREE.BufferGeometry>()
  private readonly materials = new Set<THREE.Material>()

  private readonly reducedMotion: boolean
  private theme: ThemeMode
  private hemiLight: THREE.HemisphereLight | null = null
  private keyLight: THREE.DirectionalLight | null = null
  private fillLight: THREE.DirectionalLight | null = null
  private rimLight: THREE.DirectionalLight | null = null
  private baseMaterial: THREE.MeshStandardMaterial | null = null
  private wireMaterial: THREE.MeshBasicMaterial | null = null
  private pedestalInnerMat: THREE.MeshBasicMaterial | null = null
  private pedestalOuterMat: THREE.MeshBasicMaterial | null = null
  private rafId: number | null = null
  private lastFrameTimestampMs = 0
  private targetAzimuth: number | null = null
  private hasRedMuscle = false
  private isDragging = false
  private isPageHidden = false
  private needsRender = true
  private settleFramesRemaining = 0
  private disposed = false

  private readonly handleControlStart = (): void => {
    this.isDragging = true
    this.targetAzimuth = null
    this.settleFramesRemaining = 24
    this.scheduleFrame()
  }

  private readonly handleControlChange = (): void => {
    this.needsRender = true
    this.settleFramesRemaining = Math.max(this.settleFramesRemaining, 18)
    this.scheduleFrame()
  }

  private readonly handleControlEnd = (): void => {
    this.isDragging = false
    this.settleFramesRemaining = Math.max(this.settleFramesRemaining, 36)
    this.scheduleFrame()
  }

  private readonly handleVisibilityChange = (): void => {
    this.isPageHidden = document.hidden
    if (this.isPageHidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      this.lastFrameTimestampMs = 0
    } else if (this.shouldKeepLooping()) {
      this.scheduleFrame()
    }
  }

  constructor(canvas: HTMLCanvasElement, options: MuscleBody3dSceneOptions) {
    this.reducedMotion = options.reducedMotion
    this.theme = options.theme ?? DEFAULT_THEME
    this.isPageHidden = typeof document !== 'undefined' ? document.hidden : false

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'default',
    })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = getBody3dPalette(this.theme).exposure

    this.scene = new THREE.Scene()

    const initialWidth = Math.max(1, canvas.clientWidth || 420)
    const initialHeight = Math.max(1, canvas.clientHeight || 340)
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, initialWidth / initialHeight, 0.1, 20)
    this.camera.position.copy(CAMERA_INITIAL_POS)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.target.copy(CONTROLS_TARGET)
    this.controls.enablePan = false
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.minDistance = 2.1
    this.controls.maxDistance = 5.6
    this.controls.minPolarAngle = Math.PI / 2 - POLAR_OFFSET_RAD
    this.controls.maxPolarAngle = Math.PI / 2 + POLAR_OFFSET_RAD
    this.controls.update()
    this.prevCamPos.copy(this.camera.position)

    this.controls.addEventListener('start', this.handleControlStart)
    this.controls.addEventListener('change', this.handleControlChange)
    this.controls.addEventListener('end', this.handleControlEnd)

    this.setupLights()
    this.buildPedestal()
    this.buildBaseMannequin()
    this.buildMuscleMeshes()
    this.applyPalette(getBody3dPalette(this.theme))

    this.renderer.setSize(initialWidth, initialHeight, false)

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }

    this.needsRender = true
    this.scheduleFrame()
  }

  private setupLights(): void {
    const p = getBody3dPalette(this.theme)
    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity)
    this.scene.add(this.hemiLight)

    this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyIntensity)
    this.keyLight.position.set(2.4, 3.2, 3.0)
    this.scene.add(this.keyLight)

    this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillIntensity)
    this.fillLight.position.set(-2.5, 1.8, 2.2)
    this.scene.add(this.fillLight)

    // Back indigo rim light for crisp silhouette on rear muscles
    this.rimLight = new THREE.DirectionalLight(p.rimColor, p.rimIntensity)
    this.rimLight.position.set(-1.8, 2.4, -3.2)
    this.scene.add(this.rimLight)
  }

  private buildPedestal(): void {
    const p = getBody3dPalette(this.theme)
    const innerGeo = new THREE.RingGeometry(0.42, 0.432, 64)
    const innerMat = new THREE.MeshBasicMaterial({
      color: p.pedestalInnerColor,
      transparent: true,
      opacity: p.pedestalInnerOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.pedestalInnerMat = innerMat
    this.geometries.add(innerGeo)
    this.materials.add(innerMat)
    const innerRing = new THREE.Mesh(innerGeo, innerMat)
    innerRing.rotation.x = -Math.PI / 2
    innerRing.position.y = 0.002
    this.scene.add(innerRing)

    const outerGeo = new THREE.RingGeometry(0.56, 0.568, 64)
    const outerMat = new THREE.MeshBasicMaterial({
      color: p.pedestalOuterColor,
      transparent: true,
      opacity: p.pedestalOuterOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.pedestalOuterMat = outerMat
    this.geometries.add(outerGeo)
    this.materials.add(outerMat)
    const outerRing = new THREE.Mesh(outerGeo, outerMat)
    outerRing.rotation.x = -Math.PI / 2
    outerRing.position.y = 0.001
    this.scene.add(outerRing)
  }

  private buildBaseMannequin(): void {
    const p = getBody3dPalette(this.theme)
    const baseMaterial = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: p.bodyRoughness,
      metalness: p.bodyMetalness,
    })
    const wireMaterial = new THREE.MeshBasicMaterial({
      color: p.wireColor,
      wireframe: true,
      transparent: true,
      opacity: p.wireOpacity,
      depthWrite: false,
    })
    this.baseMaterial = baseMaterial
    this.wireMaterial = wireMaterial
    this.materials.add(baseMaterial)
    this.materials.add(wireMaterial)

    const group = new THREE.Group()
    group.name = 'body__base'

    for (const spec of BODY_BASE_PRIMITIVES) {
      const geo = createPrimitiveGeometry(spec)
      this.geometries.add(geo)

      const mesh = new THREE.Mesh(geo, baseMaterial)
      mesh.position.set(spec.position[0], spec.position[1], spec.position[2])
      mesh.scale.set(spec.scale[0], spec.scale[1], spec.scale[2])
      mesh.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2])
      group.add(mesh)

      const wire = new THREE.Mesh(geo, wireMaterial)
      wire.position.copy(mesh.position)
      wire.scale.set(spec.scale[0] * 1.005, spec.scale[1] * 1.005, spec.scale[2] * 1.005)
      wire.rotation.copy(mesh.rotation)
      group.add(wire)
    }

    this.scene.add(group)
  }

  private buildMuscleMeshes(): void {
    const group = new THREE.Group()
    group.name = 'body__muscles'

    for (const spec of MUSCLE_MESH_SPECS) {
      const geo = createPrimitiveGeometry(spec)
      const initialStyle = resolveMuscleMaterialStyle('green', { hovered: false, selected: false })
      const mat = new THREE.MeshStandardMaterial({
        color: initialStyle.colorHex,
        emissive: initialStyle.emissiveHex,
        emissiveIntensity: initialStyle.emissiveIntensity,
        transparent: true,
        opacity: initialStyle.opacity,
        roughness: 0.42,
        metalness: 0.16,
      })

      this.geometries.add(geo)
      this.materials.add(mat)

      const mesh = new THREE.Mesh(geo, mat)
      mesh.name = spec.meshName
      mesh.position.set(spec.position[0], spec.position[1], spec.position[2])
      mesh.scale.set(spec.scale[0], spec.scale[1], spec.scale[2])
      mesh.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2])

      group.add(mesh)
      this.muscleMeshes.push(mesh)
      this.muscleRecords.push({
        mesh,
        muscleKey: spec.muscleKey,
        baseScale: spec.scale,
        baseEmissiveIntensity: initialStyle.emissiveIntensity,
        level: 'green',
      })
    }

    this.scene.add(group)
  }

  private applyPalette(p: ReturnType<typeof getBody3dPalette>): void {
    this.renderer.toneMappingExposure = p.exposure
    if (this.hemiLight) {
      this.hemiLight.color.setHex(p.hemiSky)
      this.hemiLight.groundColor.setHex(p.hemiGround)
      this.hemiLight.intensity = p.hemiIntensity
    }
    if (this.keyLight) {
      this.keyLight.color.setHex(p.keyColor)
      this.keyLight.intensity = p.keyIntensity
    }
    if (this.fillLight) {
      this.fillLight.color.setHex(p.fillColor)
      this.fillLight.intensity = p.fillIntensity
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(p.rimColor)
      this.rimLight.intensity = p.rimIntensity
    }
    if (this.baseMaterial) {
      this.baseMaterial.color.setHex(p.bodyColor)
      this.baseMaterial.roughness = p.bodyRoughness
      this.baseMaterial.metalness = p.bodyMetalness
    }
    if (this.wireMaterial) {
      this.wireMaterial.color.setHex(p.wireColor)
      this.wireMaterial.opacity = p.wireOpacity
    }
    if (this.pedestalInnerMat) {
      this.pedestalInnerMat.color.setHex(p.pedestalInnerColor)
      this.pedestalInnerMat.opacity = p.pedestalInnerOpacity
    }
    if (this.pedestalOuterMat) {
      this.pedestalOuterMat.color.setHex(p.pedestalOuterColor)
      this.pedestalOuterMat.opacity = p.pedestalOuterOpacity
    }
  }

  /** Re-lights the scene and re-tints the mannequin for the active theme. */
  public applyTheme(theme: ThemeMode): void {
    if (this.disposed) {
      return
    }
    this.theme = theme
    this.applyPalette(getBody3dPalette(theme))
    this.needsRender = true
    this.scheduleFrame()
  }

  public applyMuscleStates(states: Map<MuscleGroupKey, MuscleRenderState>): void {
    if (this.disposed) {
      return
    }

    let anyRed = false
    for (const record of this.muscleRecords) {
      const state = states.get(record.muscleKey) ?? {
        level: 'green' as FatigueLevel,
        hovered: false,
        selected: false,
      }
      if (state.level === 'red') {
        anyRed = true
      }
      const style = resolveMuscleMaterialStyle(state.level, {
        hovered: state.hovered,
        selected: state.selected,
      })
      record.level = state.level
      record.baseEmissiveIntensity = style.emissiveIntensity

      const mat = record.mesh.material
      mat.color.set(style.colorHex)
      mat.emissive.set(style.emissiveHex)
      mat.emissiveIntensity = style.emissiveIntensity
      mat.opacity = style.opacity

      record.mesh.scale.set(
        record.baseScale[0] * style.scale,
        record.baseScale[1] * style.scale,
        record.baseScale[2] * style.scale,
      )
    }

    this.hasRedMuscle = anyRed
    this.needsRender = true
    this.scheduleFrame()
  }

  public pickMuscle(ndcX: number, ndcY: number): MuscleGroupKey | null {
    if (this.disposed) {
      return null
    }
    this.pointerNdc.set(ndcX, ndcY)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const hits = this.raycaster.intersectObjects(this.muscleMeshes, false)
    const firstHit = hits[0]
    if (!firstHit) {
      return null
    }
    const parsed = parseMuscleMeshName(firstHit.object.name)
    return parsed ? parsed.muscleKey : null
  }

  public focusViewSide(viewSide: MuscleViewSide): void {
    if (this.disposed) {
      return
    }
    const target = resolveTargetAzimuth(viewSide)
    this.offset.copy(this.camera.position).sub(this.controls.target)
    this.spherical.setFromVector3(this.offset)
    const currentAzimuth = normalizeAzimuth(this.spherical.theta)
    const delta = normalizeAzimuth(target - currentAzimuth)

    if (Math.abs(delta) < 1e-3) {
      this.targetAzimuth = null
      return
    }

    if (this.reducedMotion) {
      this.spherical.theta = target
      this.offset.setFromSpherical(this.spherical)
      this.camera.position.copy(this.controls.target).add(this.offset)
      this.controls.update()
      this.targetAzimuth = null
      this.needsRender = true
      this.scheduleFrame()
      return
    }

    this.targetAzimuth = target
    this.lastFrameTimestampMs = 0
    this.scheduleFrame()
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return
    }
    const safeWidth = Math.max(1, Math.round(width))
    const safeHeight = Math.max(1, Math.round(height))
    this.camera.aspect = safeWidth / safeHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(safeWidth, safeHeight, false)
    this.needsRender = true
    this.scheduleFrame()
  }

  public dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }

    this.controls.removeEventListener('start', this.handleControlStart)
    this.controls.removeEventListener('change', this.handleControlChange)
    this.controls.removeEventListener('end', this.handleControlEnd)
    this.controls.dispose()

    for (const geo of this.geometries) {
      geo.dispose()
    }
    this.geometries.clear()

    for (const mat of this.materials) {
      mat.dispose()
    }
    this.materials.clear()

    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }

  private shouldKeepLooping(): boolean {
    if (this.disposed || this.isPageHidden) {
      return false
    }
    return (
      this.needsRender ||
      this.targetAzimuth !== null ||
      this.isDragging ||
      this.settleFramesRemaining > 0 ||
      (this.hasRedMuscle && !this.reducedMotion)
    )
  }

  private scheduleFrame(): void {
    if (this.disposed || this.isPageHidden || this.rafId !== null) {
      return
    }
    this.rafId = requestAnimationFrame(this.tick)
  }

  private readonly tick = (timestampMs: number): void => {
    this.rafId = null
    if (this.disposed || this.isPageHidden) {
      return
    }

    const dtMs =
      this.lastFrameTimestampMs > 0 ? Math.min(64, Math.max(0, timestampMs - this.lastFrameTimestampMs)) : 16
    this.lastFrameTimestampMs = timestampMs

    // Camera azimuth tween toward selected muscle's facing side
    if (this.targetAzimuth !== null && !this.isDragging) {
      this.offset.copy(this.camera.position).sub(this.controls.target)
      this.spherical.setFromVector3(this.offset)
      const nextTheta = stepAzimuthTowards(
        this.spherical.theta,
        this.targetAzimuth,
        dtMs,
        TWEEN_DURATION_MS,
      )
      this.spherical.theta = nextTheta
      this.offset.setFromSpherical(this.spherical)
      this.camera.position.copy(this.controls.target).add(this.offset)
      if (Math.abs(normalizeAzimuth(this.targetAzimuth - nextTheta)) < 1e-3) {
        this.targetAzimuth = null
      }
      this.needsRender = true
    }

    this.prevCamPos.copy(this.camera.position)
    this.controls.update()
    const camDeltaSq = this.camera.position.distanceToSquared(this.prevCamPos)
    if (camDeltaSq > DAMPING_EPSILON * DAMPING_EPSILON) {
      this.needsRender = true
    } else if (!this.isDragging && this.settleFramesRemaining > 0) {
      this.settleFramesRemaining -= 1
    }

    // Subtle breathing glow on red-zone muscles when motion is allowed
    if (this.hasRedMuscle && !this.reducedMotion) {
      for (const record of this.muscleRecords) {
        if (record.level === 'red') {
          record.mesh.material.emissiveIntensity = Math.max(
            0.05,
            resolveRedPulseIntensity(record.baseEmissiveIntensity, timestampMs, false),
          )
        }
      }
      this.needsRender = true
    }

    if (this.needsRender) {
      this.renderer.render(this.scene, this.camera)
      this.needsRender = false
    }

    if (this.shouldKeepLooping()) {
      this.scheduleFrame()
    } else {
      this.lastFrameTimestampMs = 0
    }
  }
}
