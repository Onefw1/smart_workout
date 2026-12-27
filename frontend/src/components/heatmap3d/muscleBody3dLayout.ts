import type { MuscleGroupKey } from '@/services/types'

export type PrimitiveKind = 'capsule' | 'sphere'
export type MuscleMeshSide = 'L' | 'R' | 'C'

export interface PrimitiveSpec {
  kind: PrimitiveKind
  position: readonly [number, number, number]
  scale: readonly [number, number, number]
  rotation: readonly [number, number, number]
  radius: number
  length?: number
}

export interface MuscleMeshSpec extends PrimitiveSpec {
  meshName: string
  muscleKey: MuscleGroupKey
  side: MuscleMeshSide
}

/**
 * 程序化低多边形「科技人偶」底模几何体布局
 * 坐标系：Y 轴向上，人体面朝 +Z，身高约 1.80，脚底在 y = 0，x = 0 为左右对称轴
 */
export const BODY_BASE_PRIMITIVES: readonly PrimitiveSpec[] = [
  // Head & Neck
  {
    kind: 'sphere',
    position: [0, 1.66, 0.005],
    scale: [0.88, 1.08, 0.96],
    rotation: [0, 0, 0],
    radius: 0.105,
  },
  {
    kind: 'capsule',
    position: [0, 1.5, 0],
    scale: [1, 1, 0.92],
    rotation: [0, 0, 0],
    radius: 0.052,
    length: 0.09,
  },
  // Torso (Upper Ribcage, Mid Waist, Pelvis, Clavicle Bridge)
  {
    kind: 'capsule',
    position: [0, 1.26, 0],
    scale: [1.46, 1, 0.84],
    rotation: [0, 0, 0],
    radius: 0.115,
    length: 0.21,
  },
  {
    kind: 'capsule',
    position: [0, 1.08, 0],
    scale: [1.32, 1, 0.8],
    rotation: [0, 0, 0],
    radius: 0.1,
    length: 0.17,
  },
  {
    kind: 'capsule',
    position: [0, 0.9, 0],
    scale: [1.44, 0.85, 0.88],
    rotation: [0, 0, 0],
    radius: 0.105,
    length: 0.12,
  },
  {
    kind: 'capsule',
    position: [0, 1.4, -0.005],
    scale: [1, 1, 1.05],
    rotation: [0, 0, Math.PI / 2],
    radius: 0.058,
    length: 0.3,
  },
  // Shoulders (Left / Right)
  {
    kind: 'sphere',
    position: [-0.215, 1.385, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.062,
  },
  {
    kind: 'sphere',
    position: [0.215, 1.385, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.062,
  },
  // Upper Arms (Left / Right)
  {
    kind: 'capsule',
    position: [-0.238, 1.24, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, -0.16],
    radius: 0.044,
    length: 0.21,
  },
  {
    kind: 'capsule',
    position: [0.238, 1.24, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, 0.16],
    radius: 0.044,
    length: 0.21,
  },
  // Elbows (Left / Right)
  {
    kind: 'sphere',
    position: [-0.262, 1.093, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.04,
  },
  {
    kind: 'sphere',
    position: [0.262, 1.093, -0.005],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.04,
  },
  // Forearms (Left / Right)
  {
    kind: 'capsule',
    position: [-0.278, 0.96, 0.015],
    scale: [1, 1, 1],
    rotation: [-0.14, 0, -0.1],
    radius: 0.036,
    length: 0.19,
  },
  {
    kind: 'capsule',
    position: [0.278, 0.96, 0.015],
    scale: [1, 1, 1],
    rotation: [-0.14, 0, 0.1],
    radius: 0.036,
    length: 0.19,
  },
  // Hands (Left / Right)
  {
    kind: 'sphere',
    position: [-0.294, 0.79, 0.038],
    scale: [0.68, 1.25, 0.88],
    rotation: [0, 0, 0],
    radius: 0.038,
  },
  {
    kind: 'sphere',
    position: [0.294, 0.79, 0.038],
    scale: [0.68, 1.25, 0.88],
    rotation: [0, 0, 0],
    radius: 0.038,
  },
  // Thighs (Left / Right)
  {
    kind: 'capsule',
    position: [-0.108, 0.655, 0],
    scale: [1, 1, 1.04],
    rotation: [0, 0, -0.035],
    radius: 0.068,
    length: 0.27,
  },
  {
    kind: 'capsule',
    position: [0.108, 0.655, 0],
    scale: [1, 1, 1.04],
    rotation: [0, 0, 0.035],
    radius: 0.068,
    length: 0.27,
  },
  // Knees (Left / Right)
  {
    kind: 'sphere',
    position: [-0.116, 0.452, 0.004],
    scale: [0.96, 1, 1.02],
    rotation: [0, 0, 0],
    radius: 0.052,
  },
  {
    kind: 'sphere',
    position: [0.116, 0.452, 0.004],
    scale: [0.96, 1, 1.02],
    rotation: [0, 0, 0],
    radius: 0.052,
  },
  // Shins (Left / Right)
  {
    kind: 'capsule',
    position: [-0.12, 0.255, -0.006],
    scale: [0.98, 1, 1.05],
    rotation: [0.02, 0, -0.015],
    radius: 0.048,
    length: 0.28,
  },
  {
    kind: 'capsule',
    position: [0.12, 0.255, -0.006],
    scale: [0.98, 1, 1.05],
    rotation: [0.02, 0, 0.015],
    radius: 0.048,
    length: 0.28,
  },
  // Ankles (Left / Right)
  {
    kind: 'sphere',
    position: [-0.123, 0.065, -0.01],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.038,
  },
  {
    kind: 'sphere',
    position: [0.123, 0.065, -0.01],
    scale: [1, 1, 1],
    rotation: [0, 0, 0],
    radius: 0.038,
  },
  // Feet (Left / Right) — bottom aligned at y = 0
  {
    kind: 'capsule',
    position: [-0.124, 0.028, 0.048],
    scale: [1.06, 1, 0.78],
    rotation: [Math.PI / 2, 0, 0],
    radius: 0.036,
    length: 0.125,
  },
  {
    kind: 'capsule',
    position: [0.124, 0.028, 0.048],
    scale: [1.06, 1, 0.78],
    rotation: [Math.PI / 2, 0, 0],
    radius: 0.036,
    length: 0.125,
  },
]

/**
 * 10 个标准肌群共 18 个表层肌块网格规格
 * 所有肌块沿法线相对底模表面外凸约 0.01–0.02，避免 z-fighting
 * 前视图（4 肌群）中心 z > 0；后视图（6 肌群）中心 z < 0；L/R 对称
 */
export const MUSCLE_MESH_SPECS: readonly MuscleMeshSpec[] = [
  // ---------- FRONT VIEW (z > 0): chest, shoulders, abs, quads ----------
  {
    meshName: 'muscle__chest__L',
    muscleKey: 'chest',
    side: 'L',
    kind: 'sphere',
    position: [-0.082, 1.325, 0.088],
    scale: [1.18, 0.86, 0.44],
    rotation: [0, 0, 0],
    radius: 0.068,
  },
  {
    meshName: 'muscle__chest__R',
    muscleKey: 'chest',
    side: 'R',
    kind: 'sphere',
    position: [0.082, 1.325, 0.088],
    scale: [1.18, 0.86, 0.44],
    rotation: [0, 0, 0],
    radius: 0.068,
  },
  {
    meshName: 'muscle__shoulders__L',
    muscleKey: 'shoulders',
    side: 'L',
    kind: 'sphere',
    position: [-0.214, 1.39, 0.018],
    scale: [0.95, 1.05, 0.92],
    rotation: [0, 0, 0],
    radius: 0.069,
  },
  {
    meshName: 'muscle__shoulders__R',
    muscleKey: 'shoulders',
    side: 'R',
    kind: 'sphere',
    position: [0.214, 1.39, 0.018],
    scale: [0.95, 1.05, 0.92],
    rotation: [0, 0, 0],
    radius: 0.069,
  },
  {
    meshName: 'muscle__abs__C',
    muscleKey: 'abs',
    side: 'C',
    kind: 'capsule',
    position: [0, 1.115, 0.082],
    scale: [1.18, 1, 0.4],
    rotation: [0.04, 0, 0],
    radius: 0.056,
    length: 0.165,
  },
  {
    meshName: 'muscle__quads__L',
    muscleKey: 'quads',
    side: 'L',
    kind: 'capsule',
    position: [-0.109, 0.655, 0.056],
    scale: [0.94, 1, 0.56],
    rotation: [0, 0, -0.035],
    radius: 0.058,
    length: 0.21,
  },
  {
    meshName: 'muscle__quads__R',
    muscleKey: 'quads',
    side: 'R',
    kind: 'capsule',
    position: [0.109, 0.655, 0.056],
    scale: [0.94, 1, 0.56],
    rotation: [0, 0, 0.035],
    radius: 0.058,
    length: 0.21,
  },

  // ---------- BACK VIEW (z < 0): upper_back, triceps, lower_back, glutes, hamstrings, calves ----------
  {
    meshName: 'muscle__upper_back__L',
    muscleKey: 'upper_back',
    side: 'L',
    kind: 'capsule',
    position: [-0.082, 1.305, -0.086],
    scale: [1.14, 1, 0.44],
    rotation: [0.04, 0.14, 0.18],
    radius: 0.062,
    length: 0.135,
  },
  {
    meshName: 'muscle__upper_back__R',
    muscleKey: 'upper_back',
    side: 'R',
    kind: 'capsule',
    position: [0.082, 1.305, -0.086],
    scale: [1.14, 1, 0.44],
    rotation: [0.04, -0.14, -0.18],
    radius: 0.062,
    length: 0.135,
  },
  {
    meshName: 'muscle__triceps__L',
    muscleKey: 'triceps',
    side: 'L',
    kind: 'capsule',
    position: [-0.242, 1.235, -0.036],
    scale: [0.8, 1, 0.62],
    rotation: [0, 0, -0.16],
    radius: 0.037,
    length: 0.145,
  },
  {
    meshName: 'muscle__triceps__R',
    muscleKey: 'triceps',
    side: 'R',
    kind: 'capsule',
    position: [0.242, 1.235, -0.036],
    scale: [0.8, 1, 0.62],
    rotation: [0, 0, 0.16],
    radius: 0.037,
    length: 0.145,
  },
  {
    meshName: 'muscle__lower_back__C',
    muscleKey: 'lower_back',
    side: 'C',
    kind: 'capsule',
    position: [0, 1.065, -0.072],
    scale: [1.32, 1, 0.42],
    rotation: [-0.04, 0, 0],
    radius: 0.056,
    length: 0.1,
  },
  {
    meshName: 'muscle__glutes__L',
    muscleKey: 'glutes',
    side: 'L',
    kind: 'sphere',
    position: [-0.076, 0.885, -0.076],
    scale: [1.02, 1.08, 0.66],
    rotation: [0, 0, 0],
    radius: 0.074,
  },
  {
    meshName: 'muscle__glutes__R',
    muscleKey: 'glutes',
    side: 'R',
    kind: 'sphere',
    position: [0.076, 0.885, -0.076],
    scale: [1.02, 1.08, 0.66],
    rotation: [0, 0, 0],
    radius: 0.074,
  },
  {
    meshName: 'muscle__hamstrings__L',
    muscleKey: 'hamstrings',
    side: 'L',
    kind: 'capsule',
    position: [-0.109, 0.65, -0.055],
    scale: [0.88, 1, 0.56],
    rotation: [0, 0, -0.035],
    radius: 0.054,
    length: 0.205,
  },
  {
    meshName: 'muscle__hamstrings__R',
    muscleKey: 'hamstrings',
    side: 'R',
    kind: 'capsule',
    position: [0.109, 0.65, -0.055],
    scale: [0.88, 1, 0.56],
    rotation: [0, 0, 0.035],
    radius: 0.054,
    length: 0.205,
  },
  {
    meshName: 'muscle__calves__L',
    muscleKey: 'calves',
    side: 'L',
    kind: 'capsule',
    position: [-0.119, 0.305, -0.04],
    scale: [0.88, 1, 0.66],
    rotation: [0.02, 0, -0.015],
    radius: 0.046,
    length: 0.145,
  },
  {
    meshName: 'muscle__calves__R',
    muscleKey: 'calves',
    side: 'R',
    kind: 'capsule',
    position: [0.119, 0.305, -0.04],
    scale: [0.88, 1, 0.66],
    rotation: [0.02, 0, 0.015],
    radius: 0.046,
    length: 0.145,
  },
]
