import { RIG_TRACKS, isRigTrack, validateRig, validateLocks } from '../../src/features/simulation/rigData.mjs';

export const TRACKS = {
  "hips": {
    "label": "Pelvis position",
    "fields": [
      [
        "Across plate",
        "ft",
        -6,
        6,
        0.01
      ],
      [
        "Height",
        "ft",
        0.5,
        5,
        0.01
      ],
      [
        "Toward catcher",
        "ft",
        -4,
        6,
        0.01
      ]
    ]
  },
  "spine": {
    "label": "Torso / head",
    "fields": [
      [
        "Plate lean",
        "ft",
        -0.9,
        1.1,
        0.01
      ],
      [
        "Head tilt",
        "rad",
        -1.5,
        1.5,
        0.01
      ],
      [
        "Catcher lean",
        "ft",
        -0.8,
        0.8,
        0.01
      ]
    ]
  },
  "turns": {
    "label": "Pelvis / chest turn",
    "fields": [
      [
        "Pelvis yaw",
        "rad",
        -7,
        7,
        0.01
      ],
      [
        "Chest yaw",
        "rad",
        -7,
        7,
        0.01
      ],
      [
        "Rear foot pivot",
        "fraction",
        0,
        1,
        0.01
      ]
    ]
  },
  "leadFoot": {
    "label": "Lead ankle",
    "fields": [
      [
        "Across plate",
        "ft",
        -6,
        6,
        0.01
      ],
      [
        "Height",
        "ft",
        0.05,
        2,
        0.01
      ],
      [
        "Toward catcher",
        "ft",
        -5,
        6,
        0.01
      ]
    ]
  },
  "leadPivot": {
    "label": "Lead shoe pivot",
    "fields": [
      [
        "Yaw",
        "rad",
        -2.5,
        2.5,
        0.01
      ],
      [
        "Toe lift",
        "rad",
        -1,
        1,
        0.01
      ],
      [
        "Outside roll",
        "rad",
        -1,
        1,
        0.01
      ]
    ]
  },
  "rearLeg": {
    "label": "Rear leg",
    "fields": [
      [
        "Toe drag",
        "ft",
        -1,
        3,
        0.01
      ],
      [
        "Knee drive",
        "rad",
        -3.14,
        3.14,
        0.01
      ],
      [
        "Toe distance",
        "ft",
        0.5,
        5,
        0.01
      ]
    ]
  },
  "gather": {
    "label": "Grip · gather",
    "fields": [
      [
        "Across plate",
        "ft",
        -6,
        6,
        0.01
      ],
      [
        "Height",
        "ft",
        0.5,
        7,
        0.01
      ],
      [
        "Toward catcher",
        "ft",
        -5,
        6,
        0.01
      ]
    ]
  },
  "launch": {
    "label": "Grip · launch",
    "fields": [
      [
        "Across plate",
        "ft",
        -6,
        6,
        0.01
      ],
      [
        "Height",
        "ft",
        0.5,
        7,
        0.01
      ],
      [
        "Toward catcher",
        "ft",
        -5,
        6,
        0.01
      ]
    ]
  },
  "follow": {
    "label": "Grip · follow",
    "fields": [
      [
        "Across plate",
        "ft",
        -6,
        6,
        0.01
      ],
      [
        "Height",
        "ft",
        0.5,
        7,
        0.01
      ],
      [
        "Toward catcher",
        "ft",
        -5,
        6,
        0.01
      ]
    ]
  },
  "barrel": {
    "label": "Bat direction",
    "fields": [
      [
        "Azimuth",
        "deg",
        -720,
        720,
        1
      ],
      [
        "Elevation",
        "deg",
        -89,
        89,
        1
      ],
      [
        "Reserved",
        "none",
        0,
        0,
        1
      ]
    ]
  },
  "leadElbow": {
    "label": "Lead elbow bend hint",
    "fields": [
      [
        "Across plate",
        "hint",
        -2,
        2,
        0.01
      ],
      [
        "Up",
        "hint",
        -2,
        2,
        0.01
      ],
      [
        "Toward catcher",
        "hint",
        -2,
        2,
        0.01
      ]
    ]
  },
  "rearElbow": {
    "label": "Rear elbow bend hint",
    "fields": [
      [
        "Across plate",
        "hint",
        -2,
        2,
        0.01
      ],
      [
        "Up",
        "hint",
        -2,
        2,
        0.01
      ],
      [
        "Toward catcher",
        "hint",
        -2,
        2,
        0.01
      ]
    ]
  }
};

export const ALL_TRACKS = {...TRACKS,...RIG_TRACKS};
export function trackRows(m,track){return isRigTrack(track)?m.rig?.[track]??[]:m[track];}

export function copyMotion(m){return JSON.parse(JSON.stringify(m));}

export function keyTime(t){return Math.round(t*1e6)/1e6;}

export function keyIndex(keys,t){return keys.findIndex(k=>Math.abs(k[0]-t)<0.0000005);}

export function canEdit(m,track,t){
 if(!Number.isFinite(t)||t < -1||t>1)return false;
 if(isRigTrack(track))return true;
 if(track==="gather")return t<=m.gather.at(-1)[0];
 if(track==="launch")return t>m.gather.at(-1)[0]&&t<0;
 if(track==="follow")return t>0;
 if(track==="barrel")return Math.abs(t)>0.0000005;
 if(track==="leadFoot")return t<=m.leadFoot.at(-1)[0];
 if(track==="leadPivot")return t>=0;
 return true;
}

export function upsertKey(m,track,t,values){
 t=keyTime(t);
 if(!canEdit(m,track,t)||values.length!==3||!values.every(Number.isFinite))throw Error("This track cannot be edited at this time.");
 const keys=isRigTrack(track)?((m.rig??={})[track]??=[]):m[track], i=keyIndex(keys,t);
 if(i>=0)keys[i]=[keys[i][0],...values];else {keys.push([t,...values]);keys.sort((a,b)=>a[0]-b[0]);}
}

export function deleteKey(m,track,t){
 const keys=trackRows(m,track),i=keyIndex(keys,t);
 if(i<0||(!isRigTrack(track)&&keys.length<=1)||!canEdit(m,track,t))return false;
 if(isRigTrack(track)){keys.splice(i,1);if(!keys.length)delete m.rig[track];return true;}
 // The gather endpoint is also the launch boundary; preserve it.
 if(track==="gather"&&i===keys.length-1)return false;
 if(track==="leadFoot"&&i===keys.length-1)return false;
 if(track==="leadPivot"&&i===0)return false;
 keys.splice(i,1);return true;
}

export function validateMotion(m){
 if(!m||m.name!=="Corey Seager"||m.hand!=="L"||!Number.isFinite(m.height)||m.height<4||m.height>8||!Number.isFinite(m.rearToe)||Math.abs(m.rearToe)>10)throw Error("Expected a left-handed Corey Seager motion.");
 for(const [name,meta] of Object.entries(TRACKS)){
  const rows=m[name];
  if(!Array.isArray(rows)||rows.length<1||rows.length>2000)throw Error("Invalid track: "+name);
  for(let i=0;i<rows.length;i++){
   const row=rows[i];
   if(!Array.isArray(row)||row.length!==4||!row.every(Number.isFinite)||Math.abs(row[0])>1||(i&&row[0]-rows[i-1][0]<0.0000005))throw Error("Invalid or duplicate key in "+name);
   for(let j=0;j<3;j++){const [, ,min,max]=meta.fields[j];if(row[j+1]<min-1e-8||row[j+1]>max+1e-8)throw Error("Out-of-range value in "+name);}
  }
 }
 if(m.launch[0][0]<=m.gather.at(-1)[0]||m.launch.at(-1)[0]>=0||m.follow[0][0]<=0||m.leadPivot[0][0]!==0||m.leadFoot.at(-1)[0]>=0)throw Error("Invalid swing phase boundaries.");
 const contact=m.barrel.find(k=>k[0]===0);
 if(!contact||contact.slice(1).some(x=>x!==0))throw Error("Keep the barrel contact key fixed at zero.");
 const rig=validateRig(m.rig),rigLocks=validateLocks(m.rigLocks);
 return copyMotion({name:m.name,hand:m.hand,height:m.height,rearToe:m.rearToe,...Object.fromEntries(Object.keys(TRACKS).map(name=>[name,m[name]])),...(rig&&Object.keys(rig).length?{rig}:{}),...(rigLocks&&Object.keys(rigLocks).length?{rigLocks}:{})});
}

export function sourceText(m){return "import type { BattingMotion } from '../batting.ts';\n\n// Procedural tracks are canonical right-handed; rig corrections use the reference player’s local joint frames.\nexport const seager: BattingMotion = "+JSON.stringify(validateMotion(m),null,2)+";\n";}

export function displayValue(value,unit){return unit==="rad"?value*180/Math.PI:unit==="fraction"?value*100:value;}

export function rawValue(value,unit){return unit==="rad"?value*Math.PI/180:unit==="fraction"?value/100:value;}

export function mirroredYawDelta(delta){return -delta;}

export function mirroredPositionDelta(delta){return [-delta[0],delta[1],delta[2]];}
