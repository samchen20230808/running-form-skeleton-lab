import * as THREE from 'three';

/**
 * Creates the motion-lab floor grid and an animated treadmill belt
 * whose scroll speed synchronizes with the active running pace.
 */
export class LabEnvironment {
  constructor() {
    this.group = new THREE.Group();
    this.beltOffset = 0;

    this._buildLights();
    this._buildFloorGrid();
    this._buildTreadmill();
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 1.15);
    this.group.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.45);
    key.position.set(3.5, 5.5, 4.0);
    this.group.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.75);
    rim.position.set(-4.0, 3.0, -3.5);
    this.group.add(rim);
  }

  _buildFloorGrid() {
    const grid = new THREE.GridHelper(16, 32, 0x334155, 0x1e293b);
    grid.position.y = -0.025;
    this.group.add(grid);

    // Subtle matte lab floor plane under the grid
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x090f1a,
      roughness: 0.95,
      metalness: 0.05
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.028;
    this.group.add(floor);
  }

  _createBeltTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Belt dark surface
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle longitudinal lane lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(canvas.width * 0.5, 0);
    ctx.lineTo(canvas.width * 0.5, canvas.height);
    ctx.stroke();

    // Transverse treadmill belt slats & tick marks
    const rows = 8;
    const step = canvas.height / rows;
    for (let i = 0; i < rows; i++) {
      const y = i * step;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(148, 163, 184, 0.18)' : 'rgba(148, 163, 184, 0.08)';
      ctx.fillRect(10, y, canvas.width - 20, 4);

      // Edge distance ticks
      ctx.fillStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.fillRect(12, y + 6, 16, 3);
      ctx.fillRect(canvas.width - 28, y + 6, 16, 3);
    }

    // Direction chevrons pointing +Z (canvas top = -v or +v depending on UV, verified below)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const cy = i * (canvas.height / 4) + 56;
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.36, cy + 16);
      ctx.lineTo(canvas.width * 0.5, cy);
      ctx.lineTo(canvas.width * 0.64, cy + 16);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 2.5);
    tex.anisotropy = 4;
    return tex;
  }

  _buildTreadmill() {
    this.beltLength = 2.6;
    this.beltWidth = 0.92;

    this.beltTexture = this._createBeltTexture();
    const beltGeom = new THREE.PlaneGeometry(this.beltWidth, this.beltLength);
    const beltMat = new THREE.MeshStandardMaterial({
      map: this.beltTexture,
      roughness: 0.75,
      metalness: 0.1
    });
    const belt = new THREE.Mesh(beltGeom, beltMat);
    belt.rotation.x = -Math.PI / 2;
    belt.position.y = 0.001;
    this.group.add(belt);

    // Side rails & frame
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.55
    });
    const railGeom = new THREE.BoxGeometry(0.06, 0.04, this.beltLength + 0.12);
    const railL = new THREE.Mesh(railGeom, railMat);
    railL.position.set(this.beltWidth / 2 + 0.035, -0.005, 0);
    const railR = new THREE.Mesh(railGeom, railMat);
    railR.position.set(-this.beltWidth / 2 - 0.035, -0.005, 0);
    this.group.add(railL, railR);

    // End rollers / deck base
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(this.beltWidth + 0.12, 0.025, this.beltLength + 0.14),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 })
    );
    deck.position.y = -0.014;
    this.group.add(deck);

    // Glowing +Z running direction indicator at front of treadmill
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 });
    const frontBar = new THREE.Mesh(new THREE.BoxGeometry(this.beltWidth * 0.5, 0.004, 0.025), arrowMat);
    frontBar.position.set(0, 0.003, this.beltLength / 2 + 0.035);
    this.group.add(frontBar);
  }

  /**
   * Advances treadmill belt scroll backward (-Z) based on pace speed (m/s).
   */
  update(dt, speedMs) {
    if (speedMs <= 0 || dt === 0) return;
    // Texture repeats 2.5 times across beltLength (2.6m) -> 1 texture tile = 2.6 / 2.5 = 1.04m
    const tileMeters = this.beltLength / 2.5;
    this.beltOffset = (((this.beltOffset + (speedMs * dt) / tileMeters) % 1) + 1) % 1;
    // Increasing offset.y scrolls UV toward -Z on PlaneGeometry rotated -PI/2 around X
    this.beltTexture.offset.y = this.beltOffset;
  }
}
