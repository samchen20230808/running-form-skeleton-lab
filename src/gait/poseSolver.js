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
 * Computes single-leg angles (in radians) for the base + flawed form.
 * Phase convention for a leg:
 *   0.00 = Foot strike (Initial Contact)
 *   0.16 = Mid-stance
 *   0.34 = Toe-off
 *   0.58 = Mid-swing / Heel peak fold
 *   0.85 = Terminal swing / Reach before strike
 */
function solveLegBase(legPhase, preset, sittingRun, longTail) {
  const s = preset.strideLengthFactor;
  const isInPlace = preset.id === 'inplace';

  // Hip flexion/extension:
  // Negative X rotation = thigh swings FORWARD (+Z)
  // Positive X rotation = thigh swings BACKWARD (-Z)
  const forwardReachDeg = lerp(18, 40, clamp(s / 1.05, 0, 1));
  const backwardExtDeg = preset.hipExtensionDeg;

  // Base rhythmic hip swing (peaks forward around phase 0.86, peaks back around phase 0.34)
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

  // Knee flexion (always >= 0, positive X rotation bends shin backward):
  // 1) Stance absorption shock-flexion around mid-stance (0.14)
  // 2) Swing fold around 0.56 (delayed/exaggerated in longTail)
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
  // Heel strike -> slight dorsiflexion; toe-off -> plantarflexion push
  const strikeDorsi = bump(legPhase, 0.98, 0.13) * -12;
  const pushPlantar = asymBump(legPhase, 0.34, 0.12, 0.16) * (isInPlace ? 10 : 22);
  let ankleXDeg = strikeDorsi + pushPlantar;

  if (sittingRun > 0) {
    // Pronounced heel strike dorsiflexion when overstriding
    ankleXDeg += bump(legPhase, 0.98, 0.14) * -15 * sittingRun;
  }

  if (longTail > 0) {
    // Trailing toes pointed backward in long tail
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
 * Computes single-leg angles for Pose Method target form.
 * Phase layout for crisp, continuous motion (zero hovering or freezing):
 *   0.00 - 0.36 : Stance (foot travels steadily backward on belt under COM)
 *   0.36 - 0.58 : Pose Pull (immediate upward heel fold under hip)
 *   0.58 - 1.00 : Airborne descent (shin stays vertical/tucked, continuous drop to 0.00)
 */
function solveLegPoseMethod(legPhase, preset, posePelvisXDeg) {
  const s = preset.strideLengthFactor;
  const isInPlace = preset.id === 'inplace';
  const paceNorm = clamp(s / 1.05, 0, 1);

  // World thigh angle (+ = forward, - = backward):
  // - 0.00 (strike): +12..+16 deg
  // - 0.34 (end of stance): -7..-13 deg (steady backward sweep while foot is planted)
  // - 0.72 (swing forward): +20..+26 deg, dropping smoothly into +12..+16 deg at 0.00
  const contactThighDeg = isInPlace ? 10 : lerp(12, 16, paceNorm);
  const backStanceDeg = isInPlace ? 3 : lerp(7, 13, paceNorm);
  const swingPeakDeg = isInPlace ? 16 : lerp(21, 27, paceNorm);

  const backSweep = asymBump(legPhase, 0.34, 0.25, 0.16);
  const forwardLift = asymBump(legPhase, 0.72, 0.22, 0.28);
  const strikeHold = bump(legPhase, 0.00, 0.15);

  const worldThighForwardDeg =
    -backStanceDeg * backSweep +
    swingPeakDeg * forwardLift +
    contactThighDeg * strikeHold * (1 - forwardLift * 0.55);

  const hipXDeg = -(worldThighForwardDeg + posePelvisXDeg);

  // Knee flexion (bends shin backward):
  // - 0.00..0.34 Stance: ~22 deg at strike -> ~26 deg mid-stance -> ~14 deg at 0.32
  //   (straightening slightly at 0.28..0.34 keeps stance foot lower than descending swing foot!)
  // - 0.38..0.60 Pull: fast upward fold peaking around 0.56 (~92-112 deg)
  // - 0.60..0.96 Descent: stays well-bent through 0.85 so swing foot stays clearly airborne until 0.96!
  const strikeBaseKnee = isInPlace ? 18 : lerp(20, 23, paceNorm);
  const midStanceFlex = bump(legPhase, 0.12, 0.12) * 6;
  const terminalStanceExt = bump(legPhase, 0.31, 0.09) * -6;
  const pullPeakDeg = isInPlace ? 74 : lerp(80, 96, paceNorm);
  const posePullFold = asymBump(legPhase, 0.58, 0.18, 0.32) * pullPeakDeg;
  const descentClearance = bump(legPhase, 0.82, 0.15) * lerp(18, 22, paceNorm);

  const rawKneeDeg =
    strikeBaseKnee + midStanceFlex + terminalStanceExt + posePullFold + descentClearance;
  const minNoKickKnee = Math.max(16, worldThighForwardDeg + 7);
  const kneeXDeg = clamp(Math.max(rawKneeDeg, minNoKickKnee), 14, 124);

  // Midfoot / ball-of-foot landing under COM
  const worldShinBackwardDeg = Math.max(0, kneeXDeg - worldThighForwardDeg);
  const flatContactAnkle = clamp(worldShinBackwardDeg * 0.45, 2, 10);
  const contactWeight = bump(legPhase, 0.10, 0.22);
  const pullRelax = bump(legPhase, 0.58, 0.20) * -4;
  const ankleXDeg = flatContactAnkle * contactWeight + pullRelax;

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
 * Solves upper body + pelvis pose for the flawed/base state.
 */
function solveUpperBase(phase, preset, sittingRun, longTail) {
  const s = preset.strideLengthFactor;
  const doubleFreq = Math.sin(phase * Math.PI * 4);
  const singleSin = Math.sin(phase * Math.PI * 2);
  const singleCos = Math.cos(phase * Math.PI * 2);

  // Pelvis bounce (lowest at mid-stance 0.15 & 0.65, highest in flight 0.42 & 0.92)
  const bounceAmp = preset.verticalBounce * lerp(1, 0.72, sittingRun);
  const bounce = -Math.sin((phase - 0.02) * Math.PI * 4) * bounceAmp;

  // Sitting run drops pelvis lower into a crouch
  const basePelvisY = 0.93 - sittingRun * 0.095 + bounce;

  // Pelvis tilt around X:
  // Normal: slight anterior tilt (+2..+4 deg)
  // Sitting run: posterior tilt (-12..-15 deg) -> tailbone tucked, belly back
  const basePelvisTiltDeg = 2.5 + sittingRun * -15.5 + longTail * 2.0;

  // Spine & Chest compensate if pelvis tilts back so head stays roughly upright,
  // while adding slight forward lean at faster paces.
  const leanDeg = preset.torsoLeanDeg;
  const spineXDeg = leanDeg * 0.45 + sittingRun * 11.5;
  const chestXDeg = leanDeg * 0.55 + sittingRun * 5.0;
  const headXDeg = -(leanDeg * 0.5 + sittingRun * 3.5);

  // Counter-rotation of pelvis & torso around Y (subtle biomechanical twist)
  const pelvisYawDeg = -singleCos * lerp(3.5, 6.5, s);
  const spineYawDeg = singleCos * lerp(4.0, 7.5, s);
  const chestYawDeg = singleCos * lerp(3.5, 6.0, s);
  const pelvisRollDeg = singleSin * 2.2;

  // Arms swing opposite to legs:
  // Left leg forward around phase 0.87..0.0 -> Left arm swings BACK (+X), Right arm swings FORWARD (-X)
  const armAmp = preset.armSwingDeg * (1 + longTail * 0.12 - sittingRun * 0.15);
  const armWaveL = Math.cos((phase + 0.08) * Math.PI * 2); // +1 near 0.92 (L leg forward -> L arm back)
  const armWaveR = -armWaveL;

  const shoulderLXDeg = armWaveL * armAmp + 6;
  const shoulderRXDeg = armWaveR * armAmp + 6;

  // Elbows stay bent forward (-X); bend tighter on forward swing
  const elbowBaseDeg = -84 + sittingRun * 12;
  const elbowLXDeg = elbowBaseDeg - Math.max(0, -armWaveL) * 14;
  const elbowRXDeg = elbowBaseDeg - Math.max(0, -armWaveR) * 14;

  return {
    pelvisY: basePelvisY,
    pelvisZ: -sittingRun * 0.04, // subtle rearward shift of hips when sitting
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
 * Solves upper body + pelvis pose for Pose Method target form.
 * Key features:
 * - Whole-body forward lean from ankles/pelvis (aligned stack: pelvis -> spine -> chest -> head)
 * - Neutral/buoyant pelvis height
 * - Compact 90° arm swing with crisp backward elbow drive
 */
function solveUpperPoseMethod(phase, preset) {
  const s = preset.strideLengthFactor;
  const singleSin = Math.sin(phase * Math.PI * 2);
  const singleCos = Math.cos(phase * Math.PI * 2);

  const bounce = -Math.sin(phase * Math.PI * 4) * (preset.verticalBounce * 0.72);
  const pelvisY = 0.945 + bounce;

  // Whole-body lean from the ground up: pelvis, spine, and chest align cleanly forward
  const poseLeanDeg = Math.max(5.5, preset.torsoLeanDeg * 1.25);
  const pelvisXDeg = poseLeanDeg * 0.68;
  const spineXDeg = poseLeanDeg * 0.20;
  const chestXDeg = poseLeanDeg * 0.12;
  const headXDeg = -poseLeanDeg * 0.65; // eyes level forward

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
    pelvisZ: 0.015, // hips slightly forward over support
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
 * @param {number} phase Normalized cycle phase in [0, 1)
 * @param {object} params
 * @param {string} params.paceId Key in PACE_PRESETS
 * @param {number} params.sittingRun 0..1
 * @param {number} params.longTail 0..1
 * @param {number} params.poseMethod 0..1
 */
export function solveRunningPose(phase, { paceId, sittingRun, longTail, poseMethod }) {
  const preset = PACE_PRESETS[paceId] || PACE_PRESETS.pace7;
  const phaseL = ((phase % 1) + 1) % 1;
  const phaseR = (phaseL + 0.5) % 1;

  // Base (with user's sittingRun + longTail flaw sliders)
  const baseUpper = solveUpperBase(phaseL, preset, sittingRun, longTail);
  const baseLegL = solveLegBase(phaseL, preset, sittingRun, longTail);
  const baseLegR = solveLegBase(phaseR, preset, sittingRun, longTail);

  // Target Pose Method posture
  const poseUpper = solveUpperPoseMethod(phaseL, preset);
  const poseLegL = solveLegPoseMethod(phaseL, preset, poseUpper.pelvisXDeg);
  const poseLegR = solveLegPoseMethod(phaseR, preset, poseUpper.pelvisXDeg);

  // Smooth interpolation toward Pose Method
  const t = clamp(poseMethod, 0, 1);

  return {
    preset,
    pelvisY: lerp(baseUpper.pelvisY, poseUpper.pelvisY, t),
    pelvisZ: lerp(baseUpper.pelvisZ, poseUpper.pelvisZ, t),
    pelvisX: lerp(baseUpper.pelvisX, poseUpper.pelvisX, t),
    pelvisYRot: lerp(baseUpper.pelvisYRot, poseUpper.pelvisYRot, t),
    pelvisZRot: lerp(baseUpper.pelvisZRot, poseUpper.pelvisZRot, t),
    spineX: lerp(baseUpper.spineX, poseUpper.spineX, t),
    spineYRot: lerp(baseUpper.spineYRot, poseUpper.spineYRot, t),
    chestX: lerp(baseUpper.chestX, poseUpper.chestX, t),
    chestYRot: lerp(baseUpper.chestYRot, poseUpper.chestYRot, t),
    headX: lerp(baseUpper.headX, poseUpper.headX, t),
    shoulderLX: lerp(baseUpper.shoulderLX, poseUpper.shoulderLX, t),
    shoulderRX: lerp(baseUpper.shoulderRX, poseUpper.shoulderRX, t),
    shoulderLZ: lerp(baseUpper.shoulderLZ, poseUpper.shoulderLZ, t),
    shoulderRZ: lerp(baseUpper.shoulderRZ, poseUpper.shoulderRZ, t),
    elbowLX: lerp(baseUpper.elbowLX, poseUpper.elbowLX, t),
    elbowRX: lerp(baseUpper.elbowRX, poseUpper.elbowRX, t),
    legL: interpolateLeg(baseLegL, poseLegL, t),
    legR: interpolateLeg(baseLegR, poseLegR, t)
  };
}
