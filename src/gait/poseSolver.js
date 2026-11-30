import { PACE_PRESETS } from './presets.js';

const DEG2RAD = Math.PI / 180;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Shortest signed phase difference in [-0.5, 0.5].
 */
function wrappedDelta(phase, center) {
  let d = ((phase - center) % 1 + 1) % 1;
  if (d > 0.5) d -= 1;
  return d;
}

/**
 * Smooth C1-continuous periodic raised-cosine bump in [0, 1].
 */
function bump(phase, center, halfWidth) {
  const d = Math.abs(wrappedDelta(phase, center));
  if (d >= halfWidth) return 0;
  const u = d / halfWidth;
  return 0.5 * (1 + Math.cos(Math.PI * u));
}

/**
 * Smooth periodic asymmetric bump with separate rise and fall half-widths.
 */
function asymBump(phase, center, riseWidth, fallWidth) {
  const d = wrappedDelta(phase, center);
  const w = d < 0 ? riseWidth : fallWidth;
  const ad = Math.abs(d);
  if (ad >= w) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * (ad / w)));
}

/**
 * Periodic monotone-safe cubic Hermite (Fritsch-Carlson) interpolation over sorted
 * [phase, value] keyframes in [0, 1). Guarantees smooth C1 motion with zero dead zones
 * and no overshoot between Pose Method keyframes.
 */
function evalCyclicSpline(phase, keys) {
  const p = ((phase % 1) + 1) % 1;
  const n = keys.length;

  let idx = n - 1;
  for (let i = 0; i < n; i++) {
    if (p >= keys[i][0]) {
      idx = i;
    }
  }

  const [p0, v0] = keys[idx];
  const nextIdx = (idx + 1) % n;
  const prevIdx = (idx - 1 + n) % n;
  const next2Idx = (idx + 2) % n;

  let [p1, v1] = keys[nextIdx];
  if (idx === n - 1) p1 += 1;

  let [pm1, vm1] = keys[prevIdx];
  if (idx === 0) pm1 -= 1;

  let [p2, v2] = keys[next2Idx];
  if (idx >= n - 2) p2 += 1;

  const pp = p < keys[0][0] ? p + 1 : p;
  const h = p1 - p0;
  const t = clamp((pp - p0) / h, 0, 1);

  const dPrev = (v0 - vm1) / (p0 - pm1);
  const dCurr = (v1 - v0) / h;
  const dNext = (v2 - v1) / (p2 - p1);

  const m0 = dPrev * dCurr <= 0 ? 0 : 2 / (1 / dPrev + 1 / dCurr);
  const m1 = dCurr * dNext <= 0 ? 0 : 2 / (1 / dCurr + 1 / dNext);

  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return h00 * v0 + h10 * h * m0 + h01 * v1 + h11 * h * m1;
}

/**
 * Computes single-leg angles (in radians) for the flawed forms (sittingRun / longTail).
 * Phase convention for a leg:
 *   0.00 = Foot strike (Initial Contact)
 *   0.16 = Mid-stance
 *   0.34 = Toe-off
 *   0.58 = Mid-swing / Heel peak fold
 *   0.85 = Terminal swing / Reach before strike
 */
function solveLegFlawed(legPhase, preset, sittingRun, longTail) {
  const s = preset.strideLengthFactor;
  const isInPlace = preset.id === 'inplace';

  // Hip flexion/extension:
  // Negative X rotation = thigh swings FORWARD (+Z)
  // Positive X rotation = thigh swings BACKWARD (-Z)
  const forwardReachDeg = lerp(18, 40, clamp(s / 1.05, 0, 1));
  const backwardExtDeg = preset.hipExtensionDeg;

  const forwardSwing = asymBump(legPhase, 0.87, 0.28, 0.22);
  const backwardSwing = asymBump(legPhase, 0.35, 0.24, 0.26);

  let hipXDeg = -forwardReachDeg * forwardSwing + backwardExtDeg * backwardSwing;

  // Sitting run: deeper hip flexion at landing & stance, overstriding reach forward
  if (sittingRun > 0) {
    const overstrideBoost = bump(legPhase, 0.94, 0.20) * 14 * sittingRun;
    const sitFlexionBias = -9 * sittingRun;
    hipXDeg += sitFlexionBias - overstrideBoost;
  }

  // Long tail: hip stays extended backward longer after toe-off (delayed forward recovery)
  if (longTail > 0) {
    const tailHoldBack = asymBump(legPhase, 0.48, 0.16, 0.24) * (isInPlace ? 16 : 20) * longTail;
    hipXDeg += tailHoldBack;
  }

  // Knee flexion (always >= 0, positive X rotation bends shin backward)
  const stanceFlex = bump(legPhase, 0.15, 0.17) * lerp(18, 26, s);
  const preStrikeFlex = bump(legPhase, 0.95, 0.14) * lerp(12, 16, s);

  const normalFoldCenter = isInPlace ? 0.52 : 0.57;
  const swingFold = asymBump(legPhase, normalFoldCenter, 0.20, 0.24) * preset.heelFoldDeg;

  let kneeXDeg = 6 + stanceFlex + preStrikeFlex + swingFold;

  // Sitting run: straighter knee at initial contact (overstride heel strike), deeper knee squat in mid-stance
  if (sittingRun > 0) {
    const straightReach = bump(legPhase, 0.98, 0.12) * -10 * sittingRun;
    const squatStance = bump(legPhase, 0.16, 0.18) * 18 * sittingRun;
    kneeXDeg += straightReach + squatStance;
  }

  // Long tail: delayed, overly high backward heel kick/drag behind pelvis (0.48 - 0.72)
  if (longTail > 0) {
    const tailKneeSpike = asymBump(legPhase, 0.58, 0.14, 0.22) * 44 * longTail;
    const earlyStrikeDrop = bump(legPhase, 0.65, 0.14) * 12 * longTail;
    kneeXDeg += tailKneeSpike + earlyStrikeDrop;
  }

  kneeXDeg = clamp(kneeXDeg, 4, 142);

  // Ankle angle (negative X = dorsiflexion/toes up, positive X = plantarflexion/toes down)
  const strikeDorsi = bump(legPhase, 0.98, 0.13) * -12;
  const pushPlantar = asymBump(legPhase, 0.34, 0.12, 0.16) * (isInPlace ? 10 : 22);
  let ankleXDeg = strikeDorsi + pushPlantar;

  if (sittingRun > 0) {
    ankleXDeg += bump(legPhase, 0.98, 0.14) * -15 * sittingRun;
  }

  if (longTail > 0) {
    ankleXDeg += asymBump(legPhase, 0.52, 0.15, 0.22) * 18 * longTail;
  }

  return {
    hipX: hipXDeg * DEG2RAD,
    kneeX: kneeXDeg * DEG2RAD,
    ankleX: ankleXDeg * DEG2RAD,
    hipZ: 0
  };
}

/**
 * Computes single-leg angles for Pose Method (standard target form) using cyclic
 * monotone-safe keyframes to ensure:
 *   - 0.00 : Midfoot strike directly under COM (no braking / no overstriding)
 *   - 0.15 : Running Pose (mid-stance support, soft knee, opposite leg at 0.65 Figure-4)
 *   - 0.32 : Smooth unweighting at end of support (no forced push-off)
 *   - 0.64 : Vertical hamstring Pull (heel tucked under hip, synced with opposite 0.14 Pose)
 *   - 0.84 : Relaxed gravity drop (zero knee-lock, zero forward kick, smooth descent into 0.00)
 */
function solveLegPoseMethod(legPhase, preset, posePelvisXDeg) {
  const s = preset.strideLengthFactor;
  const isInPlace = preset.id === 'inplace';
  const paceNorm = isInPlace ? 0 : clamp(s / 1.05, 0, 1);

  // World thigh angle (+ = forward, - = backward)
  const thighKeys = [
    [0.00, isInPlace ? 10.0 : lerp(12.0, 15.5, paceNorm)],
    [0.15, isInPlace ? 6.0 : lerp(5.0, 7.5, paceNorm)],
    [0.32, isInPlace ? -2.0 : lerp(-7.0, -13.5, paceNorm)],
    [0.46, isInPlace ? 4.0 : lerp(3.0, 5.0, paceNorm)],
    [0.64, isInPlace ? 16.0 : lerp(19.0, 25.0, paceNorm)],
    [0.84, isInPlace ? 14.0 : lerp(16.0, 20.5, paceNorm)]
  ];

  // Knee flexion (+ bends shin backward)
  const kneeKeys = [
    [0.00, isInPlace ? 20.0 : lerp(21.0, 24.0, paceNorm)],
    [0.15, isInPlace ? 24.0 : lerp(26.0, 29.0, paceNorm)],
    [0.32, isInPlace ? 16.0 : lerp(15.0, 17.5, paceNorm)],
    [0.46, isInPlace ? 54.0 : lerp(58.0, 68.0, paceNorm)],
    [0.64, isInPlace ? 82.0 : lerp(88.0, 104.0, paceNorm)],
    [0.84, isInPlace ? 44.0 : lerp(48.0, 56.0, paceNorm)]
  ];

  const worldThighForwardDeg = evalCyclicSpline(legPhase, thighKeys);
  const rawKneeDeg = evalCyclicSpline(legPhase, kneeKeys);

  // Keep shin vertical or slightly behind vertical throughout swing/landing (zero kicking)
  const minNoKickKnee = Math.max(15, worldThighForwardDeg + 7);
  const kneeXDeg = clamp(Math.max(rawKneeDeg, minNoKickKnee), 15, 118);

  const hipXDeg = -(worldThighForwardDeg + posePelvisXDeg);

  // Relaxed ankle: flat midfoot strike under COM, neutral/relaxed during pull & descent
  const ankleKeys = [
    [0.00, 4.5],
    [0.15, 7.0],
    [0.32, 6.0],
    [0.48, -2.0],
    [0.64, -4.0],
    [0.84, 1.5]
  ];
  const ankleXDeg = evalCyclicSpline(legPhase, ankleKeys);

  return {
    hipX: hipXDeg * DEG2RAD,
    kneeX: kneeXDeg * DEG2RAD,
    ankleX: ankleXDeg * DEG2RAD,
    hipZ: 0
  };
}

function interpolateLeg(a, b, t) {
  return {
    hipX: lerp(a.hipX, b.hipX, t),
    kneeX: lerp(a.kneeX, b.kneeX, t),
    ankleX: lerp(a.ankleX, b.ankleX, t),
    hipZ: lerp(a.hipZ, b.hipZ, t)
  };
}

/**
 * Solves upper body + pelvis pose for the flawed states (sittingRun / longTail).
 */
function solveUpperFlawed(phase, preset, sittingRun, longTail) {
  const s = preset.strideLengthFactor;
  const doubleFreq = Math.sin(phase * Math.PI * 4);
  const singleSin = Math.sin(phase * Math.PI * 2);
  const singleCos = Math.cos(phase * Math.PI * 2);

  // Pelvis bounce (lowest at mid-stance 0.15 & 0.65, highest in flight 0.40 & 0.90)
  const bounceAmp = preset.verticalBounce * lerp(1, 0.72, sittingRun);
  const bounce = -Math.cos((phase - 0.15) * Math.PI * 4) * bounceAmp;

  // Sitting run drops pelvis lower into a crouch
  const basePelvisY = 0.91 - sittingRun * 0.095 + bounce;

  // Pelvis tilt around X:
  // Sitting run: posterior tilt (-12..-15 deg) -> tailbone tucked, hips dropped back
  const basePelvisTiltDeg = 2.5 + sittingRun * -15.5 + longTail * 2.0;

  const leanDeg = preset.torsoLeanDeg;
  const spineXDeg = leanDeg * 0.45 + sittingRun * 11.5;
  const chestXDeg = leanDeg * 0.55 + sittingRun * 5.0;
  const headXDeg = -(leanDeg * 0.5 + sittingRun * 3.5);

  const pelvisYawDeg = -singleCos * lerp(3.5, 6.5, s);
  const spineYawDeg = singleCos * lerp(4.0, 7.5, s);
  const chestYawDeg = singleCos * lerp(3.5, 6.0, s);
  const pelvisRollDeg = singleSin * 2.2;

  const armAmp = preset.armSwingDeg * (1 + longTail * 0.12 - sittingRun * 0.15);
  const armWaveL = Math.cos((phase + 0.08) * Math.PI * 2);
  const armWaveR = -armWaveL;

  const shoulderLXDeg = armWaveL * armAmp + 6;
  const shoulderRXDeg = armWaveR * armAmp + 6;

  const elbowBaseDeg = -84 + sittingRun * 12;
  const elbowLXDeg = elbowBaseDeg - Math.max(0, -armWaveL) * 14;
  const elbowRXDeg = elbowBaseDeg - Math.max(0, -armWaveR) * 14;

  return {
    pelvisY: basePelvisY,
    pelvisZ: -sittingRun * 0.04,
    pelvisX: basePelvisTiltDeg * DEG2RAD,
    pelvisYRot: pelvisYawDeg * DEG2RAD,
    pelvisZRot: pelvisRollDeg * DEG2RAD,
    spineX: spineXDeg * DEG2RAD,
    spineYRot: spineYawDeg * DEG2RAD,
    chestX: chestXDeg * DEG2RAD,
    chestYRot: chestYawDeg * DEG2RAD,
    headX: headXDeg * DEG2RAD,
    shoulderLX: shoulderLXDeg * DEG2RAD,
    shoulderRX: shoulderRXDeg * DEG2RAD,
    shoulderLZ: 8 * DEG2RAD,
    shoulderRZ: -8 * DEG2RAD,
    elbowLX: elbowLXDeg * DEG2RAD,
    elbowRX: elbowRXDeg * DEG2RAD,
    doubleFreq
  };
}

/**
 * Solves upper body + pelvis pose for Pose Method (standard target form).
 * - Whole-body forward lean from ankles/pelvis (aligned stack)
 * - Grounded pelvis height aligned with bent-knee stance geometry (no mid-air hovering)
 * - Compact 90° arm swing with crisp backward elbow drive
 */
function solveUpperPoseMethod(phase, preset) {
  const s = preset.strideLengthFactor;
  const singleSin = Math.sin(phase * Math.PI * 2);
  const singleCos = Math.cos(phase * Math.PI * 2);

  // Lowest at mid-stance (0.15 & 0.65), subtle lift during brief flight (0.40 & 0.90)
  const bounce = -Math.cos((phase - 0.15) * Math.PI * 4) * (preset.verticalBounce * 0.55);
  const pelvisY = 0.898 + bounce;

  // Whole-body lean from the ground up: pelvis, spine, and chest align cleanly forward
  const poseLeanDeg = Math.max(5.5, preset.torsoLeanDeg * 1.25);
  const pelvisXDeg = poseLeanDeg * 0.68;
  const spineXDeg = poseLeanDeg * 0.20;
  const chestXDeg = poseLeanDeg * 0.12;
  const headXDeg = -poseLeanDeg * 0.65;

  const pelvisYawDeg = -singleCos * lerp(2.5, 4.5, s);
  const spineYawDeg = singleCos * lerp(3.0, 5.5, s);
  const chestYawDeg = singleCos * lerp(2.5, 4.5, s);
  const pelvisRollDeg = singleSin * 1.5;

  const armAmp = preset.armSwingDeg * 0.88;
  const armWaveL = Math.cos((phase + 0.08) * Math.PI * 2);
  const armWaveR = -armWaveL;

  const shoulderLXDeg = armWaveL * armAmp + 8;
  const shoulderRXDeg = armWaveR * armAmp + 8;
  const elbowLXDeg = -94 - Math.max(0, -armWaveL) * 10;
  const elbowRXDeg = -94 - Math.max(0, -armWaveR) * 10;

  return {
    pelvisY,
    pelvisZ: 0.015,
    pelvisXDeg,
    pelvisX: pelvisXDeg * DEG2RAD,
    pelvisYRot: pelvisYawDeg * DEG2RAD,
    pelvisZRot: pelvisRollDeg * DEG2RAD,
    spineX: spineXDeg * DEG2RAD,
    spineYRot: spineYawDeg * DEG2RAD,
    chestX: chestXDeg * DEG2RAD,
    chestYRot: chestYawDeg * DEG2RAD,
    headX: headXDeg * DEG2RAD,
    shoulderLX: shoulderLXDeg * DEG2RAD,
    shoulderRX: shoulderRXDeg * DEG2RAD,
    shoulderLZ: 7 * DEG2RAD,
    shoulderRZ: -7 * DEG2RAD,
    elbowLX: elbowLXDeg * DEG2RAD,
    elbowRX: elbowRXDeg * DEG2RAD
  };
}

/**
 * Computes complete biomechanical pose for the skeleton at a given gait phase.
 *
 * New unified model:
 *   - activeForm: 'pose' | 'sitting' | 'longTail'
 *   - correction: 0..1 (0 = full flawed form, 1 = 100% standard Pose Method)
 *
 * Also remains backward-compatible if legacy { sittingRun, longTail, poseMethod } are passed.
 */
export function solveRunningPose(
  phase,
  {
    paceId,
    activeForm,
    correction,
    sittingRun = 0,
    longTail = 0,
    poseMethod = 0
  }
) {
  const preset = PACE_PRESETS[paceId] || PACE_PRESETS.pace7;
  const phaseL = ((phase % 1) + 1) % 1;
  const phaseR = (phaseL + 0.5) % 1;

  // Target Pose Method posture (standard baseline)
  const poseUpper = solveUpperPoseMethod(phaseL, preset);
  const poseLegL = solveLegPoseMethod(phaseL, preset, poseUpper.pelvisXDeg);
  const poseLegR = solveLegPoseMethod(phaseR, preset, poseUpper.pelvisXDeg);

  // Resolve flawed weights and interpolation factor t (0 = flawed, 1 = Pose Method)
  let sitWeight = sittingRun;
  let tailWeight = longTail;
  let t = clamp(poseMethod, 0, 1);

  if (activeForm) {
    if (activeForm === 'pose') {
      t = 1;
    } else if (activeForm === 'sitting') {
      sitWeight = 1;
      tailWeight = 0;
      t = clamp(correction ?? 0, 0, 1);
    } else if (activeForm === 'longTail') {
      sitWeight = 0;
      tailWeight = 1;
      t = clamp(correction ?? 0, 0, 1);
    }
  }

  // Fast path for pure Pose Method
  if (t >= 1) {
    return {
      preset,
      pelvisY: poseUpper.pelvisY,
      pelvisZ: poseUpper.pelvisZ,
      pelvisX: poseUpper.pelvisX,
      pelvisYRot: poseUpper.pelvisYRot,
      pelvisZRot: poseUpper.pelvisZRot,
      spineX: poseUpper.spineX,
      spineYRot: poseUpper.spineYRot,
      chestX: poseUpper.chestX,
      chestYRot: poseUpper.chestYRot,
      headX: poseUpper.headX,
      shoulderLX: poseUpper.shoulderLX,
      shoulderRX: poseUpper.shoulderRX,
      shoulderLZ: poseUpper.shoulderLZ,
      shoulderRZ: poseUpper.shoulderRZ,
      elbowLX: poseUpper.elbowLX,
      elbowRX: poseUpper.elbowRX,
      legL: poseLegL,
      legR: poseLegR
    };
  }

  // Flawed starting form
  const flawedUpper = solveUpperFlawed(phaseL, preset, sitWeight, tailWeight);
  const flawedLegL = solveLegFlawed(phaseL, preset, sitWeight, tailWeight);
  const flawedLegR = solveLegFlawed(phaseR, preset, sitWeight, tailWeight);

  return {
    preset,
    pelvisY: lerp(flawedUpper.pelvisY, poseUpper.pelvisY, t),
    pelvisZ: lerp(flawedUpper.pelvisZ, poseUpper.pelvisZ, t),
    pelvisX: lerp(flawedUpper.pelvisX, poseUpper.pelvisX, t),
    pelvisYRot: lerp(flawedUpper.pelvisYRot, poseUpper.pelvisYRot, t),
    pelvisZRot: lerp(flawedUpper.pelvisZRot, poseUpper.pelvisZRot, t),
    spineX: lerp(flawedUpper.spineX, poseUpper.spineX, t),
    spineYRot: lerp(flawedUpper.spineYRot, poseUpper.spineYRot, t),
    chestX: lerp(flawedUpper.chestX, poseUpper.chestX, t),
    chestYRot: lerp(flawedUpper.chestYRot, poseUpper.chestYRot, t),
    headX: lerp(flawedUpper.headX, poseUpper.headX, t),
    shoulderLX: lerp(flawedUpper.shoulderLX, poseUpper.shoulderLX, t),
    shoulderRX: lerp(flawedUpper.shoulderRX, poseUpper.shoulderRX, t),
    shoulderLZ: lerp(flawedUpper.shoulderLZ, poseUpper.shoulderLZ, t),
    shoulderRZ: lerp(flawedUpper.shoulderRZ, poseUpper.shoulderRZ, t),
    elbowLX: lerp(flawedUpper.elbowLX, poseUpper.elbowLX, t),
    elbowRX: lerp(flawedUpper.elbowRX, poseUpper.elbowRX, t),
    legL: interpolateLeg(flawedLegL, poseLegL, t),
    legR: interpolateLeg(flawedLegR, poseLegR, t)
  };
}