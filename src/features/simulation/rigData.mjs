// Shared, serializable anatomical pose correction tracks.
// Offsets use feet and degrees in the reference player's local joint frame.
export const RIG_PARTS = [
  ['pelvis','Pelvis'], ['chest','Chest / spine'], ['head','Head / neck'],
  ['rightShoulder','Right shoulder / upper arm'], ['rightElbow','Right elbow / forearm'], ['rightWrist','Right wrist / hand'],
  ['leftShoulder','Left shoulder / upper arm'], ['leftElbow','Left elbow / forearm'], ['leftWrist','Left wrist / hand'],
  ['rightHip','Right hip / thigh'], ['rightKnee','Right knee / shin'], ['rightAnkle','Right ankle / foot'],
  ['leftHip','Left hip / thigh'], ['leftKnee','Left knee / shin'], ['leftAnkle','Left ankle / foot'],
  ['bat','Bat / grip'],
];
export const rigKey = (part, mode) => part + ':' + mode;
export const RIG_TRACKS = Object.fromEntries(RIG_PARTS.flatMap(([part,label]) =>
  ['move','rotate'].map(mode => [rigKey(part,mode), {
    label: label + (mode==='move'?' · move':' · rotate'),
    part, mode,
    fields: ['X','Y','Z'].map(axis => [axis, mode==='move'?'ft':'deg', mode==='move'?-3:-180, mode==='move'?3:180, mode==='move'?.01:1]),
  }])
));
export const isRigTrack = name => Object.hasOwn(RIG_TRACKS,name);
export function rigValues(rows,t){
  if(!rows?.length)return [0,0,0];
  // Sparse corrections fade back to the procedural baseline over 80 ms.
  const first=rows[0],last=rows.at(-1);
  if(t<first[0]-.08||t>last[0]+.08)return [0,0,0];
  const keys=[[first[0]-.08,0,0,0],...rows,[last[0]+.08,0,0,0]];
  const i=keys.findIndex(k=>k[0]>=t);
  if(i<=0)return [0,0,0];
  const a=keys[i-1],b=keys[i],u=(t-a[0])/(b[0]-a[0]),s=u*u*(3-2*u);
  return [1,2,3].map(j=>a[j]+(b[j]-a[j])*s);
}
export function validateRig(rig){
  if(rig===undefined)return undefined;
  if(!rig||typeof rig!=='object'||Array.isArray(rig))throw Error('Invalid anatomical correction tracks.');
  const out={};
  for(const [name,rows] of Object.entries(rig)){
    if(!isRigTrack(name)||!Array.isArray(rows)||rows.length>2000)throw Error('Invalid anatomical track: '+name);
    const limit=RIG_TRACKS[name].mode==='move'?3:180;
    for(let i=0;i<rows.length;i++){
      const k=rows[i];
      if(!Array.isArray(k)||k.length!==4||!k.every(Number.isFinite)||Math.abs(k[0])>1||(i&&k[0]-rows[i-1][0]<.0000005)||k.slice(1).some(x=>Math.abs(x)>limit))throw Error('Invalid anatomical key: '+name);
    }
    if(rows.length)out[name]=rows.map(k=>k.slice());
  }
  return out;
}
export function validateLocks(locks){
  if(locks===undefined)return undefined;
  if(!locks||typeof locks!=='object'||Array.isArray(locks))throw Error('Invalid pose locks.');
  const out={};
  for(const [name,value] of Object.entries(locks)){
    if(!['hands','rightFoot','leftFoot','ikTargets'].includes(name)||typeof value!=='boolean')throw Error('Invalid pose lock: '+name);
    if(value)out[name]=true;
  }
  return out;
}
