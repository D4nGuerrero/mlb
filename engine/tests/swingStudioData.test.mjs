import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, copyMotion, keyIndex, upsertKey, deleteKey, validateMotion, sourceText, displayValue, rawValue, mirroredYawDelta, mirroredPositionDelta } from './swingStudioData.mjs';
const fixture = () => {
  const m = { name: 'Corey Seager', hand: 'L', height: 6.3, rearToe: 3.4 };
  for (const name of Object.keys(TRACKS)) m[name] = [[-0.5, ...TRACKS[name].fields.map(([, ,lo,hi]) => (lo+hi)/2)]];
  m.gather = [[-0.5,-2,4,2],[-0.15,-2,4,2]];
  m.launch = [[-0.1,-2,4,1]];
  m.follow = [[0.1,-2,4,1]];
  m.leadPivot = [[0,0,0,0]];
  m.leadFoot = [[-0.5,-3,.2,1],[-0.1,-3,.2,-1]];
  m.barrel = [[-0.5,180,45,0],[0,0,0,0]];
  return m;
};
test('upsert preserves ordering and replaces matching timestamps', () => {
 const m = fixture(); upsertKey(m,'turns',-.6,[1,2,.1]); upsertKey(m,'turns',-.6,[2,3,.2]);
 assert.equal(m.turns.length,2); assert.deepEqual(m.turns[0],[-.6,2,3,.2]); assert.equal(keyIndex(m.turns,-.6),0);
 assert.equal(deleteKey(m,'turns',-.6),true); assert.equal(deleteKey(m,'turns',-.5),false);
});
test('phase boundaries and contact are protected', () => {
 const m=fixture(); assert.throws(()=>upsertKey(m,'launch',0,[1,2,3])); assert.throws(()=>upsertKey(m,'barrel',0,[1,2,0]));
 assert.equal(deleteKey(m,'gather',-.15),false); assert.equal(deleteKey(m,'leadFoot',-.1),false);
});
test('unit conversions and left-handed mirror', () => {
 assert.ok(Math.abs(rawValue(displayValue(1.97,'rad'),'rad')-1.97)<1e-12);
 assert.equal(rawValue(35,'fraction'),.35); assert.deepEqual(mirroredPositionDelta([1,2,3]),[-1,2,3]); assert.equal(mirroredYawDelta(1),-1);
});
test('validated source round trips, drafts are isolated, malformed input rejected', () => {
 const m=fixture(); assert.deepEqual(validateMotion(m),m); assert.notEqual(copyMotion(m).hips,m.hips);
 assert.ok(sourceText(m).includes('export const seager: BattingMotion'));
 m.hips.push(m.hips[0]); assert.throws(()=>validateMotion(m));
});
