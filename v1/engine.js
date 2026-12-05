import * as THREE from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {clone as cloneRig} from './vendor/SkeletonUtils.js';

const BUILD='1.0.0-alpha.2';
const ASSETS={human:'https://v3b.fal.media/files/b/0ab5340f/MxdiszWS4cd_vt89hbal3_base_basic_pbr.glb',robot:'https://v3b.fal.media/files/b/0ab53411/2BQnHCqRE62R05QnR3ddu_base_basic_pbr.glb'};
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z), A=a=>V(...a);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const up=V(0,1,0),forward=V(1,0,0);
const MAIN=['pelvis','spine_01','spine_02','spine_03','neck_01','Head','clavicle_l','upperarm_l','lowerarm_l','hand_l','clavicle_r','upperarm_r','lowerarm_r','hand_r','thigh_l','calf_l','foot_l','ball_l','thigh_r','calf_r','foot_r','ball_r'];
const NEXT={pelvis:'spine_01',spine_01:'spine_02',spine_02:'spine_03',spine_03:'neck_01',neck_01:'Head',clavicle_l:'upperarm_l',clavicle_r:'upperarm_r',upperarm_l:'lowerarm_l',upperarm_r:'lowerarm_r',lowerarm_l:'hand_l',lowerarm_r:'hand_r',hand_l:'middle_01_l',hand_r:'middle_01_r',thigh_l:'calf_l',thigh_r:'calf_r',calf_l:'foot_l',calf_r:'foot_r',foot_l:'ball_l',foot_r:'ball_r'};
const CLIPS={idle:'Idle_Loop',walk:'Walk_Loop',jog:'Jog_Fwd_Loop',run:'Sprint_Loop',crouchIdle:'Crouch_Idle_Loop',crouch:'Crouch_Fwd_Loop',jump:'Jump_Loop',land:'Jump_Land',slide:'Roll',prone:'Crouch_Idle_Loop',aim:'Pistol_Idle_Loop',reload:'Pistol_Reload',death:'Death01'};
const loader=new GLTFLoader();
const status={engine:'Three.js r170',physics:window.CANNON?'Cannon 0.6.2':'authored death fallback',motion:'loading',human:'loading',robot:'loading'};
let motion=null,templates={},revision=0;
const findSkin=o=>{let m=null;o.traverse(x=>{if(!m&&x.isSkinnedMesh)m=x});return m};
const mapBones=s=>Object.fromEntries(s.bones.map(b=>[b.name,b]));
const bonePos=b=>b.getWorldPosition(V());
function orientBone(b,child,desired){
 const a=bonePos(b),dir=bonePos(child).sub(a).normalize();
 const delta=new THREE.Quaternion().setFromUnitVectors(dir,desired.clone().normalize());
 const world=b.getWorldQuaternion(new THREE.Quaternion()).premultiply(delta);
 b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));b.updateMatrixWorld(true);
}
function normalizePaid(asset,targetH){
 asset.scene.updateMatrixWorld(true);
 let bounds=new THREE.Box3().setFromObject(asset.scene),sz=bounds.getSize(V()),center=bounds.getCenter(V());
 if(sz.y<.0001||!Number.isFinite(sz.y))throw Error('invalid model dimensions');
 let ratio=targetH/sz.y,parts=[],samples=[];
 asset.scene.traverse(obj=>{
  if(!obj.isMesh||!obj.geometry?.attributes?.position)return;
  if(obj.isSkinnedMesh)throw Error('unexpected pre-rigged input');
  const geom=obj.geometry.clone();geom.applyMatrix4(obj.matrixWorld);
  const p=geom.attributes.position;
  for(let i=0;i<p.count;i++){
   const v=V().fromBufferAttribute(p,i);
   v.sub(V(center.x,bounds.min.y,center.z)).multiplyScalar(ratio);
   p.setXYZ(i,v.x,v.y,v.z);
   if(i%3===0)samples.push(v);
  }
  p.needsUpdate=true;geom.computeBoundingBox();geom.computeBoundingSphere();if(!geom.attributes.normal)geom.computeVertexNormals();
  let materials=(Array.isArray(obj.material)?obj.material:[obj.material]).map(m=>{let n=m.clone();n.side=THREE.DoubleSide;n.transparent=false;return n});
  parts.push({geom,material:Array.isArray(obj.material)?materials:materials[0]});
 });
 if(!parts.length)throw Error('no renderable mesh');
 return {parts,samples};
}
// Use a real 65-joint humanoid hierarchy. Fit the upper arms to the paid mesh's
// neutral silhouette before binding; source authored animation clips drive the bones.
function buildPaidTemplate(type,asset,library){
 const rig=cloneRig(library.scene),sourceSkin=findSkin(rig);
 if(!sourceSkin)throw Error('missing source skeleton');
 rig.updateMatrixWorld(true);
 const skeleton=sourceSkin.skeleton,bones=mapBones(skeleton);
 if(MAIN.some(k=>!bones[k]))throw Error('incomplete source skeleton');
 const h=1.829177975654602,paid=normalizePaid(asset,h);
 for(const side of ['l','r']){
  const sh=bones['upperarm_'+side],el=bones['lowerarm_'+side],wr=bones['hand_'+side];
  const s=bonePos(sh),sgn=Math.sign(s.x)||1;
  const list=paid.samples.filter(p=>p.x*sgn>Math.abs(s.x)+.085&&p.y>h*.36&&p.y<h*.83);
  let desired=V(sgn*.56,-.64,0);
  if(list.length>10){
   list.sort((a,b)=>Math.abs(b.x)-Math.abs(a.x));
   const end=list.slice(0,Math.max(8,Math.ceil(list.length*.10))).reduce((v,p)=>v.add(p),V()).multiplyScalar(1/Math.max(8,Math.ceil(list.length*.10)));
   desired=end.sub(s);desired.z=clamp(desired.z,-.15,.15);
   if(desired.length()<.1)desired=V(sgn*.56,-.64,0);
   desired.y=clamp(desired.y,-.65,.05);
  }
  orientBone(sh,el,desired);orientBone(el,wr,desired);
 }
 rig.updateMatrixWorld(true);skeleton.calculateInverses();
 const indices=new Map(skeleton.bones.map((b,i)=>[b.name,i]));
 const segments=MAIN.map(k=>{
  const a=bonePos(bones[k]),b=NEXT[k]&&bones[NEXT[k]]?bonePos(bones[NEXT[k]]):a.clone().add(V(0,k==='Head'?.16:.08,0));
  return {k,i:indices.get(k),a,b,v:b.clone().sub(a),side:k.endsWith('_l')?-1:k.endsWith('_r')?1:0};
 });
 // Bone positions establish side signs; glTF coordinate conventions can differ.
 const leftSign=Math.sign(bonePos(bones.upperarm_l).x)||-1;
 const group=new THREE.Group();group.add(rig);
 rig.traverse(o=>{if(o.isMesh)o.visible=false});
 for(const {geom,material} of paid.parts){
  const p=geom.attributes.position,ids=new Uint16Array(p.count*4),weights=new Float32Array(p.count*4);
  const q=V(),near=V();
  for(let i=0;i<p.count;i++){
   q.fromBufferAttribute(p,i);
   const y=q.y/h,x=Math.abs(q.x),side=Math.sign(q.x)===leftSign?'l':'r';
   let list=[];
   for(const s of segments){
    const k=s.k,isArm=/clavicle|upperarm|lowerarm|hand/.test(k),isLeg=/thigh|calf|foot|ball/.test(k);
    if((isArm||isLeg)&&!k.endsWith('_'+side)&&x>.055)continue;
    if(y>.84&&k!=='Head'&&k!=='neck_01'&&k!=='spine_03')continue;
    if(y<.43&&!isLeg&&k!=='pelvis'&&!(isArm&&x>.20))continue;
    if(y>.62&&isLeg)continue;
    if(isArm&&x<.10)continue;
    const t=clamp(q.clone().sub(s.a).dot(s.v)/Math.max(1e-8,s.v.lengthSq()),0,1);
    near.copy(s.a).addScaledVector(s.v,t);
    let d=q.distanceTo(near);
    if(/^spine|pelvis|Head/.test(k)&&x<.20)d*=.80;
    if(isArm&&x>.25)d*=.85;
    list.push({i:s.i,d});
   }
   list.sort((a,b)=>a.d-b.d);if(!list.length)list=[{i:indices.get('pelvis'),d:0}];
   const nearest=list[0].d,chosen=list.slice(0,4).filter(x=>x.d<nearest+.105);
   let total=0;
   for(let k=0;k<chosen.length;k++){let w=Math.exp(-(chosen[k].d-nearest)/(type==='robot'?.025:.045))/Math.max(.025,chosen[k].d);ids[i*4+k]=chosen[k].i;weights[i*4+k]=w;total+=w}
   for(let k=0;k<4;k++)weights[i*4+k]/=total||1;
  }
  geom.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(ids,4));geom.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  const m=new THREE.SkinnedMesh(geom,material);m.frustumCulled=false;group.add(m);group.updateMatrixWorld(true);m.bind(skeleton,m.matrixWorld.clone());m.normalizeSkinWeights();
 }
 // Remove the source render mesh but keep its armature. Its skeleton is shared with
 // the generated skinned meshes and cloned by SkeletonUtils for each actor.
 return {group,sourceSkin,height:h,generated:true};
}
async function loadAll(){
 try{
  const lib=await loader.loadAsync('./assets/ual1.glb');const source=findSkin(lib.scene);
  if(!source||lib.animations.length<10)throw Error('motion library incomplete');
  motion=lib;status.motion=lib.animations.length+' clips';revision++;
  for(let type of ['human','robot']){
   const group=new THREE.Group();group.add(cloneRig(lib.scene));
   templates[type]={group,height:1.829177975654602,generated:false};
   status[type]='loading paid GLB';
  }
  revision++;
  await Promise.all(Object.entries(ASSETS).map(async ([type,url])=>{
   try{let a=await loader.loadAsync(url);templates[type]=buildPaidTemplate(type,a,lib);status[type]='paid GLB / auto skin';revision++}
   catch(e){status[type]='reference rig only: '+String(e.message||e).slice(0,70);revision++;console.warn('Paid '+type+' rig',e)}
  }));
 }catch(e){status.motion='ERROR '+String(e.message||e);status.human=status.robot='unavailable';console.error('Motion load',e)}
}
loadAll();
function meshFromArray(a,material){
 const n=a.length/12,p=new Float32Array(n*3),nor=new Float32Array(n*3),col=new Float32Array(n*3),uv=new Float32Array(n*2),c=new THREE.Color();
 for(let i=0;i<n;i++){const j=i*12;p.set(a.slice(j,j+3),i*3);nor.set(a.slice(j+3,j+6),i*3);c.setRGB(a[j+6],a[j+7],a[j+8],THREE.SRGBColorSpace);col.set([c.r,c.g,c.b],i*3);uv.set(a.slice(j+9,j+11),i*2)}
 let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('color',new THREE.BufferAttribute(col,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.computeBoundingSphere();
 return new THREE.Mesh(g,material);
}
function makeLights(scene){
 scene.add(new THREE.HemisphereLight(0xc7e3ff,0x5e4f39,2.15));
 let l=new THREE.DirectionalLight(0xffead0,3.0);l.position.set(-8,15,-9);scene.add(l);
 let rim=new THREE.DirectionalLight(0x86baff,1.1);rim.position.set(7,5,12);scene.add(rim);
}

// Articulated rigid-body death: 13 bodies, cone/twist joints, gravity and
// collision with the ground and nearby existing gameplay wall cells.
// Existing gameplay remains deterministic; this is a presentation-only simulation.
function makeRagdoll(actor,b,map){
 const C=window.CANNON;if(!C)return null;
 const world=new C.World();world.gravity.set(0,-4.905,0);world.broadphase=new C.NaiveBroadphase();world.solver.iterations=12;world.solver.tolerance=.002;
 world.defaultContactMaterial.friction=.62;world.defaultContactMaterial.restitution=.025;
 const cv=v=>new C.Vec3(v.x,v.y,v.z),cq=q=>new C.Quaternion(q.x,q.y,q.z,q.w),tv=v=>V(v.x,v.y,v.z),tq=q=>new THREE.Quaternion(q.x,q.y,q.z,q.w);
 function staticBox(x,y,z,half){const p=new C.Body({mass:0,position:new C.Vec3(x,y,z),collisionFilterGroup:1,collisionFilterMask:2});p.addShape(new C.Box(new C.Vec3(...half)));world.addBody(p)}
 staticBox(b.x,-.12,b.y,[2.7,.12,2.7]);
 for(let z=Math.max(0,Math.floor(b.y)-2);z<=Math.min(map.length-1,Math.floor(b.y)+2);z++)for(let x=Math.max(0,Math.floor(b.x)-2);x<=Math.min(map[z].length-1,Math.floor(b.x)+2);x++)if(map[z][x])staticBox(x+.5,.5,z+.5,[.5,.5,.5]);
 actor.root.updateMatrixWorld(true);
 const items=[],by={},radius=b.bodyType==='robot'?1.08:.94;
 const defs=[
 ['pelvis','spine_01',null,.080,.064,3.3,1.2],
 ['spine_02','neck_01','pelvis',.096,.075,4.0,.85],
 ['Head',null,'spine_02',.057,.057,1.0,.65],
 ['upperarm_l','lowerarm_l','spine_02',.036,.033,.82,1.7],
 ['lowerarm_l','hand_l','upperarm_l',.028,.026,.63,1.4],
 ['upperarm_r','lowerarm_r','spine_02',.036,.033,.82,1.7],
 ['lowerarm_r','hand_r','upperarm_r',.028,.026,.63,1.4],
 ['thigh_l','calf_l','pelvis',.053,.047,1.8,1.1],
 ['calf_l','foot_l','thigh_l',.037,.035,1.2,1.4],
 ['foot_l','ball_l','calf_l',.036,.029,.5,.65],
 ['thigh_r','calf_r','pelvis',.053,.047,1.8,1.1],
 ['calf_r','foot_r','thigh_r',.037,.035,1.2,1.4],
 ['foot_r','ball_r','calf_r',.036,.029,.5,.65]];
 const fallYaw=(b.a??0)+(b.fallDirection??Math.PI),moveYaw=b.animMoveA??b.replayMoveA??b.a??0,vel=clamp((b.animSpeed||0)*.20,0,1.2);
 const impulse=V(Math.cos(fallYaw)*.38+Math.cos(moveYaw)*vel,-.20,Math.sin(fallYaw)*.38+Math.sin(moveYaw)*vel);
 for(const [name,child,parent,rx,rz,mass,limit] of defs){
  const bone=actor.bones[name];if(!bone)throw Error('missing ragdoll bone '+name);
  const a=bonePos(bone),end=child&&actor.bones[child]?bonePos(actor.bones[child]):a.clone().add(V(0,.075,0));
  const axis=end.clone().sub(a),len=Math.max(.055,axis.length()),mid=a.clone().add(end).multiplyScalar(.5);
  const q=new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()),body=new C.Body({mass,position:cv(mid),quaternion:cq(q),linearDamping:.31,angularDamping:.60,collisionFilterGroup:2,collisionFilterMask:1});
  if(name==='Head')body.addShape(new C.Sphere(rx*radius));else body.addShape(new C.Box(new C.Vec3(rx*radius,Math.max(.025,len*.47),rz*radius)));
  body.velocity.copy(cv(impulse.clone().multiplyScalar(name==='pelvis'?1:.83)));body.angularVelocity.set(Math.sin(fallYaw)*.95,0,-Math.cos(fallYaw)*.95);world.addBody(body);
  const inv=q.clone().invert(),offset=a.clone().sub(mid).applyQuaternion(inv),rotation=inv.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  let item={name,bone,body,offset,rotation,depth:0};for(let p=bone.parent;p;p=p.parent)item.depth++;
  items.push(item);by[name]=item;
  if(parent&&by[parent]){
   let pa=by[parent].body,pb=body,anchor=cv(a),pivotA=new C.Vec3(),pivotB=new C.Vec3();pa.pointToLocalFrame(anchor,pivotA);pb.pointToLocalFrame(anchor,pivotB);
   let shared=axis.clone().normalize(),axisA=shared.clone().applyQuaternion(tq(pa.quaternion).invert()),axisB=shared.clone().applyQuaternion(q.clone().invert());
   const joint=new C.ConeTwistConstraint(pa,pb,{pivotA,pivotB,axisA:cv(axisA),axisB:cv(axisB),angle:limit,twistAngle:.85,maxForce:1200,collideConnected:false});world.addConstraint(joint);
  }
 }
 items.sort((a,b)=>a.depth-b.depth);
 return {world,items,acc:0,lastAge:b.deathAge||0,elapsed:0,apply(dt){
  this.acc+=clamp(dt,0,.05);
  for(let i=0;this.acc>=1/60&&i<4;i++){world.step(1/60);this.acc-=1/60;this.elapsed+=1/60}
  for(const item of items){
   const {bone,body,offset,rotation}=item,q=tq(body.quaternion),p=tv(body.position).add(offset.clone().applyQuaternion(q)),rot=q.multiply(rotation);
   if(![p.x,p.y,p.z,rot.x,rot.y,rot.z,rot.w].every(Number.isFinite)||p.distanceTo(actor.root.position)>3.5)throw Error('ragdoll unstable');
   bone.parent.updateWorldMatrix(true,false);bone.position.copy(bone.parent.worldToLocal(p));
   bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rot));bone.updateMatrixWorld(true);
  }
 }};
}

function createRenderer(bridge){
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 renderer.setPixelRatio(1);renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.autoClear=false;
 const canvas=renderer.domElement,scene=new THREE.Scene(),fpScene=new THREE.Scene();makeLights(scene);makeLights(fpScene);
 scene.fog=new THREE.FogExp2(0x92a6b1,.026);
 const camera=new THREE.PerspectiveCamera(65,1,.035,180),fpCamera=new THREE.PerspectiveCamera(65,1,.035,10);
 fpCamera.position.set(0,0,0);fpCamera.lookAt(1,0,0);
 const world=new THREE.Group(),studioWorld=new THREE.Group(),actorRoot=new THREE.Group(),fxRoot=new THREE.Group();scene.add(world,studioWorld,actorRoot,fxRoot);
 const vmRoot=new THREE.Group();fpScene.add(vmRoot);
 const std=(color,rough=.8,metal=0)=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal});
 const gunMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.56,metalness:.28,side:THREE.DoubleSide});
 let mapRef=null,rangeRef=null,actorMap=new Map(),frameSeen=0,lastTime=0,lastW=0,lastH=0,weaponCache=new Map(),activeFP=null;
 const groundMat=std(0x707a76,.95),wallMats=[std(0x627888),std(0x98795f),std(0x507f82)],trimMat=std(0x303d45,.63,.25),panelMat=std(0x25333a,.72);
 const shadowMat=new THREE.MeshBasicMaterial({color:0x1a2428,transparent:true,opacity:.27,depthWrite:false});
 const boardMats=[0xd6d7c8,0x293c49,0xd6d7c8,0x293c49,0xb96742].map(c=>std(c,.9));
 function box(parent,size,pos,mat){const m=new THREE.Mesh(new THREE.BoxGeometry(...size),mat);m.position.set(...pos);parent.add(m);return m}
 function disposeWorld(g){g.traverse(x=>{if(x.isMesh)x.geometry?.dispose()});g.clear()}
 function rebuild(map,boards){
  disposeWorld(world);mapRef=map;rangeRef=boards;
  let floor=new THREE.Mesh(new THREE.PlaneGeometry(150,150),groundMat);floor.rotation.x=-Math.PI/2;floor.position.set(12,-.006,12);world.add(floor);
  let grid=new THREE.GridHelper(50,50,0x596661,0x626e69);grid.position.set(12,.0008,12);world.add(grid);
  const cells=[[],[],[]],panels=[],trims=[];
  for(let z=0;z<map.length;z++)for(let x=0;x<map[z].length;x++){
   let t=map[z][x];if(!t)continue;cells[(t-1)%3].push([x+.5,.5,z+.5]);
   for(let side of [-1,1]){if(!map[z+side]?.[x]){let zz=z+(side>0?.986:.014);panels.push([x+.5,.54,zz,0]);trims.push([x+.07,.5,zz,0],[x+.93,.5,zz,0])}if(!map[z]?.[x+side]){let xx=x+(side>0?.986:.014);panels.push([xx,.54,z+.5,1]);trims.push([xx,.5,z+.07,1],[xx,.5,z+.93,1])}}
  }
  function inst(rows,size,mat){if(!rows.length)return;let m=new THREE.InstancedMesh(new THREE.BoxGeometry(...size),mat,rows.length),dummy=new THREE.Object3D();rows.forEach((r,i)=>{dummy.position.set(r[0],r[1],r[2]);dummy.rotation.set(0,(r[3]||0)*Math.PI/2,0);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix)});world.add(m)}
  cells.forEach((rows,i)=>inst(rows,[1,1,1],wallMats[i]));inst(panels,[.69,.44,.023],panelMat);inst(trims,[.052,.96,.04],trimMat);
  for(const b of boards||[]){
   box(world,[.045,.66,.62],[b.x,.59,b.y],boardMats[0]);box(world,[.06,.28,.07],[b.x,.14,b.y],trimMat);
   for(const sign of [-1,1])for(let i=0;i<5;i++){let disk=new THREE.Mesh(new THREE.CircleGeometry([.28,.225,.17,.115,.06][i],32),boardMats[i]);disk.rotation.y=sign*Math.PI/2;disk.position.set(b.x+sign*(.024+i*.001),.59,b.y);world.add(disk)}
  }
 }
 const sf=new THREE.Mesh(new THREE.PlaneGeometry(14,14),std(0x35434c,.9));sf.rotation.x=-Math.PI/2;sf.position.set(12,-.002,12);studioWorld.add(sf);
 const sg=new THREE.GridHelper(14,28,0x77919c,0x4b6470);sg.position.set(12,.002,12);studioWorld.add(sg);
 const shadowGeo=new THREE.CircleGeometry(.22,24);
 function disposeActor(a){actorRoot.remove(a.root);a.mixer?.stopAllAction();a.mixer?.uncacheRoot(a.rig);a.materials.forEach(m=>m.dispose());}
 function createActor(type){
  let t=templates[type];if(!t)return null;
  const root=new THREE.Group(),rig=cloneRig(t.group);root.add(rig);
  let source= findSkin(rig),skin=null,materials=[];
  rig.traverse(o=>{if(o.isSkinnedMesh){if(o.visible)skin=o;o.frustumCulled=false}if(o.isMesh){if(Array.isArray(o.material)){o.material=o.material.map(m=>m.clone());materials.push(...o.material)}else{o.material=o.material.clone();materials.push(o.material)}}});
  skin=skin||source;if(!skin)throw Error('actor rig clone failed');
  const bones=mapBones(skin.skeleton),mixer=new THREE.AnimationMixer(rig),actions={};
  const clips=motion.animations;
  for(const [name,clipName] of Object.entries(CLIPS)){
   const clip=clips.find(c=>c.name===clipName);if(!clip)continue;
   let a=mixer.clipAction(clip.clone());a.enabled=true;a.setEffectiveWeight(0);a.setEffectiveTimeScale(1);
   if(name==='death'||name==='land'){a.setLoop(THREE.LoopOnce,1);a.clampWhenFinished=true}
   a.play();actions[name]=a;
  }
  // Upper-body arm-only overlay; spine/hips remain driven by locomotion clips.
  for(const [name,clipName] of [['armed','Pistol_Idle_Loop'],['armReload','Pistol_Reload']]){
   const c=clips.find(x=>x.name===clipName);if(!c)continue;
   const tracks=c.tracks.filter(t=>/clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|ring_|pinky_|thumb_/.test(t.name));
   if(tracks.length){let clip=new THREE.AnimationClip(name,c.duration,tracks.map(t=>t.clone()));let a=mixer.clipAction(clip);a.setEffectiveWeight(0);a.play();actions[name]=a;}
  }
  rig.scale.setScalar((type==='human'?.895:.9)/t.height);
  root.add(new THREE.Mesh(shadowGeo,shadowMat));let shadow=root.children.at(-1);shadow.rotation.x=-Math.PI/2;shadow.position.y=.003;
  actorRoot.add(root);
  return {root,rig,bones,mixer,actions,materials,type,generated:t.generated,revision,seen:0,weights:{},gun:null,gunKey:'',shadow,death:false};
 }

 const hitCache=new WeakMap();
 function cacheHitPose(a,b){
  const bn=a.bones,local=k=>a.root.worldToLocal(bn[k].getWorldPosition(V())),shapes=[],scale=a.type==='robot'?1:.88;
  function seg(region,n1,n2,rx,rz,offset=0){
   if(!bn[n1]||!bn[n2])return;
   const p=local(n1),q=local(n2),d=q.clone().sub(p),L=d.length(),y=d.normalize();if(L<.001)return;
   let x=V(0,0,1).addScaledVector(y,-y.z);if(x.lengthSq()<.0001)x=V(1,0,0).addScaledVector(y,-y.x);x.normalize();const z=x.clone().cross(y).normalize();
   shapes.push({region,center:p.clone().add(q).multiplyScalar(.5).addScaledVector(y,offset),axes:[x,y,z],r:[rx*scale,Math.max(.025,L*.58),rz*scale]});
  }
  // Five central and nine regions per side: 23 bone-driven ellipsoids.
  // The region names retain the existing damage multipliers.
  function joint(region,name,rx,ry,rz,offset=0){
   const bone=bn[name];if(!bone)return;
   const rotation=a.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
   const axes=[V(1,0,0),V(0,1,0),V(0,0,1)].map(axis=>axis.applyQuaternion(rotation));
   const center=local(name);
   if(offset&&bn.neck_01&&name==='Head')center.addScaledVector(local('Head').sub(local('neck_01')).normalize(),offset);
   shapes.push({region,center,axes,r:[rx*scale,ry,rz*scale]});
  }
  joint('abdomen','pelvis',.085,.052,.080);
  seg('abdomen','pelvis','spine_02',.060,.10);
  seg('chest','spine_02','neck_01',.075,.115);
  seg('neck','neck_01','Head',.025,.027);
  joint('head','Head',.062,.064,.066,.030);
  for(const side of ['l','r']){
   joint('upperArm','upperarm_'+side,.044,.040,.043);
   seg('upperArm','upperarm_'+side,'lowerarm_'+side,.037,.038);
   joint('forearm','lowerarm_'+side,.031,.030,.031);
   seg('forearm','lowerarm_'+side,'hand_'+side,.031,.031);
   seg('hand','hand_'+side,'middle_01_'+side,.029,.025);
   seg('thigh','thigh_'+side,'calf_'+side,.051,.048);
   joint('shin','calf_'+side,.037,.035,.036);
   seg('shin','calf_'+side,'foot_'+side,.037,.034);
   seg('foot','foot_'+side,'ball_'+side,.037,.028);
  }
  if(shapes.length===23)hitCache.set(b,{shapes,frame:frameSeen});else hitCache.delete(b);
 }
 function hitShapes(b){
  const cached=hitCache.get(b);if(!cached||cached.shapes.length!==23||!b.alive||bridge.state().quality==='compat'||frameSeen-cached.frame>1)return null;
  const a=cached.shapes;
  const yaw=Math.PI/2-(b.a??b.replayA??0),q=new THREE.Quaternion().setFromAxisAngle(up,yaw),pos=V(b.x,b.z||0,b.y);
  return a.map((s,i)=>({part:s.region,partId:i,region:s.region,center:s.center.clone().applyQuaternion(q).add(pos).toArray(),axes:s.axes.map(v=>v.clone().applyQuaternion(q).toArray()),r:s.r.slice()}));
 }

 function actorKey(b,i){return b.studio?'studio:'+b.bodyType:b.corpse?'corpse:'+String(b.replayLife??i):b.replayLife?'life:'+b.replayLife:'actor:'+i;}
 function weaponPart(w,aim,type,third=false){
  let key=w.kind+':'+aim+':'+type+':'+third,old=weaponCache.get(key);if(old)return old;
  let m=bridge.weaponGeometry(w,aim,third,type),a=m.out;
  const parts={m,base:meshFromArray(a.slice(0,m.magStart).concat(a.slice(m.magEnd,third?a.length:m.armStart),third?[]:a.slice(m.leftEnd)),gunMat),mag:meshFromArray(a.slice(m.magStart,m.magEnd),gunMat)};
  if(!third){parts.left=meshFromArray(a.slice(m.leftStart,m.leftEnd),gunMat);parts.arm=meshFromArray(a.slice(m.armStart,m.armEnd),gunMat)}
  weaponCache.set(key,parts);return parts;
 }
 function attachGun(actor,b,w){
  let key=w.kind;if(actor.gunKey!==key){
   if(actor.gun)actor.root.remove(actor.gun);
   const p=weaponPart(w,true,actor.type,true),g=new THREE.Group();g.add(p.base.clone(),p.mag.clone());g.scale.setScalar(.38);actor.root.add(g);actor.gun=g;actor.gunKey=key;
  }
  const g=actor.gun;g.visible=!b.inspection&&!b.corpse&&!b.training;
  if(!g.visible)return;
  const hand=actor.bones.hand_r;if(!hand){g.visible=false;return}
  // Native rig hand position anchors the weapon. Long-gun-specific animations are
  // not yet available; pistol arm clips are used as an interim upper-body layer.
  const h=actor.root.worldToLocal(hand.getWorldPosition(V()));
  const a=Number(b.pitchNorm||0),roll=b.reload?-.22*Math.sin(Math.PI*(b.reloadProgress||0)):0;
  g.rotation.set(roll,-Math.PI/2,0,'YXZ');
  const anchor=V(({AR:.52,SMG:.53,SR:.57,SG:.54}[w.kind]||.52)*.38,-.239*.38,.10*.38).applyQuaternion(g.quaternion);
  g.position.copy(h).sub(anchor);g.position.y+=.007;
 }
 function animateActor(b,i,dt,state,hidden=false){
  const type=b.bodyType==='robot'?'robot':'human',key=hidden?'local-player':actorKey(b,i);
  let a=actorMap.get(key);if(a&&(a.type!==type||a.revision!==revision)){disposeActor(a);actorMap.delete(key);a=null}
  if(!a){a=createActor(type);if(!a)return;actorMap.set(key,a)}
  a.seen=frameSeen;if(a.ragdoll&&(!b.corpse||(b.deathAge||0)<a.ragdoll.lastAge)){disposeActor(a);a=createActor(type);if(!a){actorMap.delete(key);return}actorMap.set(key,a);a.seen=frameSeen;}a.root.visible=!!(b.alive||b.corpse);if(!a.root.visible)return;
  a.root.position.set(b.x,b.z||0,b.y);a.root.rotation.set(0,Math.PI/2-(b.a??b.replayA??0),0);
  const speed=clamp(b.animSpeed??b.speed??b.replaySpeed??0,0,13),stance=b.stance||'stand',air=(b.z||0)>.015;
  let selected=b.corpse?'death':b.inspection?'idle':stance==='slide'?'slide':stance==='prone'?'prone':air?'jump':stance==='crouch'?(speed>.15?'crouch':'crouchIdle'):speed<.16?'idle':speed<2.8?'walk':speed<7.9?'jog':'run';
  if(!a.actions[selected])selected='idle';
  const target={};for(let k of Object.keys(a.actions))target[k]=0;target[selected]=1;
  if(!b.corpse&&!b.inspection&&!b.training&&!air&&stance!=='slide'&&stance!=='prone'){
   target.armed=b.reload?0:(speed>8?.35:.88);target.armReload=b.reload?1:0;
  }
  if(b.corpse&&!a.death){a.actions.death?.reset().play();a.death=true}
  if(!b.corpse)a.death=false;
  for(const [k,act] of Object.entries(a.actions)){
   let current=a.weights[k]||0,goal=target[k]||0,blend=b.corpse?1:1-Math.exp(-Math.max(dt,.001)*12);
   if(!a.initialized)current=goal;
   current+= (goal-current)*blend;a.weights[k]=current;act.setEffectiveWeight(current);
   let timescale=k==='walk'?clamp(speed/1.65,.65,1.5):k==='jog'?clamp(speed/5.5,.65,1.45):k==='run'?clamp(speed/9.0,.8,1.35):1;
   act.setEffectiveTimeScale(timescale);
  }
  a.initialized=true;
  if(b.corpse&&a.actions.death){
   const act=a.actions.death,clip=act.getClip();act.paused=true;act.time=clamp((b.deathAge||0)/.95,0,1)*Math.max(0,clip.duration-.001);
  }else if(a.actions.death)a.actions.death.paused=false;
  if(b.reload&&a.actions.armReload){const act=a.actions.armReload;act.paused=true;act.time=clamp(b.reloadProgress||0,0,.999)*act.getClip().duration;}else if(a.actions.armReload)a.actions.armReload.paused=false;
  a.mixer.update(dt);
  // Use the authored low crouch clip as a temporary prone/slide substitute. A
  // fully authored prone locomotion and physical ragdoll are not claimed here.
  if(stance==='prone'&&!b.corpse){a.rig.rotation.x=-Math.PI/2*.78;a.rig.position.set(0,.13,0)}else{a.rig.rotation.set(0,0,0);a.rig.position.set(0,0,0)}
  if(b.corpse){const alpha=clamp(b.opacity??1,0,1);for(let m of a.materials){m.transparent=alpha<.999;m.opacity=alpha;m.depthWrite=alpha>.45;}a.shadow.visible=false}else{for(let m of a.materials){m.transparent=false;m.opacity=1;m.depthWrite=true}a.shadow.visible=true}
  a.root.updateMatrixWorld(true);
  if(b.corpse&&(b.deathAge||0)>=.24&&!a.ragdollFailed){
   try{if(!a.ragdoll)a.ragdoll=makeRagdoll(a,b,b.studio?[]:state.map);if(a.ragdoll){a.ragdoll.lastAge=b.deathAge||0;a.ragdoll.apply(dt)}}catch(e){a.ragdoll=null;a.ragdollFailed=true;console.warn('Death physics fallback',e)}
  }
  a.root.updateMatrixWorld(true);
  if(!b.corpse)cacheHitPose(a,b);
  if(hidden){a.root.visible=false;return;}
  attachGun(a,b,state.weapons[b.slot||0]||state.weapons[0]);
 }
 function setupFP(w,aim,type){
  let key=w.kind+':'+aim+':'+type;if(activeFP?.key===key)return activeFP;
  vmRoot.clear();
  const p=weaponPart(w,aim,type),group=new THREE.Group(),base=p.base.clone(),mag=p.mag.clone(),left=p.left.clone(),arm=p.arm.clone();
  group.add(base,mag,left,arm);let muzzle=new THREE.Mesh(new THREE.SphereGeometry(.04,7,5),new THREE.MeshBasicMaterial({color:0xffc36c}));muzzle.position.copy(A(p.m.tr([p.m.front+.04,p.m.shroudY,0])));muzzle.scale.set(2.4,.8,.8);muzzle.visible=false;group.add(muzzle);vmRoot.add(group);
  const armMat=std(type==='robot'?0x4d5860:0x55594f,.7,type==='robot'?.35:.08),armGeo=new THREE.CylinderGeometry(.058,.075,1,8);
  let upper=new THREE.Mesh(armGeo,armMat),fore=new THREE.Mesh(armGeo,armMat);group.add(upper,fore);upper.visible=fore.visible=false;
  activeFP={key,p,group,base,mag,left,arm,upper,fore,muzzle};return activeFP;
 }
 function setSegment(mesh,a,b){let d=b.clone().sub(a);mesh.position.copy(a).add(b).multiplyScalar(.5);mesh.scale.set(1,d.length(),1);mesh.quaternion.setFromUnitVectors(up,d.normalize())}
 function renderFP(state,aim){
  const b=state.player,w=state.weapons[b.slot];if(!w||!b.alive)return;if(aim&&w.kind==='SR'&&!b.reloading)return;
  let v=setupFP(w,aim,b.bodyType==='robot'?'robot':'human'),m=v.p.m,phase=b.visualPhase||0,speed=clamp((b.animSpeed||0)/7,0,1),rp=b.reloading?clamp(1-(b.reloading-state.elapsed)/w.reload,0,1):0;
  v.group.rotation.set(0,0,0);v.group.position.set(0,aim?0:-Math.cos(phase*2)*.013*speed,aim?0:Math.sin(phase)*.012*speed);
  v.muzzle.visible=!!state.flash&&!b.reloading;v.mag.position.set(0,0,0);v.left.position.set(0,0,0);v.arm.visible=true;v.mag.visible=true;v.upper.visible=v.fore.visible=false;
  if(b.reloading){
   let support=[m.palmX-.07,-.217,-.10],mo=bridge.reloadMotion(rp,support,[m.mx+.01,-.31,-.065],[m.rear+.24,-.045,-.065]),pivot=A(m.tr([m.rear+.13,-.239,.10]));
   const q=new THREE.Quaternion().setFromAxisAngle(V(0,0,1),mo.pitch).multiply(new THREE.Quaternion().setFromAxisAngle(V(1,0,0),mo.roll));
   v.group.quaternion.copy(q);v.group.position.add(pivot.clone().sub(pivot.clone().applyQuaternion(q)));v.group.position.y-=.05*Math.sin(Math.PI*rp);
   v.mag.position.copy(A(m.tr([m.mx+mo.mag[0],mo.mag[1],mo.mag[2]])).sub(A(m.tr([m.mx,0,0]))));v.mag.visible=mo.visible;
   v.left.position.copy(A(m.tr(mo.hand)).sub(A(m.tr(support))));v.arm.visible=false;v.upper.visible=v.fore.visible=true;
   let e=A(m.tr([.28,-.39,-.24])),wrist=A(m.tr([mo.hand[0]-.05,mo.hand[1]-.032,mo.hand[2]-.02]));setSegment(v.upper,A(m.tr([.16,-.45,-.34])),e);setSegment(v.fore,e,wrist);
  }else if(state.shake>0)v.group.position.x-=state.shake*.16;
  renderer.clearDepth();renderer.render(fpScene,fpCamera);
 }
 const fxMat=new THREE.MeshBasicMaterial({color:0xffbc74});const fxGeo=new THREE.SphereGeometry(.015,5,4);
 const holeMat=new THREE.MeshBasicMaterial({color:0x172128});const holeGeo=new THREE.CircleGeometry(.010,12);const holePool=Array.from({length:120},()=>{let m=new THREE.Mesh(holeGeo,holeMat);fxRoot.add(m);m.visible=false;return m});
 const fxPool=Array.from({length:36},()=>{let m=new THREE.Mesh(fxGeo,fxMat);fxRoot.add(m);m.visible=false;return m});
 function frame(cam,actors,aim,eye,weapon,studio=false){
  const st=bridge.state();let w=Math.max(240,Math.round(st.W*(st.quality==='low'?.65:st.scale))),h=Math.max(160,Math.round(st.H*(st.quality==='low'?.65:st.scale)));
  if(w!==lastW||h!==lastH){renderer.setSize(w,h,false);lastW=w;lastH=h}
  if(renderer.getContext().isContextLost())return false;
  const now=performance.now(),dt=st.paused||st.studioPaused?0:clamp((now-(lastTime||now))/1000,0,.05);lastTime=now;frameSeen++;
  if(st.map!==mapRef||st.boards!==rangeRef)rebuild(st.map,st.boards);
  world.visible=!studio;studioWorld.visible=studio;
  const fov=aim?st.aimFov:st.FOV,aspect=w/h;
  camera.aspect=aspect;camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(fov/2)/aspect));camera.position.set(cam.x,eye,cam.y);camera.lookAt(cam.x+Math.cos(cam.a),eye,cam.y+Math.sin(cam.a));camera.updateProjectionMatrix();camera.projectionMatrix.elements[9]=2*clamp(cam.pitch||0,-st.H*.3,st.H*.3)/st.H;
  fpCamera.aspect=aspect;fpCamera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(st.FOV/2)/aspect));fpCamera.updateProjectionMatrix();
  actors.forEach((b,i)=>{if((b.alive||b.corpse)&&Math.hypot(b.x-cam.x,b.y-cam.y)<45)animateActor(b,i,dt,st)});
  // Local first-person player uses the same animated skeleton as NPCs for
  // incoming-hit queries, but is not drawn over the first-person camera.
  if(!studio&&cam===st.player&&st.player?.alive)animateActor(st.player,-1,dt,st,true);
  for(const [k,a] of actorMap){if(a.seen!==frameSeen){disposeActor(a);actorMap.delete(k)}}
  fxPool.forEach((m,i)=>{let f=!studio&&st.fx[i],t=f?st.elapsed-f.t:1;m.visible=!!f&&t>=0&&t<.32;if(m.visible){m.position.set(f.x,f.z+t*.3,f.y);m.scale.setScalar(Math.max(.1,1-t/.32))}});
  holePool.forEach((m,i)=>{let h=!studio&&st.holes[st.holes.length-1-i];m.visible=!!h;if(h){m.position.set(h.point[0]+h.side*.003,h.point[1],h.point[2]);m.rotation.y=h.side*Math.PI/2;}});
  renderer.clear(true,true,true);renderer.render(scene,camera);if(weapon)renderFP(st,aim);
  bridge.composite(canvas);
  return true;
 }
 return {frame,canvas,hitShapes,assetStatus:status,engine:'Three.js '+THREE.REVISION};
}
window.SkybreakV1={createRenderer,status,build:BUILD};
