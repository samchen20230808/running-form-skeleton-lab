/**
 * Pace presets for Running Form Skeleton Lab.
 * Defines biomechanical baseline parameters for in-place running and 9:00–5:00/km paces.
 */

export const PACE_PRESETS = {
  inplace: {
    id: 'inplace',
    label: '原地跑',
    paceDisplay: '原地跑',
    speedKmh: 0,
    speedMs: 0,
    cadenceSpm: 162,
    torsoLeanDeg: 2.0,
    strideLengthFactor: 0.22,
    kneeDriveDeg: 32,
    hipExtensionDeg: 8,
    heelFoldDeg: 58,
    armSwingDeg: 28,
    verticalBounce: 0.032,
    flightRatio: 0.12
  },
  pace9: {
    id: 'pace9',
    label: '配速 9',
    paceDisplay: '9:00 /km',
    speedKmh: 6.67,
    speedMs: 1.85,
    cadenceSpm: 158,
    torsoLeanDeg: 3.5,
    strideLengthFactor: 0.56,
    kneeDriveDeg: 36,
    hipExtensionDeg: 18,
    heelFoldDeg: 64,
    armSwingDeg: 32,
    verticalBounce: 0.038,
    flightRatio: 0.16
  },
  pace8: {
    id: 'pace8',
    label: '配速 8',
    paceDisplay: '8:00 /km',
    speedKmh: 7.5,
    speedMs: 2.08,
    cadenceSpm: 164,
    torsoLeanDeg: 4.8,
    strideLengthFactor: 0.68,
    kneeDriveDeg: 42,
    hipExtensionDeg: 22,
    heelFoldDeg: 74,
    armSwingDeg: 38,
    verticalBounce: 0.042,
    flightRatio: 0.20
  },
  pace7: {
    id: 'pace7',
    label: '配速 7',
    paceDisplay: '7:00 /km',
    speedKmh: 8.57,
    speedMs: 2.38,
    cadenceSpm: 170,
    torsoLeanDeg: 6.5,
    strideLengthFactor: 0.80,
    kneeDriveDeg: 48,
    hipExtensionDeg: 26,
    heelFoldDeg: 84,
    armSwingDeg: 44,
    verticalBounce: 0.046,
    flightRatio: 0.24
  },
  pace6: {
    id: 'pace6',
    label: '配速 6',
    paceDisplay: '6:00 /km',
    speedKmh: 10.0,
    speedMs: 2.78,
    cadenceSpm: 176,
    torsoLeanDeg: 8.2,
    strideLengthFactor: 0.92,
    kneeDriveDeg: 55,
    hipExtensionDeg: 31,
    heelFoldDeg: 95,
    armSwingDeg: 50,
    verticalBounce: 0.050,
    flightRatio: 0.28
  },
  pace5: {
    id: 'pace5',
    label: '配速 5',
    paceDisplay: '5:00 /km',
    speedKmh: 12.0,
    speedMs: 3.33,
    cadenceSpm: 184,
    torsoLeanDeg: 10.5,
    strideLengthFactor: 1.05,
    kneeDriveDeg: 64,
    hipExtensionDeg: 36,
    heelFoldDeg: 108,
    armSwingDeg: 58,
    verticalBounce: 0.055,
    flightRatio: 0.33
  }
};

export const PACE_ORDER = ['inplace', 'pace9', 'pace8', 'pace7', 'pace6', 'pace5'];
