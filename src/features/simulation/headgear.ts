import * as T from 'three';
import { texture, v, type Model } from './diamond3d.ts';

export function umpireBadge(color = false) {
  return texture(256, 128, (c) => {
    c.fillStyle = 'white';
    c.beginPath();
    c.roundRect(0, 0, 256, 128, 14);
    c.fill();
    const background = c.createLinearGradient(0,0,256,0);
    background.addColorStop(0.7,'#002d72');
    background.addColorStop(0.7,'#d50032');
    c.fillStyle = color ? background : 'black';
    c.beginPath();
    c.roundRect(4, 4, 248, 120, 11);
    c.fill();
    c.fillStyle = 'white';
    c.beginPath();
    c.arc(30, 99, 10, 0, Math.PI * 2);
    c.fill();
    c.fill(new Path2D('M106 125 L100 116 H90 Q90 83 106 74 L104 67 H99 L97 52 H86 L99 42 Q105 12 134 16 Q157 19 157 47 Q161 50 158 55 L184 66 L199 74 L150 3 H168 L210 58 L218 60 L241 97 Q250 106 232 115 H208 V126 Z'));
  });
}

type Point = [number, number, number];
export function plateMask(m: Model, head: T.Group, ump: boolean, badge?: T.Texture) {
  const cage = new T.Group();
  head.add(cage);
  const steel = new T.MeshPhongMaterial({ color: ump ? 0x35373b : 0x222327, shininess: 64, specular: 0x999999 });
  const pad = '#17181b';
  const lining = ump ? '#242529' : '#dbb473';
  function rail(points: Point[], radius = 0.012, material: T.Material | string = steel) {
    const curve = new T.CatmullRomCurve3(points.map(([x,y,z]) => v(x,y,z)));
    m.mesh(cage, new T.TubeGeometry(curve, points.length * 4, radius, 7), material, v());
  }
  // Leave the entire sight line open between the brow and nose rails.
  for (const [y, width, front] of [[0.14,0.47,0.68],[-0.115,0.46,0.68],[-0.31,0.39,0.60],[-0.46,0.28,0.52]]) {
    rail([[-width,y,0.17],[-width*0.84,y,front-0.13],[0,y,front],[width*0.84,y,front-0.13],[width,y,0.17]]);
  }
  rail([[-0.42,0.14,0.34],[-0.32,0.44,0.36],[0,0.59,0.32],[0.32,0.44,0.36],[0.42,0.14,0.34]]);
  rail([[-0.32,0.44,0.36],[0,0.39,0.58],[0.32,0.44,0.36]]);
  rail([[-0.23,0.52,0.32],[-0.12,0.36,0.59],[0,0.14,0.68],[0.12,0.36,0.59],[0.23,0.52,0.32]]);
  rail([[-0.17,-0.43,0.51],[-0.12,-0.27,0.64],[0,-0.115,0.68],[0.12,-0.27,0.64],[0.17,-0.43,0.51]]);
  rail([[-0.17,-0.43,0.51],[-0.1,-0.65,0.59],[0.1,-0.65,0.59],[0.17,-0.43,0.51]]);
  for (const d of [-1,1]) {
    rail([[d*0.28,-0.46,0.17],[d*0.39,-0.31,0.17],[d*0.46,-0.115,0.17],[d*0.47,0.14,0.17],[d*0.32,0.44,0.36]]);
    rail([[d*0.39,0.14,0.55],[d*0.39,-0.115,0.55],[d*0.27,-0.46,0.43],[d*0.1,-0.65,0.59]]);
    rail([[d*0.39,0.1,0.27],[d*0.43,0.06,-0.12],[d*0.31,0.04,-0.39],[0,0.04,-0.52]],0.046,pad);
    rail([[d*0.34,0.17,0.31],[d*0.25,0.34,0.39],[0,0.41,0.42]],0.078,lining);
    rail([[d*0.34,-0.115,0.3],[d*0.25,-0.31,0.36],[0,-0.37,0.44]],0.082,lining);
    rail([[d*0.36,-0.14,0.34],[d*0.26,-0.32,0.42],[0,-0.37,0.5]],0.069,pad);
  }
  rail([[0,0.53,0.33],[0,0.6,-0.03],[0,0.43,-0.4],[0,0.04,-0.52]],0.037,pad);
  if (ump && badge) {
    m.block(cage,pad,v(0,-0.76,0.5),0.24,0.52,0.052).rotation.x = -0.15;
    m.panel(cage,badge,v(0,-0.81,0.544),0.17,0.085,true).rotation.x = -0.15;
  }
}

// Share geometry across the live hitter, runners and loose equipment in one scene.
const shells = new WeakMap<Model, Map<string, T.Group>>();

export function battingShell(m: Model, helmet: T.Group, color: string, left: boolean, logo: T.Texture, viking = false) {
  let library = shells.get(m);
  if (!library) {
    library = new Map();
    shells.set(m, library);
  }
  const key = color + ':' + logo.uuid;
  let model = library.get(key);
  if (!model) {
    model = buildShell(m, color, logo);
    library.set(key, model);
  }
  const copy = model.clone();
  copy.getObjectByName('jaw')!.scale.x = left ? -1 : 1;
  if (viking) {
    // The fallback retains the jaw socket used by switch hitters and runners.
    const mount = new T.Group();
    mount.name = 'vikingMount';
    mount.add(copy);
    helmet.add(mount);
    if (m.viking.model) {
      copy.visible = false;
      mount.add(m.viking.model.clone());
    }
  } else helmet.add(copy);
  return copy;
}

function buildShell(m: Model, color: string, logo: T.Texture) {
  const root = new T.Group();
  const shell = new T.MeshPhongMaterial({
    color, specular: 0x292c32, shininess: 19, side: T.DoubleSide,
  });
  const foam = new T.MeshLambertMaterial({color: 0x111722, side: T.DoubleSide});
  // Build curved surfaces in head coordinates. +Z is forward, +Y is up.
  function surface(w: number, h: number, material: T.Material,
    point: (u:number,t:number) => T.Vector3,
    vent?: (u:number,t:number) => boolean) {
    const geo = new T.PlaneGeometry(1,1,w,h);
    const { position, uv } = geo.attributes;
    for (let i=0; i<position.count; i++) {
      const p = point(uv.getX(i)*2-1,uv.getY(i));
      position.setXYZ(i,p.x,p.y,p.z);
    }
    if (vent) {
      const faces: number[] = [];
      const index = geo.index!;
      for (let i=0;i<index.count;i+=6) {
        const a = index.getX(i);
        if (vent(Math.abs(uv.getX(a)*2-1+1/w),uv.getY(a)-0.5/h)) continue;
        for(let k=0;k<6;k++) faces.push(index.getX(i+k));
      }
      geo.setIndex(faces);
    }
    geo.computeVertexNormals();
    return m.mesh(root,geo,material,v());
  }
  function lip(path: (u:number)=>T.Vector3, radius:number, material:T.Material) {
    const curve = new T.CatmullRomCurve3(Array.from({length:33},(_,i)=>path(i/16-1)));
    m.mesh(root,new T.TubeGeometry(curve,40,radius,6),material,v());
  }
  function decal(map:T.Texture) {
    return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide});
  }
  // Broad crown with shallow formed channels alongside the center ridge.
  function crown(u:number,t:number) {
    const angle = u*Math.PI/2, arc = t*Math.PI;
    const r = Math.cos(angle);
    const groove = Math.exp(-(((Math.abs(u)-0.27)/0.022)**2)) * Math.sin(arc);
    const y = 0.112 + 0.495*r*Math.sin(arc) - 0.012*groove;
    return v(0.452*Math.sin(angle),y,-0.04+0.536*r*Math.cos(arc));
  }
  surface(80,40,shell,crown,(u,t)=>
    (u>0.175 && u<0.225 && t>0.47 && t<0.6) ||
    (u>0.45 && u<0.5 && t>0.44 && t<0.56) ||
    (u>0.3 && u<0.35 && t>0.74 && t<0.825));
  surface(24,20,foam,crown).scale.set(0.967,0.962,0.971);
  surface(14,10,decal(logo),(u,t)=>crown(u*0.21,0.067+t*0.189).add(v(0,0.004,0.007)));

  function rear(u:number,t:number) {
    const a = u*Math.PI/2, r = 0.925+0.075*t;
    return v(0.452*r*Math.sin(a),0.113-(1-t)*(0.391+0.027*Math.cos(2*a)),
      -0.04-0.536*r*Math.cos(a));
  }
  surface(48,16,shell,rear,(u,t)=>u>0.33 && u<0.5 && t>0.29 && t<0.36);
  surface(24,8,foam,rear).scale.set(0.97,0.99,0.97);
  lip(u=>rear(u,0),0.009,shell);
  surface(12,4,decal(umpireBadge(true)),(u,t)=>rear(-u*0.107,0.055+0.166*t).add(v(0,0,-0.006)));

  // Short swept bill, rolled team-color edge and dark underside.
  function bill(u:number,t:number) {
    const a = u*1.3;
    const z = -0.04+0.536*Math.cos(a);
    return v(0.452*Math.sin(a),0.113+(0.064+0.012*t)*(1-u*u),
      z-0.022+t*(0.254-0.231*u*u));
  }
  surface(36,5,shell,bill);
  surface(36,5,foam,bill).position.y = -0.014;
  lip(u=>bill(u,1).add(v(0,-0.007,0)),0.01,shell);

  // Extrude the ear pieces in side elevation, then wrap them around the cheeks.
  function panel(parent:T.Group, shape:T.Shape, material:T.Material, offset:number, jaw=false) {
    const geo = new T.ExtrudeGeometry(shape,{
      depth:0.018,bevelSize:0.006,bevelThickness:0.006,bevelSegments:2,curveSegments:10,
    });
    const p = geo.attributes.position;
    for(let i=0;i<p.count;i++) {
      const z=p.getX(i), y=p.getY(i);
      const bend=jaw ? 0.98*Math.max(0,z-0.135)**2 : 0.74*(z+0.04)**2;
      p.setXYZ(i,0.435+offset+p.getZ(i)-bend+0.08*Math.min(0,y),y,z);
    }
    geo.computeVertexNormals();
    return m.mesh(parent,geo,material,v());
  }
  const ear = new T.Shape();
  ear.moveTo(-0.185,0.108);
  ear.lineTo(-0.04,0.117);
  ear.lineTo(0.1,0.113);
  ear.lineTo(0.218,0.107);
  ear.lineTo(0.202,0.045);
  ear.lineTo(0.299,0.006);
  ear.lineTo(0.329,-0.137);
  ear.lineTo(0.206,-0.294);
  ear.quadraticCurveTo(0.17,-0.32,-0.04,-0.249);
  ear.lineTo(-0.185,-0.262);
  ear.closePath();
  for (const points of [
    [[0.064,-0.061],[0.231,-0.093],[0.246,-0.136],[0.181,-0.21],[0.096,-0.18]],
    [[-0.027,-0.043],[0.013,-0.05],[0.046,-0.152],[0.006,-0.14]],
  ]) {
    const hole = new T.Path(points.map(([x,y])=>new T.Vector2(x,y)));
    hole.closePath();
    ear.holes.push(hole);
  }
  for (const side of [-1,1]) {
    const piece = new T.Group();
    piece.scale.x=side;
    root.add(piece);
    panel(piece,ear,shell,0);
    panel(piece,ear,foam,-0.028);
  }

  const guard = new T.Shape();
  guard.moveTo(0.195,0.04);
  guard.lineTo(0.31,0.008);
  guard.lineTo(0.43,-0.084);
  guard.lineTo(0.545,-0.176);
  guard.bezierCurveTo(0.647,-0.263,0.605,-0.443,0.489,-0.436);
  guard.quadraticCurveTo(0.27,-0.395,0.124,-0.29);
  guard.lineTo(0.14,-0.244);
  guard.lineTo(0.208,-0.248);
  guard.lineTo(0.316,-0.137);
  guard.lineTo(0.28,-0.034);
  guard.lineTo(0.2,-0.018);
  guard.closePath();
  const jaw = new T.Group();
  jaw.name = 'jaw';
  root.add(jaw);
  panel(jaw,guard,shell,0.022,true);
  panel(jaw,guard,foam,-0.005,true);
  m.oval(jaw,'#343944',v(0.423,0.009,0.213),0.015,0.025,0.025);
  return root;
}
