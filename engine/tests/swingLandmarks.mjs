import { Euler, Quaternion } from 'three';
import { headCenter } from '../../src/features/simulation/athlete.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';
import { joints, landmarkIds, landmarks, pixels } from './seagerReference.mjs';

export const landmarkNames = [
  ['leadAnkle','Lead ankle'], ['rearAnkle','Rear ankle'], ['leadKnee','Lead knee'],
  ['rearHeel','Rear heel'], ['rearToe','Rear toe'],
  ['rearKnee','Rear knee'], ['leadHip','Lead hip'], ['rearHip','Rear hip'],
  ['leadShoulder','Lead shoulder'], ['rearShoulder','Rear shoulder'],
  ['leadElbow','Lead elbow'], ['rearElbow','Rear elbow'], ['leadHand','Lead hand'],
  ['rearHand','Rear hand'], ['helmet','Helmet center (approx.)'],
  ['grip','Grip center'], ['barrel','Barrel tip'],
];
const storage = 'mlb.swing-studio.landmarks.v1';
const names = new Set(landmarkNames.map(([id])=>id));
function validPoint(p){return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<=1280&&p[1]>=0&&p[1]<=720;}
function base(angle, frame){
  const row=landmarks(angle).find(k=>k[0]===frame);
  const ids=landmarkIds[angle.points] ?? [];
  return Object.fromEntries(ids.flatMap((id,i)=>row?.[i+1]?[[id,row[i+1]]]:[]));
}
export function createObservations(){
  let custom={};
  try{const raw=JSON.parse(localStorage.getItem(storage)||'{}');if(raw&&typeof raw==='object')custom=raw;}catch{}
  const key=(angle,frame)=>angle.name+':'+frame;
  function set(angle,frame,id,p){
    if(!names.has(id)||(p!==null&&!validPoint(p)))return false;
    const k=key(angle,frame);
    custom[k]={...custom[k],[id]:p};
    try{localStorage.setItem(storage,JSON.stringify(custom));return true;}catch{return false;}
  }
  function get(angle,frame){
    const merged=base(angle,frame);
    for(const [id,p] of Object.entries(custom[key(angle,frame)]||{})){
      if(!names.has(id))continue;
      if(p===null)delete merged[id];else if(validPoint(p))merged[id]=p;
    }
    return merged;
  }
  function frames(angle){
    const all=new Set(landmarks(angle).map(row=>row[0]));
    for(const k of Object.keys(custom)){
      if(!k.startsWith(angle.name+':'))continue;
      const n=Number(k.slice(angle.name.length+1));
      if(Number.isInteger(n)&&n>=angle.start&&n<=angle.end)all.add(n);
    }
    return [...all].filter(n=>Object.keys(get(angle,n)).length).sort((a,b)=>a-b);
  }
  return {get,set,frames,exportData:()=>JSON.stringify(custom,null,2)};
}
export function modelPoints({pose,grip,axis}){
  const [lead,rear]=joints(pose);
  // Seager bats left-handed. Use the edited ankle frame if a correction
  // is active so the residuals follow the same cleat as the renderer.
  const rotation = pose.rig?.frames.leftAnkle.rotation ?? new Quaternion().setFromEuler(
    new Euler(pose.shoePitch[1], pose.shoes[1], pose.shoeRoll[1], 'YXZ'),
  );
  const sole = z => v(0,-0.153,z).applyQuaternion(rotation).add(rear[5]);
  const labels=['Hand','Elbow','Shoulder','Hip','Knee','Ankle'];
  return {...Object.fromEntries(labels.flatMap((label,i)=>[['lead'+label,lead[i]],['rear'+label,rear[i]]])),
    rearHeel:sole(-0.24), rearToe:sole(0.54),
    helmet:headCenter(pose),grip,barrel:grip.clone().addScaledVector(axis,2.47)};
}
// Residuals are in source-image pixels, not a biomechanical accuracy score.
export function drawObservations(ctx,lens,swing,observed){
  const model=modelPoints(swing);
  let sum=0,count=0;
  ctx.save();const scale=ctx.canvas.width/1280;ctx.scale(scale,scale);
  for(const [id,p] of Object.entries(observed)){
    const predicted=model[id]?pixels(lens,model[id]):null;
    if(predicted?.every(Number.isFinite)){
      const dx=predicted[0]-p[0],dy=predicted[1]-p[1];
      sum+=dx*dx+dy*dy;count++;
      ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...predicted);
      ctx.strokeStyle='#ff647a';ctx.lineWidth=1.6;ctx.stroke();
      ctx.beginPath();ctx.arc(...predicted,3,0,2*Math.PI);
      ctx.strokeStyle='#e2e8f0';ctx.stroke();
    }
    ctx.beginPath();ctx.arc(...p,4,0,2*Math.PI);ctx.fillStyle='#ffda3b';ctx.fill();
    ctx.strokeStyle='#151008';ctx.lineWidth=1.4;ctx.stroke();
  }
  ctx.restore();
  return {count,rms:count?Math.sqrt(sum/count):0};
}
