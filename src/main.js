import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { PACE_ORDER, PACE_PRESETS } from './gait/presets.js';
import { solveRunningPose } from './gait/poseSolver.js';
import { SkeletonRig } from './scene/SkeletonRig.js';
import { LabEnvironment } from './scene/LabEnvironment.js';
import { VisualGuides } from './scene/VisualGuides.js';

const state = {
  paceId: 'pace7',
  sittingRun: 0,
  longTail: 0,
  poseMethod: 0,
  scale: 1.0,
  isPlaying: true,
  playbackSpeed: 1,
  showTrail: true,
  showCom: true,
  showHelper: true,
  cameraMode: 'side',
  phase: 0
};

// Camera preset offsets (multiplied by model scale for consistent framing)
const CAMERA_PRESETS = {
  side: { pos: new THREE.Vector3(-3.0, 1.05, 0.05), target: new THREE.Vector3(0, 0.92, 0) },
  front: { pos: new THREE.Vector3(0.0, 1.15, 3.15), target: new THREE.Vector3(0, 0.92, 0) },
  free: { pos: new THREE.Vector3(-2.35, 1.45, 2.25), target: new THREE.Vector3(0, 0.92, 0) }
};

// Renderer & Scene setup
const canvas = document.getElementById('scene-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);
scene.fog = new THREE.FogExp2(0x070b14, 0.065);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.copy(CAMERA_PRESETS.side.pos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1.1;
controls.maxDistance = 9.0;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.copy(CAMERA_PRESETS.side.target);
controls.update();

// Scene modules
const labEnv = new LabEnvironment();
scene.add(labEnv.group);

const rig = new SkeletonRig();
scene.add(rig.root);

const guides = new VisualGuides();
scene.add(guides.group);

// Smooth camera transition state
let camTransition = null;

function setCameraMode(mode) {
  state.cameraMode = mode;
  const preset = CAMERA_PRESETS[mode];
  if (!preset) return;

  const s = state.scale;
  camTransition = {
    startPos: camera.position.clone(),
    endPos: preset.pos.clone().multiplyScalar(Math.max(0.75, s)),
    startTarget: controls.target.clone(),
    endTarget: preset.target.clone().multiplyScalar(s),
    progress: 0
  };
  updateCameraButtons();
}

controls.addEventListener('start', () => {
  // Cancel auto-transition when user grabs orbit controls manually
  camTransition = null;
  if (state.cameraMode !== 'free') {
    state.cameraMode = 'free';
    updateCameraButtons();
  }
});

// UI DOM References
const paceButtonsEl = document.getElementById('pace-buttons');
const cameraButtonsEl = document.getElementById('camera-buttons');
const speedButtonsEl = document.getElementById('speed-buttons');
const btnPlayPause = document.getElementById('btn-play-pause');
const btnPrevFrame = document.getElementById('btn-prev-frame');
const btnNextFrame = document.getElementById('btn-next-frame');
const frameReadout = document.getElementById('frame-readout');
const btnResetForm = document.getElementById('btn-reset-form');

const sliderSitting = document.getElementById('slider-sitting');
const sliderLongTail = document.getElementById('slider-longtail');
const sliderPose = document.getElementById('slider-pose');
const sliderScale = document.getElementById('slider-scale');

const valSitting = document.getElementById('val-sitting');
const valLongTail = document.getElementById('val-longtail');
const valPose = document.getElementById('val-pose');
const valScale = document.getElementById('val-scale');

const toggleTrail = document.getElementById('toggle-trail');
const toggleCom = document.getElementById('toggle-com');
const toggleHelper = document.getElementById('toggle-helper');

const hudPace = document.getElementById('hud-pace');
const hudSpm = document.getElementById('hud-spm');
const hudSpeed = document.getElementById('hud-speed');
const hudOffset = document.getElementById('hud-offset');

// Populate pace preset buttons
PACE_ORDER.forEach((id) => {
  const preset = PACE_PRESETS[id];
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `pill-btn${id === state.paceId ? ' active' : ''}`;
  btn.dataset.pace = id;
  btn.textContent = preset.label;
  btn.addEventListener('click', () => {
    state.paceId = id;
    guides.clearTrails();
    updatePaceButtons();
    updateTelemetryHud(0);
  });
  paceButtonsEl.appendChild(btn);
});

function updatePaceButtons() {
  paceButtonsEl.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.pace === state.paceId);
  });
}

function updateCameraButtons() {
  cameraButtonsEl.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === state.cameraMode);
  });
}

function updateSpeedButtons() {
  speedButtonsEl.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.speed) === state.playbackSpeed);
  });
}

const FRAMES_PER_CYCLE = 60;
let pendingTrailRecord = false;

function setPlaying(playing) {
  state.isPlaying = playing;
  btnPlayPause.textContent = state.isPlaying ? '暫停 (Space)' : '播放 (Space)';
  btnPlayPause.classList.toggle('paused', !state.isPlaying);
}

function togglePlayback() {
  setPlaying(!state.isPlaying);
}

function stepFrame(dir) {
  if (state.isPlaying) {
    setPlaying(false);
  }
  const stepPhase = 1 / FRAMES_PER_CYCLE;
  state.phase = (((state.phase + dir * stepPhase) % 1) + 1) % 1;

  const preset = PACE_PRESETS[state.paceId];
  const effectiveSpm = preset.cadenceSpm + state.poseMethod * 4;
  const cyclesPerSec = effectiveSpm / 120;
  const stepDt = (dir * stepPhase) / cyclesPerSec;
  labEnv.update(stepDt, preset.speedMs);

  if (dir > 0) {
    pendingTrailRecord = state.showTrail;
  } else {
    guides.popTrailStep();
  }
}

// Camera buttons
cameraButtonsEl.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => setCameraMode(btn.dataset.cam));
});

// Speed buttons
speedButtonsEl.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.playbackSpeed = Number(btn.dataset.speed);
    updateSpeedButtons();
  });
});

btnPlayPause.addEventListener('click', togglePlayback);
btnPrevFrame.addEventListener('click', () => stepFrame(-1));
btnNextFrame.addEventListener('click', () => stepFrame(1));

// Posture & scale sliders
sliderSitting.addEventListener('input', () => {
  state.sittingRun = Number(sliderSitting.value) / 100;
  valSitting.textContent = `${sliderSitting.value}%`;
});

sliderLongTail.addEventListener('input', () => {
  state.longTail = Number(sliderLongTail.value) / 100;
  valLongTail.textContent = `${sliderLongTail.value}%`;
});

sliderPose.addEventListener('input', () => {
  state.poseMethod = Number(sliderPose.value) / 100;
  valPose.textContent = `${sliderPose.value}%`;
});

sliderScale.addEventListener('input', () => {
  state.scale = Number(sliderScale.value);
  valScale.textContent = `${state.scale.toFixed(2)}x`;
  rig.setScale(state.scale);
  controls.target.y = 0.92 * state.scale;
  guides.clearTrails();
});

btnResetForm.addEventListener('click', () => {
  state.sittingRun = 0;
  state.longTail = 0;
  state.poseMethod = 0;
  sliderSitting.value = '0';
  sliderLongTail.value = '0';
  sliderPose.value = '0';
  valSitting.textContent = '0%';
  valLongTail.textContent = '0%';
  valPose.textContent = '0%';
  guides.clearTrails();
});

// Visual guide toggles
toggleTrail.addEventListener('change', () => {
  state.showTrail = toggleTrail.checked;
  guides.setTrailVisible(state.showTrail);
  if (!state.showTrail) guides.clearTrails();
});

toggleCom.addEventListener('change', () => {
  state.showCom = toggleCom.checked;
  guides.setComVisible(state.showCom);
});

toggleHelper.addEventListener('change', () => {
  state.showHelper = toggleHelper.checked;
  rig.skeletonHelper.visible = state.showHelper;
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayback();
  } else if (e.key === 'ArrowLeft' || e.key === ',') {
    e.preventDefault();
    stepFrame(-1);
  } else if (e.key === 'ArrowRight' || e.key === '.') {
    e.preventDefault();
    stepFrame(1);
  } else if (e.key === '1') {
    setCameraMode('side');
  } else if (e.key === '2') {
    setCameraMode('front');
  } else if (e.key === '3') {
    setCameraMode('free');
  }
});

// Resize handler
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function updateTelemetryHud(leadFootOffsetCm) {
  const preset = PACE_PRESETS[state.paceId];
  // Pose Method gently nudges cadence slightly higher/crisper when enabled
  const effectiveSpm = Math.round(preset.cadenceSpm + state.poseMethod * 4);
  hudPace.textContent = preset.paceDisplay;
  hudSpm.textContent = `${effectiveSpm} SPM`;
  hudSpeed.textContent = preset.speedKmh > 0 ? `${preset.speedKmh.toFixed(1)} km/h` : '0.0 km/h (原地)';

  const sign = leadFootOffsetCm > 0 ? '+' : '';
  hudOffset.textContent = `${sign}${leadFootOffsetCm} cm`;
}

// Animation Loop
let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);

  const rawDt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  const preset = PACE_PRESETS[state.paceId];
  const effectiveSpm = preset.cadenceSpm + state.poseMethod * 4;
  // 1 full gait cycle = 2 steps (Left + Right), so cycles/sec = SPM / 120
  const cyclesPerSec = effectiveSpm / 120;

  const simDt = state.isPlaying ? rawDt * state.playbackSpeed : 0;
  if (simDt > 0) {
    state.phase = (state.phase + cyclesPerSec * simDt) % 1;
    labEnv.update(simDt, preset.speedMs);
  }

  // Always re-solve pose (even while paused) so sliders react immediately
  const pose = solveRunningPose(state.phase, {
    paceId: state.paceId,
    sittingRun: state.sittingRun,
    longTail: state.longTail,
    poseMethod: state.poseMethod
  });
  rig.applyPose(pose);

  const telemetry = rig.getTelemetryPoints();
  const shouldRecordTrail = (simDt > 0 && state.showTrail) || pendingTrailRecord;
  pendingTrailRecord = false;
  guides.update(telemetry, shouldRecordTrail);
  updateTelemetryHud(telemetry.leadFootOffsetCm);

  const frameIndex = (Math.round(state.phase * FRAMES_PER_CYCLE) % FRAMES_PER_CYCLE) + 1;
  frameReadout.textContent = `${String(frameIndex).padStart(2, '0')} / ${FRAMES_PER_CYCLE} 格`;

  // Smooth camera preset transition
  if (camTransition) {
    camTransition.progress = Math.min(1, camTransition.progress + rawDt * 2.6);
    const ease = 1 - Math.pow(1 - camTransition.progress, 3);
    camera.position.lerpVectors(camTransition.startPos, camTransition.endPos, ease);
    controls.target.lerpVectors(camTransition.startTarget, camTransition.endTarget, ease);
    if (camTransition.progress >= 1) {
      camTransition = null;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

// Initialize initial frame & start loop
updateTelemetryHud(0);
requestAnimationFrame(animate);
