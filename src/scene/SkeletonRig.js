import * as THREE from 'three';

const COLORS = {
  center: 0xe2e8f0,
  pelvis: 0xfacc15,
  left: 0x38bdf8,   // Sky cyan for Left side
  right: 0xfb923c   // Warm coral for Right side
};

/**
 * Builds an articulated human running skeleton using THREE.Bone + THREE.SkeletonHelper,
 * enriched with joint spheres, heel markers, and subtle orientation cues.
 */
export class SkeletonRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'RunnerRigRoot';

    this.bones = {};
    this.markers = {};

    this._buildBones();
    this._buildSkeletonHelper();
    this._buildJointVisuals();

    this._tmpVec = new THREE.Vector3();
    this._heelLWorld = new THREE.Vector3();
    this._heelRWorld = new THREE.Vector3();
    this._comWorld = new THREE.Vector3();
  }

  _createBone(name, parent, x, y, z) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    if (parent) {
      parent.add(bone);
    } else {
      this.root.add(bone);
    }
    this.bones[name] = bone;
    return bone;
  }

  _buildBones() {
    // Central chain
    const pelvis = this._createBone('Pelvis', null, 0, 0.94, 0);
    const spine = this._createBone('Spine', pelvis, 0, 0.11, 0);
    const chest = this._createBone('Chest', spine, 0, 0.21, 0);
    const head = this._createBone('Head', chest, 0, 0.22, 0);
    // End bone so SkeletonHelper draws the head/neck segment
    this._createBone('HeadTop', head, 0, 0.18, 0.02);

    // Left arm
    const shoulderL = this._createBone('ShoulderL', chest, 0.19, 0.15, 0);
    const elbowL = this._createBone('ElbowL', shoulderL, 0, -0.28, 0);
    this._createBone('WristL', elbowL, 0, -0.25, 0);

    // Right arm
    const shoulderR = this._createBone('ShoulderR', chest, -0.19, 0.15, 0);
    const elbowR = this._createBone('ElbowR', shoulderR, 0, -0.28, 0);
    this._createBone('WristR', elbowR, 0, -0.25, 0);

    // Left leg
    const hipL = this._createBone('HipL', pelvis, 0.10, -0.02, 0);
    const kneeL = this._createBone('KneeL', hipL, 0, -0.43, 0);
    const ankleL = this._createBone('AnkleL', kneeL, 0, -0.42, 0);
    this._createBone('FootL', ankleL, 0, -0.055, 0.16);

    // Right leg
    const hipR = this._createBone('HipR', pelvis, -0.10, -0.02, 0);
    const kneeR = this._createBone('KneeR', hipR, 0, -0.43, 0);
    const ankleR = this._createBone('AnkleR', kneeR, 0, -0.42, 0);
    this._createBone('FootR', ankleR, 0, -0.055, 0.16);

    this.skeleton = new THREE.Skeleton(Object.values(this.bones));
  }

  _buildSkeletonHelper() {
    this.skeletonHelper = new THREE.SkeletonHelper(this.bones.Pelvis);
    this.skeletonHelper.material.linewidth = 2;
    this.skeletonHelper.material.transparent = true;
    this.skeletonHelper.material.opacity = 0.95;
    this.root.add(this.skeletonHelper);
  }

  _addJointSphere(bone, radius, color) {
    const geom = new THREE.SphereGeometry(radius, 16, 12);
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.15
    });
    const mesh = new THREE.Mesh(geom, mat);
    bone.add(mesh);
    return mesh;
  }

  _buildJointVisuals() {
    const b = this.bones;

    // Central joints
    this._addJointSphere(b.Pelvis, 0.036, COLORS.pelvis);
    this._addJointSphere(b.Spine, 0.024, COLORS.center);
    this._addJointSphere(b.Chest, 0.028, COLORS.center);
    this._addJointSphere(b.Head, 0.022, COLORS.center);

    // Subtle pelvis tilt bar & forward direction arrow on Pelvis (makes posterior/anterior tilt obvious)
    const pelvisBarGeom = new THREE.BoxGeometry(0.24, 0.018, 0.08);
    const pelvisBarMat = new THREE.MeshStandardMaterial({
      color: COLORS.pelvis,
      transparent: true,
      opacity: 0.45,
      roughness: 0.4
    });
    const pelvisBar = new THREE.Mesh(pelvisBarGeom, pelvisBarMat);
    b.Pelvis.add(pelvisBar);

    // Head wireframe shell + forward gaze indicator
    const headShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 16, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.center,
        wireframe: true,
        transparent: true,
        opacity: 0.28
      })
    );
    headShell.position.set(0, 0.11, 0.01);
    b.Head.add(headShell);

    const gazeTick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    gazeTick.rotation.x = Math.PI / 2;
    gazeTick.position.set(0, 0.10, 0.11);
    b.Head.add(gazeTick);

    // Left arm & leg joints
    this._addJointSphere(b.ShoulderL, 0.025, COLORS.left);
    this._addJointSphere(b.ElbowL, 0.021, COLORS.left);
    this._addJointSphere(b.WristL, 0.018, COLORS.left);
    this._addJointSphere(b.HipL, 0.027, COLORS.left);
    this._addJointSphere(b.KneeL, 0.026, COLORS.left);
    this._addJointSphere(b.AnkleL, 0.022, COLORS.left);
    this._addJointSphere(b.FootL, 0.018, COLORS.left);

    // Right arm & leg joints
    this._addJointSphere(b.ShoulderR, 0.025, COLORS.right);
    this._addJointSphere(b.ElbowR, 0.021, COLORS.right);
    this._addJointSphere(b.WristR, 0.018, COLORS.right);
    this._addJointSphere(b.HipR, 0.027, COLORS.right);
    this._addJointSphere(b.KneeR, 0.026, COLORS.right);
    this._addJointSphere(b.AnkleR, 0.022, COLORS.right);
    this._addJointSphere(b.FootR, 0.018, COLORS.right);

    // Heel markers & foot sole plates for accurate heel trails and ground contact checking
    this.markers.heelL = this._createHeelMarker(b.AnkleL, COLORS.left);
    this.markers.heelR = this._createHeelMarker(b.AnkleR, COLORS.right);
    this.markers.toeL = this._createSoleCheckPoint(b.FootL);
    this.markers.toeR = this._createSoleCheckPoint(b.FootR);

    this._addFootSoleBar(b.AnkleL, COLORS.left);
    this._addFootSoleBar(b.AnkleR, COLORS.right);
  }

  _createHeelMarker(ankleBone, color) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 12, 10),
      new THREE.MeshBasicMaterial({ color })
    );
    marker.position.set(0, -0.055, -0.045);
    ankleBone.add(marker);
    return marker;
  }

  _createSoleCheckPoint(footBone) {
    const pt = new THREE.Object3D();
    pt.position.set(0, -0.01, 0.02);
    footBone.add(pt);
    return pt;
  }

  _addFootSoleBar(ankleBone, color) {
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.02, 0.23),
      new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: 0.55,
        roughness: 0.5
      })
    );
    sole.position.set(0, -0.055, 0.065);
    ankleBone.add(sole);
  }

  setScale(scale) {
    this.root.scale.setScalar(scale);
  }

  /**
   * Applies solved joint rotations/positions and prevents feet from clipping below y=0.
   */
  applyPose(pose) {
    const b = this.bones;

    b.Pelvis.position.set(0, pose.pelvisY, pose.pelvisZ);
    b.Pelvis.rotation.set(pose.pelvisX, pose.pelvisYRot, pose.pelvisZRot, 'YXZ');

    b.Spine.rotation.set(pose.spineX, pose.spineYRot, 0, 'YXZ');
    b.Chest.rotation.set(pose.chestX, pose.chestYRot, 0, 'YXZ');
    b.Head.rotation.set(pose.headX, 0, 0);

    b.ShoulderL.rotation.set(pose.shoulderLX, 0, pose.shoulderLZ);
    b.ShoulderR.rotation.set(pose.shoulderRX, 0, pose.shoulderRZ);
    b.ElbowL.rotation.set(pose.elbowLX, 0, 0);
    b.ElbowR.rotation.set(pose.elbowRX, 0, 0);

    b.HipL.rotation.set(pose.legL.hipX, 0, pose.legL.hipZ);
    b.KneeL.rotation.set(pose.legL.kneeX, 0, 0);
    b.AnkleL.rotation.set(pose.legL.ankleX, 0, 0);

    b.HipR.rotation.set(pose.legR.hipX, 0, pose.legR.hipZ);
    b.KneeR.rotation.set(pose.legR.kneeX, 0, 0);
    b.AnkleR.rotation.set(pose.legR.ankleX, 0, 0);

    // Update world matrices to check ground clearance
    this.root.updateMatrixWorld(true);

    const checkPoints = [
      this.markers.heelL,
      this.markers.heelR,
      this.markers.toeL,
      this.markers.toeR
    ];
    let minWorldY = Infinity;
    for (const pt of checkPoints) {
      pt.getWorldPosition(this._tmpVec);
      if (this._tmpVec.y < minWorldY) {
        minWorldY = this._tmpVec.y;
      }
    }

    const scale = this.root.scale.y || 1;
    const minClearance = 0.012 * scale;
    if (minWorldY < minClearance) {
      b.Pelvis.position.y += (minClearance - minWorldY) / scale;
      this.root.updateMatrixWorld(true);
    }
  }

  /**
   * Returns world positions for Center of Mass (approx pelvis + lower spine) and left/right heels.
   */
  getTelemetryPoints() {
    this.bones.Pelvis.getWorldPosition(this._comWorld);
    // Offset slightly upward toward anatomical COM (roughly S2-L5 / lower abdomen)
    this._comWorld.y += 0.05 * (this.root.scale.y || 1);

    this.markers.heelL.getWorldPosition(this._heelLWorld);
    this.markers.heelR.getWorldPosition(this._heelRWorld);

    // Also compute foot horizontal offsets relative to COM Z for HUD readout
    const footL = this._tmpVec.setFromMatrixPosition(this.bones.AnkleL.matrixWorld).z - this._comWorld.z;
    const footR = new THREE.Vector3().setFromMatrixPosition(this.bones.AnkleR.matrixWorld).z - this._comWorld.z;

    return {
      com: this._comWorld,
      heelL: this._heelLWorld,
      heelR: this._heelRWorld,
      leadFootOffsetCm: Math.round(Math.max(footL, footR) * 100)
    };
  }
}
