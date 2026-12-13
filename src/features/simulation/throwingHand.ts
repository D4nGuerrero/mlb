import * as T from 'three';
import type {Model,V} from './diamond3d.ts';

export interface PitchGrip {
  rotation:T.Quaternion;
  open:number;
}

// The fitted hand landmark tracks the ball center. Local +Y runs from
// sleeve to grip, +Z is out of the palm, and the thumb is on +X.
export function throwingHand(parent:T.Group,m:Model,skin:string,left:boolean){
  const root=new T.Group();
  parent.add(root);
  root.name='Throwing hand';
  root.scale.x=left?-1:1;
  const wrist=new T.Vector3(0,-.34,0);
  m.oval(root,skin,new T.Vector3(-.012,-.188,-.056),.135,.197,.087).rotation.x=-.47;
  m.oval(root,skin,new T.Vector3(-.018,-.067,-.126),.139,.115,.051);
  m.oval(root,skin,new T.Vector3(.073,-.196,.008),.079,.122,.063).rotation.z=-.38;
  const joints:{pivot:T.Group;closed:number;extended:number}[]=[];
  // Each phalanx pivots about its base. The two longest fingers straddle
  // the seam, with the shorter fingers curled on the outside of the ball.
  function digit(x:number,y:number,z:number,spread:number,radius:number,links:number[][]){
    let pivot=new T.Group();
    root.add(pivot);
    pivot.position.set(x,y,z);
    pivot.rotation.z=spread;
    for(const [length,closed,extended] of links){
      const joint=new T.Group();
      pivot.add(joint);
      joints.push({pivot:joint,closed,extended});
      m.mesh(joint,new T.CapsuleGeometry(radius,length,3,9),skin,new T.Vector3(0,length*.5,0));
      pivot=new T.Group();
      joint.add(pivot);
      pivot.position.y=length;
      radius*=.91;
    }
  }
  digit(.045,-.045,-.147,-.07,.033,[[.122,.22,-.13],[.095,.61,.14],[.087,.69,.27]]);
  digit(-.032,-.046,-.151,.04,.034,[[.13,.22,-.09],[.097,.67,.18],[.085,.65,.25]]);
  digit(-.101,-.061,-.12,.16,.032,[[.102,.65,.05],[.083,.81,.27],[.067,.82,.36]]);
  digit(-.144,-.098,-.078,.21,.028,[[.081,.8,.26],[.069,.88,.45],[.059,.77,.48]]);
  digit(.092,-.217,.016,.62,.041,[[.106,.8,.92],[.109,-.23,.37]]);
  return (center:V,grip:PitchGrip)=>{
    root.position.copy(center);
    root.quaternion.copy(grip.rotation);
    for(const {pivot,closed,extended} of joints){
      pivot.rotation.x=T.MathUtils.lerp(closed,extended,grip.open);
    }
    return wrist.clone().applyQuaternion(root.quaternion).add(center);
  };
}
