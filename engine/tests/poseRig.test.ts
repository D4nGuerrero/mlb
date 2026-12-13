import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { applyRig, rigFrames } from '../../src/features/simulation/poseRig.ts';
import { batterPose } from '../../src/features/simulation/play3d.ts';
import { seager } from '../../src/features/simulation/batting.ts';
import { arrival } from '../../src/features/simulation/motion.ts';
import type { RigTracks } from '../../src/features/simulation/poseRig.ts';
import { armJoints, hipOf, kneeOf } from '../../src/features/simulation/athlete.ts';

const time=-.09;
const pitch={x:.03,z:3.14,mph:93,call:'In play'} as Parameters<typeof batterPose>[0] & NonNullable<Parameters<typeof batterPose>[0]>;
const baseline=()=>batterPose(pitch,arrival(pitch)+time,true,false,true,seager);
const near=(a:Vector3,b:Vector3)=>assert.ok(a.distanceTo(b)<1e-6, 'expected matching positions');
const track=(name:string,xyz:[number,number,number]):RigTracks=>({[name]:[[time,...xyz]]});

test('empty and zero corrections preserve the exact procedural pose',()=>{
 const s=baseline();
 assert.equal(applyRig(s,undefined,undefined,time),s);
 assert.equal(applyRig(s,track('head:rotate',[0,0,0]),undefined,time),s);
});
test('shoulder rotation propagates to elbow and wrist without changing segment lengths',()=>{
 const s=baseline(),before=rigFrames(s).frames;
 const corrected=applyRig(s,track('rightShoulder:rotate',[30,0,0]),undefined,time);
 const after=rigFrames(corrected).frames;
 near(before.rightShoulder.position,after.rightShoulder.position);
 assert.ok(before.rightElbow.position.distanceTo(after.rightElbow.position)>.01);
 assert.ok(before.rightWrist.position.distanceTo(after.rightWrist.position)>.01);
 for(const [a,b] of [['rightShoulder','rightElbow'],['rightElbow','rightWrist']]){
  assert.ok(Math.abs(before[a].position.distanceTo(before[b].position)-after[a].position.distanceTo(after[b].position))<1e-6);
 }
 near(before.leftWrist.position,after.leftWrist.position);
 near(armJoints(corrected.pose)[0].elbow,after.rightElbow.position);
});
test('forearm axial twist changes wrist orientation without translating its center',()=>{
 const s=baseline(),before=rigFrames(s).frames;
 const after=rigFrames(applyRig(s,track('rightElbow:rotate',[0,45,0]),undefined,time)).frames;
 near(before.rightWrist.position,after.rightWrist.position);
 assert.ok(before.rightWrist.rotation.angleTo(after.rightWrist.rotation)>.1);
});
test('pelvis rotation with foot lock holds the procedural ankle and overlay joints agree',()=>{
 const s=baseline(),before=rigFrames(s).frames;
 const corrected=applyRig(s,track('pelvis:rotate',[0,12,0]),{rightFoot:true},time);
 const after=rigFrames(corrected).frames;
 near(before.rightAnkle.position,after.rightAnkle.position);
 near(hipOf(corrected.pose,0),after.rightHip.position);
 near(kneeOf(corrected.pose,0,hipOf(corrected.pose,0)),after.rightKnee.position);
});
test('bat translation moves locked hands with the handle',()=>{
 const s=baseline(),before=rigFrames(s).frames;
 const corrected=applyRig(s,track('bat:move',[.05,0,0]),{hands:true},time);
 const delta=corrected.grip.clone().sub(s.grip);
 const after=rigFrames(corrected).frames;
 for(const side of ['right','left'])near(before[side+'Wrist'].position.clone().add(delta),after[side+'Wrist'].position);
});
test('saved corrections are consumed by batterPose for the reference batting side',()=>{
 const s=baseline();
 const edited=batterPose(pitch,arrival(pitch)+time,true,false,true,{...seager,rig:track('head:rotate',[0,0,20])});
 assert.ok(edited.pose.rig);
 assert.ok(rigFrames(s).frames.head.rotation.angleTo(rigFrames(edited).frames.head.rotation)>.1);
});
