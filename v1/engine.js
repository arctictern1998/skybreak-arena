import * as THREE from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {clone as cloneRig} from './vendor/SkeletonUtils.js';

const BUILD='1.0.0-alpha.5';
const ASSETS={human:'https://v3b.fal.media/files/b/0ab5340f/MxdiszWS4cd_vt89hbal3_base_basic_pbr.glb',robot:'https://v3b.fal.media/files/b/0ab53411/2BQnHCqRE62R05QnR3ddu_base_basic_pbr.glb'};
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z), A=a=>V(...a);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const up=V(0,1,0),forward=V(1,0,0);
const MAIN=['pelvis','spine_01','spine_02','spine_03','neck_01','Head','clavicle_l','upperarm_l','lowerarm_l','hand_l','clavicle_r','upperarm_r','lowerarm_r','hand_r','thigh_l','calf_l','foot_l','ball_l','thigh_r','calf_r','foot_r','ball_r'];
const NEXT={pelvis:'spine_01',spine_01:'spine_02',spine_02:'spine_03',spine_03:'neck_01',neck_01:'Head',clavicle_l:'upperarm_l',clavicle_r:'upperarm_r',upperarm_l:'lowerarm_l',upperarm_r:'lowerarm_r',lowerarm_l:'hand_l',lowerarm_r:'hand_r',hand_l:'middle_01_l',hand_r:'middle_01_r',thigh_l:'calf_l',thigh_r:'calf_r',calf_l:'foot_l',calf_r:'foot_r',foot_l:'ball_l',foot_r:'ball_r'};
const CLIPS={idle:'Idle_Loop',walk:'Walk_Loop',jog:'Jog_Fwd_Loop',run:'Sprint_Loop',crouchIdle:'Crouch_Idle_Loop',crouch:'Crouch_Fwd_Loop',jump:'Jump_Loop',land:'Jump_Land',prone:'Crouch_Idle_Loop',aim:'Pistol_Idle_Loop',reload:'Pistol_Reload',death:'Death01'};
const loader=new GLTFLoader();
const status={engine:'Three.js r170',physics:'controlled fall / ground contact',motion:'loading',human:'loading',robot:'loading'};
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

 // Tactical locomotion. All dimensions are actor-local grid units (2m per cell).
 // The skeleton's actual limb lengths are preserved; targets use two-bone IK.
 function localPoint(a,k){return a.root.worldToLocal(a.bones[k].getWorldPosition(V()));}
 function worldDir(a,v){return v.clone().applyQuaternion(a.root.getWorldQuaternion(new THREE.Quaternion()));}
 function setBonePoint(a,k,p){const b=a.bones[k];if(!b)return;b.parent.updateWorldMatrix(true,false);b.position.copy(b.parent.worldToLocal(a.root.localToWorld(p.clone())));b.updateMatrixWorld(true);}
 function aimBone(a,k,next,d){if(!a.bones[k]||!a.bones[next]||d.lengthSq()<1e-8)return;orientBone(a.bones[k],a.bones[next],worldDir(a,d));}
 function limb(a,upper,lower,end,target,pole){
  if(!a.bones[upper]||!a.bones[lower]||!a.bones[end])return;
  const h=localPoint(a,upper),k=localPoint(a,lower),f=localPoint(a,end);
  const L=h.distanceTo(k),M=k.distanceTo(f);if(L<.005||M<.005)return;
  const delta=target.clone().sub(h),raw=delta.length();if(raw<.00001)return;
  const n=delta.multiplyScalar(1/raw),D=clamp(raw,Math.abs(L-M)+.001,(L+M)*.995);
  const d=(L*L-M*M+D*D)/(2*D),height=Math.sqrt(Math.max(0,L*L-d*d));
  let p=pole.clone().addScaledVector(n,-pole.dot(n));
  if(p.lengthSq()<.00001)p=V(1,0,0).addScaledVector(n,-n.x);
  p.normalize();
  const joint=h.clone().addScaledVector(n,d).addScaledVector(p,height),tip=h.clone().addScaledVector(n,D);
  aimBone(a,upper,lower,joint.clone().sub(h));
  aimBone(a,lower,end,tip.sub(localPoint(a,lower)));
 }
 function prepareTactical(a){
  a.root.updateMatrixWorld(true);
  const bn=a.bones,rest={};
  for(const [name,b] of Object.entries(bn))rest[name]={p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()};
  const points={};for(const k of MAIN)if(bn[k])points[k]=localPoint(a,k);
  const legs={};
  for(const side of ['l','r']){
   const hip=points['thigh_'+side],knee=points['calf_'+side],ankle=points['foot_'+side],toe=points['ball_'+side];
   legs[side]={length:hip.distanceTo(knee)+knee.distanceTo(ankle),side:Math.sign(hip.x-points.pelvis.x)|| (side==='l'?-1:1),ankle:clamp(ankle.y, .025,.075),x:ankle.x-points.pelvis.x,z:ankle.z-points.pelvis.z,toe:toe.clone().sub(ankle)};
  }
  const headRotation=a.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(bn.Head.getWorldQuaternion(new THREE.Quaternion()));
  a.tactical={rest,points,legs,headRotation,blend:null};
 }
 function restoreTactical(a){
  a.rig.rotation.set(0,0,0);a.rig.position.set(0,0,0);
  for(const [name,v] of Object.entries(a.tactical.rest)){const b=a.bones[name];b.position.copy(v.p);b.quaternion.copy(v.q);b.scale.copy(v.s);}
  a.root.updateMatrixWorld(true);
 }
 // A separate ground-aligned prone pose, not a shortened standing or kneeling pose.
 function applyProne(a,b,w,state){
  if(w<.001)return;
  const t=a.tactical,bn=a.bones;
  const old={};for(const [k,v] of Object.entries(bn))old[k]={p:v.position.clone(),q:v.quaternion.clone()};
  const oldRigQ=a.rig.quaternion.clone(),oldRigP=a.rig.position.clone();
  restoreTactical(a);
  // Rotate the entire neutral body onto its stomach. In actor coordinates +Z
  // is forward; this rotation makes the spine horizontal and the face down.
  a.rig.rotation.x=Math.PI/2;
  a.rig.position.set(0,.105+t.points.pelvis.z,-t.points.pelvis.y);
  a.root.updateMatrixWorld(true);
  const hip=localPoint(a,'pelvis');
  const moving=clamp((b.animSpeed??b.speed??0)/2.1,0,1),phase=b.visualPhase||0;
  for(const [i,side] of ['l','r'].entries()){
   const leg=t.legs[side],h=localPoint(a,'thigh_'+side);
   const deltaX=leg.side*(.035+.008*moving*Math.sin(phase+i*Math.PI));
   const ankleY=.039+.009*moving*Math.max(0,Math.sin(phase+i*Math.PI));
   const dz=Math.sqrt(Math.max(.001,(leg.length*.985)**2-deltaX**2-(h.y-ankleY)**2));
   const foot=V(h.x+deltaX,ankleY,h.z-dz);
   // Nearly straight legs: a shallow outward bend, never a raised knee.
   limb(a,'thigh_'+side,'calf_'+side,'foot_'+side,foot,V(leg.side*.85,-.12,0));
   aimBone(a,'foot_'+side,'ball_'+side,V(0,-.12,-1));
  }
  // Raise only the neck/head enough to see forward, keeping the chest flat.
  aimBone(a,'neck_01','Head',V(0,.52,1));
  const head=bn.Head,worldHead=a.root.getWorldQuaternion(new THREE.Quaternion()).multiply(t.headRotation);
  head.quaternion.copy(head.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldHead));
  head.updateMatrixWorld(true);
  const neck=localPoint(a,'neck_01'),right=localPoint(a,'upperarm_r'),left=localPoint(a,'upperarm_l');
  const sign=Math.sign(right.x-left.x)||1;
  const weapon=state.weapons[b.slot||0]||state.weapons[0],kind=weapon.kind;
  const distance=({AR:.103,SMG:.046,SR:.114,SG:.106})[kind]||.10;
  const grip=V(neck.x+sign*.05,.095,neck.z+.085),support=grip.clone().add(V(-sign*.085,-.012,distance));
  const reload=!!(b.reload||b.reloading),rp=clamp(b.reloadProgress??(b.reloading?1-(b.reloading-state.elapsed)/(weapon.reload||1):0),0,1);
  if(reload){const arc=Math.sin(Math.PI*rp);support.y+=.04*arc;support.z-=.055*arc;}
  for(const [side,hand] of [['r',grip],['l',support]]){
   const lateral=side==='r'?sign:-sign;
   limb(a,'upperarm_'+side,'lowerarm_'+side,'hand_'+side,hand,V(lateral*.9,-.7,-.1));
   if(bn['middle_01_'+side])aimBone(a,'hand_'+side,'middle_01_'+side,V(0,-.6,.8));
  }
  // Blend local joint transforms and the body pitch across posture changes.
  for(const [k,v] of Object.entries(bn)){
   v.position.lerp(old[k].p,1-w);
   v.quaternion.slerp(old[k].q,1-w);
  }
  a.rig.quaternion.slerp(oldRigQ,1-w);
  a.rig.position.lerp(oldRigP,1-w);
  a.root.updateMatrixWorld(true);
  // Correct actual bone contact points against the floor, not model height.
  let lowest=Infinity;
  for(const [name,r] of [['pelvis',.060],['spine_02',.065],['spine_03',.065],['Head',.064],['thigh_l',.039],['thigh_r',.039],['calf_l',.031],['calf_r',.031],['foot_l',.024],['foot_r',.024],['ball_l',.016],['ball_r',.016],['lowerarm_l',.026],['lowerarm_r',.026],['hand_l',.023],['hand_r',.023]]){
   if(bn[name])lowest=Math.min(lowest,localPoint(a,name).y-r);
  }
  if(Number.isFinite(lowest))a.rig.position.y+=lowest<0?-lowest:-Math.min(lowest,.03)*w;
  a.root.updateMatrixWorld(true);
 }
 function tacticalMotion(a,b,dt,state){
  const t=a.tactical,pts=t.points,bn=a.bones;
  restoreTactical(a);
  const age=Math.max(0,b.deathAge||0),dead=!!b.corpse,death=smooth(age/.76),relax=dead?smooth(age/.30):0;
  const speed=clamp(b.animSpeed??b.speed??b.replaySpeed??0,0,13)*(1-relax);
  const phase=b.visualPhase??0,clock=b.motionClock??0;
  const face=b.a??b.replayA??0,move=b.stance==='slide'&&Math.hypot(b.slideX||0,b.slideY||0)>.1?Math.atan2(b.slideY,b.slideX):(b.animMoveA??b.replayMoveA??b.moveA??face),rel=move-face;
  const dir=V(-Math.sin(rel),0,Math.cos(rel));
  const stance=b.stance||'stand',air=(b.z||0)>.015&&!dead;
  const goal={crouch:+(stance==='crouch'),slide:+(stance==='slide'),prone:+(stance==='prone'),air:+air};
  if(!t.blend||dead||b.studio&&a.lastStudioPose!==stance)t.blend={...goal};
  else for(const k of Object.keys(goal))t.blend[k]+=(goal[k]-t.blend[k])*(1-Math.exp(-Math.max(0,dt)*(k==='slide'?(goal.slide?36:17):15)));
  a.lastStudioPose=stance;
  const w=t.blend,slide=w.slide*(1-relax),prone=w.prone*(1-relax),crouch=w.crouch*(1-slide)*(1-prone);
  const run=smooth((speed-5.0)/4.8),moving=smooth(speed/.65)*(1-slide)*(1-prone)*(1-w.air);
  const gait=moving*(1-.38*crouch);
  const stepHalf=(.035+.11*smooth(speed/6.9)+.028*run)*gait;
  const lift=(.022+.033*run)*gait;
  const support=.58-.17*run;
  const feet={};
  for(const [i,side] of ['l','r'].entries()){
   const leg=t.legs[side],u=((phase/(2*Math.PI)+i*.5)%1+1)%1;
   const swing=u>=support,q=swing?(u-support)/(1-support):u/support;
   const travel=swing?-stepHalf+2*stepHalf*smooth(q):stepHalf-2*stepHalf*q;
   const foot=V(pts.pelvis.x+leg.x,leg.ankle,pts.pelvis.z+leg.z);
   foot.addScaledVector(dir,travel);if(swing)foot.y+=Math.pow(Math.sin(Math.PI*q),1.7)*lift;
   // Feet lead the body during a slide; one leg is extended and the other bent.
   const slideSide=V(dir.z,0,-dir.x);
   const slideFoot=pts.pelvis.clone().addScaledVector(slideSide,leg.side*(i===0?.080:.115)).addScaledVector(dir,i===0?.345:.225);
   slideFoot.y=leg.ankle;
   foot.lerp(slideFoot,slide);
   foot.lerp(V(pts.pelvis.x+leg.side*.075,leg.ankle,pts.pelvis.z-.265),prone);
   if(w.air>0){foot.y+=(i===0?.085:.12)*w.air;foot.z+=(i===0?.045:-.045)*w.air;}
   if(dead){foot.lerp(V(pts.pelvis.x+leg.side*.075,leg.ankle,pts.pelvis.z+(i===0?.05:-.035)),relax);}
   feet[side]=foot;
  }
  const hip=pts.pelvis.clone();
  hip.y-=.025*gait+.008*gait*Math.cos(phase*2)+.135*crouch+.270*prone+.042*w.air;
  // Absolute low seated target: 0.080 grid = 16 cm above the ground.
  hip.y+=(.080-hip.y)*slide;
  hip.y-=dead?.11*smooth(age/.20)*(1-.48*death):0;
  hip.addScaledVector(dir,.025*run*gait-.055*slide);
  // Lower pelvis if necessary so every stance/support foot stays within leg reach.
  for(const side of ['l','r']){
   const leg=t.legs[side],foot=feet[side],offset=pts['thigh_'+side].clone().sub(pts.pelvis),h=hip.clone().add(offset);
   const dx=h.x-foot.x,dz=h.z-foot.z;
   const ymax=foot.y+Math.sqrt(Math.max(.006,(leg.length*.985)**2-dx*dx-dz*dz))-offset.y;
   hip.y=Math.min(hip.y,ymax);
  }
  hip.y=Math.max(.11*(1-slide)+.075*slide,hip.y);
  setBonePoint(a,'pelvis',hip);
  // Compact torso and level head: no exaggerated counter-rotation or vertical bouncing.
  const lean=V(0,1,0).addScaledVector(dir,(.045+.135*run)*gait+.19*crouch);
  // Recline the torso ~45 degrees at full slide while keeping the gaze forward.
  lean.lerp(V(0,1,0).addScaledVector(dir,-1.12).normalize(),slide);
  lean.z+=.8*prone;lean.x+=Math.sin(phase)*.025*gait;
  lean.normalize();
  for(const [k,next] of [['pelvis','spine_01'],['spine_01','spine_02'],['spine_02','spine_03'],['spine_03','neck_01']]){
   const original=pts[next].clone().sub(pts[k]).normalize();
   aimBone(a,k,next,original.lerp(lean,k==='pelvis'?.20+.55*slide:.56+.40*slide));
  }
  aimBone(a,'neck_01','Head',V(0,1,prone*.45));
  for(const side of ['l','r']){
   const leg=t.legs[side],pole=V(0,0,1).add(V(leg.side*.09,0,0));
   // Bend the trailing knee outward rather than lifting it toward the chest.
   pole.lerp(V(dir.z*leg.side*.90,.65,-dir.x*leg.side*.90),slide);
   limb(a,'thigh_'+side,'calf_'+side,'foot_'+side,feet[side],pole);
   const toeDir=V(0,0,1).addScaledVector(dir,slide*.3);
   toeDir.y=slide*.04+prone*.40;
   aimBone(a,'foot_'+side,'ball_'+side,toeDir);
  }
  // Keep both hands near a rifle-ready position. Arms no longer pump like
  // unarmed sprint clips, and the head remains aimed forward.
  const neck=localPoint(a,'neck_01'),right=localPoint(a,'upperarm_r'),left=localPoint(a,'upperarm_l');
  const rsign=Math.sign(right.x-left.x)||1;
  const weapon=state.weapons[b.slot||0]||state.weapons[0],kind=weapon.kind;
  const supportDistance=({AR:.103,SMG:.046,SR:.114,SG:.106})[kind]||.10;
  const low=(b.sprinting&&!b.ads?.042:0)*gait;
  const grip=V(neck.x+rsign*.048,neck.y-(b.ads?.075:.118)-low,neck.z+.115);
  grip.y+=Math.sin(phase*2)*.003*gait;
  const supportHand=grip.clone().add(V(-rsign*.084,.013,supportDistance));
  const reload=!!(b.reload||b.reloading)&&!dead,rp=clamp(b.reloadProgress??(b.reloading?1-(b.reloading-state.elapsed)/(weapon.reload||1):0),0,1);
  if(reload){const arc=Math.sin(Math.PI*rp);supportHand.y-=.085*arc;supportHand.z-=.06*arc;supportHand.x-=rsign*.015*arc;}
  for(const [side,shoulder,hand] of [['r',right,grip],['l',left,supportHand]]){
   const sign=side==='r'?rsign:-rsign;
   const restHand=shoulder.clone().add(V(sign*.055,-.22, .018));
   if(b.inspection)hand.copy(restHand).add(V(0,0,Math.sin(phase+(side==='l'?Math.PI:0))*.025*gait));
   if(dead)hand.lerp(restHand.clone().add(V(sign*.045,.035,.035)),relax);
   limb(a,'upperarm_'+side,'lowerarm_'+side,'hand_'+side,hand,V(sign*.45,-1,.12));
   if(bn['middle_01_'+side])aimBone(a,'hand_'+side,'middle_01_'+side,b.inspection||dead?V(sign*.1,-1,.12):V(0,-.82,.30));
  }
  if(!dead)applyProne(a,b,prone,state);
  a.root.updateMatrixWorld(true);
  if(dead){
   // Directional, damped collapse. No live ragdoll handover or repeated impulse.
   const fall=smooth((age-.06)/.70),dir=V(-Math.sin(b.fallDirection??Math.PI),0,Math.cos(b.fallDirection??Math.PI)),axis=up.clone().cross(dir).normalize();
   const q=new THREE.Quaternion().setFromAxisAngle(axis,fall*Math.PI*.49);
   const pivot=localPoint(a,'pelvis');
   a.rig.quaternion.copy(q);
   a.rig.position.copy(pivot.clone().sub(pivot.clone().applyQuaternion(q)));
   a.rig.position.addScaledVector(dir,.10*fall*clamp(b.fallReach??1,.45,1));
   a.rig.position.y-=fall*Math.max(0,pivot.y-.065)+(b.z||0)*death;
   a.root.updateMatrixWorld(true);
   const supports=[['Head',.067],['pelvis',.069],['spine_03',.07],['upperarm_l',.039],['upperarm_r',.039],['lowerarm_l',.032],['lowerarm_r',.032],['calf_l',.037],['calf_r',.037],['foot_l',.029],['foot_r',.029],['ball_l',.018],['ball_r',.018]];
   let floor=Infinity;for(const [k,r] of supports)if(bn[k])floor=Math.min(floor,localPoint(a,k).y-r+(b.z||0));
   if(Number.isFinite(floor)){if(floor<0)a.rig.position.y-=floor;else a.rig.position.y-=floor*smooth((age-.40)/.33);}
  }
  a.root.updateMatrixWorld(true);
 }

 function animateActor(b,i,dt,state,hidden=false){
  const type=b.bodyType==='robot'?'robot':'human',key=hidden?'local-player':actorKey(b,i);
  let a=actorMap.get(key);
  if(a&&(a.type!==type||a.revision!==revision||a.wasCorpse!==undefined&&a.wasCorpse!==!!b.corpse)){disposeActor(a);actorMap.delete(key);a=null;}
  if(!a){a=createActor(type);if(!a)return;actorMap.set(key,a);prepareTactical(a);}
  a.wasCorpse=!!b.corpse;a.seen=frameSeen;a.root.visible=!!(b.alive||b.corpse);if(!a.root.visible)return;
  a.root.position.set(b.x,b.z||0,b.y);a.root.rotation.set(0,Math.PI/2-(b.a??b.replayA??0),0);
  tacticalMotion(a,b,dt,state);
  if(b.corpse){
   const alpha=clamp(b.opacity??1,0,1);
   for(const m of a.materials){m.transparent=alpha<.999;m.opacity=alpha;m.depthWrite=alpha>.45;}
   a.shadow.visible=false;
  }else{
   for(const m of a.materials){m.transparent=false;m.opacity=1;m.depthWrite=true;}
   a.shadow.visible=true;cacheHitPose(a,b);
  }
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
