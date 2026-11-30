import * as THREE from 'three';

const TRAIL_CAPACITY = 96;

/**
 * Manages toggleable biomechanical overlays:
 * - Left & Right heel motion trails with fading vertex-color gradient
 * - Center of Mass (COM) vertical plumb line and ground projection reticle
 */
export class VisualGuides {
  constructor() {
    this.group = new THREE.Group();
    this.trailVisible = true;
    this.comVisible = true;

    this._trailL = this._createTrail(new THREE.Color(0x38bdf8));
    this._trailR = this._createTrail(new THREE.Color(0xfb923c));
    this.trailGroup = new THREE.Group();
    this.trailGroup.add(this._trailL.line, this._trailR.line);
    this.group.add(this.trailGroup);

    this.comGroup = this._createComGuide();
    this.group.add(this.comGroup);
  }

  _createTrail(baseColor) {
    const positions = new Float32Array(TRAIL_CAPACITY * 3);
    const colors = new Float32Array(TRAIL_CAPACITY * 3);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setDrawRange(0, 0);

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92
    });
    const line = new THREE.Line(geom, mat);
    line.frustumCulled = false;

    return {
      line,
      geom,
      positions,
      colors,
      baseColor,
      points: []
    };
  }

  _pushTrailPoint(trail, worldPos) {
    trail.points.push(worldPos.clone());
    if (trail.points.length > TRAIL_CAPACITY) {
      trail.points.shift();
    }

    const count = trail.points.length;
    for (let i = 0; i < count; i++) {
      const p = trail.points[i];
      const idx = i * 3;
      trail.positions[idx] = p.x;
      trail.positions[idx + 1] = p.y;
      trail.positions[idx + 2] = p.z;

      // Fade brightness from oldest (0.08) to newest (1.0)
      const alpha = 0.08 + 0.92 * (i / Math.max(1, count - 1));
      trail.colors[idx] = trail.baseColor.r * alpha;
      trail.colors[idx + 1] = trail.baseColor.g * alpha;
      trail.colors[idx + 2] = trail.baseColor.b * alpha;
    }

    trail.geom.attributes.position.needsUpdate = true;
    trail.geom.attributes.color.needsUpdate = true;
    trail.geom.setDrawRange(0, count);
  }

  _popTrailPoint(trail) {
    if (trail.points.length === 0) return;
    trail.points.pop();
    const count = trail.points.length;
    for (let i = 0; i < count; i++) {
      const p = trail.points[i];
      const idx = i * 3;
      trail.positions[idx] = p.x;
      trail.positions[idx + 1] = p.y;
      trail.positions[idx + 2] = p.z;

      const alpha = 0.08 + 0.92 * (i / Math.max(1, count - 1));
      trail.colors[idx] = trail.baseColor.r * alpha;
      trail.colors[idx + 1] = trail.baseColor.g * alpha;
      trail.colors[idx + 2] = trail.baseColor.b * alpha;
    }
    trail.geom.attributes.position.needsUpdate = true;
    trail.geom.attributes.color.needsUpdate = true;
    trail.geom.setDrawRange(0, count);
  }

  popTrailStep() {
    this._popTrailPoint(this._trailL);
    this._popTrailPoint(this._trailR);
  }

  _createComGuide() {
    const comGroup = new THREE.Group();

    // Vertical reference line from above COM down to y = 0.005
    const lineGeom = new THREE.BufferGeometry();
    const linePos = new Float32Array(6);
    lineGeom.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    const lineMat = new THREE.LineDashedMaterial({
      color: 0x22c55e,
      dashSize: 0.05,
      gapSize: 0.03,
      transparent: true,
      opacity: 0.9
    });
    this._comLine = new THREE.Line(lineGeom, lineMat);
    comGroup.add(this._comLine);

    // COM sphere indicator
    this._comDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85 })
    );
    comGroup.add(this._comDot);

    // Ground projection target reticle
    const ringGeom = new THREE.RingGeometry(0.045, 0.068, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85
    });
    this._comRing = new THREE.Mesh(ringGeom, ringMat);
    this._comRing.rotation.x = -Math.PI / 2;
    comGroup.add(this._comRing);

    // Crosshair lines at ground projection
    const crossGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.11, 0, 0),
      new THREE.Vector3(0.11, 0, 0),
      new THREE.Vector3(0, 0, -0.11),
      new THREE.Vector3(0, 0, 0.11)
    ]);
    this._comCross = new THREE.LineSegments(
      crossGeom,
      new THREE.LineBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.65 })
    );
    comGroup.add(this._comCross);

    return comGroup;
  }

  setTrailVisible(visible) {
    this.trailVisible = visible;
    this.trailGroup.visible = visible;
  }

  setComVisible(visible) {
    this.comVisible = visible;
    this.comGroup.visible = visible;
  }

  clearTrails() {
    this._trailL.points.length = 0;
    this._trailR.points.length = 0;
    this._trailL.geom.setDrawRange(0, 0);
    this._trailR.geom.setDrawRange(0, 0);
  }

  update(telemetry, recordTrail) {
    if (recordTrail) {
      this._pushTrailPoint(this._trailL, telemetry.heelL);
      this._pushTrailPoint(this._trailR, telemetry.heelR);
    }

    const { com } = telemetry;
    const posAttr = this._comLine.geometry.attributes.position;
    posAttr.setXYZ(0, com.x, com.y + 0.14, com.z);
    posAttr.setXYZ(1, com.x, 0.005, com.z);
    posAttr.needsUpdate = true;
    this._comLine.computeLineDistances();

    this._comDot.position.copy(com);
    this._comRing.position.set(com.x, 0.006, com.z);
    this._comCross.position.set(com.x, 0.007, com.z);
  }
}
