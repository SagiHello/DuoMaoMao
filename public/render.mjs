import * as T from 'three'
import {detailBoxes} from './surfaces.mjs'
import {roundedBoxIndices} from './hulls.mjs'
import {restingPoints} from './contact.mjs'
import {EPS,sceneRay,nearby,size,fits,bodyYaw,faceOffset,supportFace} from './space.mjs'
import {SPREAD,pellets} from './shotgun.mjs'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {shapes, standing, world} from './world.mjs'
import {applyPaint,mapPartUV} from './paint-surface.mjs'

const pi=Math.PI, half=pi/2
const V=(...a)=>new T.Vector3(...a)
const ink='#111932',red='#fe3544',snow='#f6f8ff',blue='#11bdfa'
const clamp=T.MathUtils.clamp

export function free(group){
  const maps=new Set()
  group.traverse(o=>{
    o.geometry?.dispose()
    if(o.material?.map)maps.add(o.material.map)
    o.material?.dispose()
    o.shadow?.dispose()
    o.dispose?.()
  })
  for(const map of maps)map.dispose()
  group.removeFromParent()
}

function lettering(o){
  const canvas=document.createElement('canvas')
  canvas.width=768
  canvas.height=clamp(Math.round(768*o.h/o.w),40,768)
  const g=canvas.getContext('2d')
  if(o.bg!=='transparent'){
    g.fillStyle=o.bg
    g.fillRect(0,0,canvas.width,canvas.height)
  }
  g.fillStyle=o.fg
  g.font='900 '+canvas.height*.87+'px system-ui,sans-serif'
  g.textBaseline='middle'
  g.textAlign='center'
  g.fillText(o.text,canvas.width*.5,canvas.height*.53,canvas.width*.98)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  const m=new T.Mesh(new T.PlaneGeometry(o.w,o.h),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}))
  m.rotation.y=o.ry
  m.position.set(o.x,o.y,o.z)
  return m
}

// Batch repeated geometry, including all the differently coloured trim and props.
function buildRoom(scene,map){
  const {objects,solids}=world(map), batches=new Map()
  for(const o of objects) {
    if(o.type==='label'){scene.add(lettering(o));continue}
    const unlit=o.color.startsWith('!')
    let key=o.type+'_'+(o.shell?'wall':unlit?'lit':'normal')
    if(o.type==='cyl') key+=':'+o.n+':'+(o.rb?o.rt/o.rb:'point')
    if(o.type==='ring') key+=':'+o.t/o.r
    if(o.type==='box'&&o.r) key+=':'+o.roundRadius
    if(!batches.has(key)) batches.set(key,[])
    batches.get(key).push(o)
  }
  const matte=new T.MeshLambertMaterial()
  const bright=new T.MeshBasicMaterial()
  const dummy=new T.Object3D(),paint=new T.Color()
  for(const batch of batches.values()){
    const first=batch[0],{type,n,rt,rb,t,r}=first
    let geo
    switch(type) {
      case 'box': geo=r?new RoundedBoxGeometry(1,1,1,2,first.roundRadius):new T.BoxGeometry();break
      case 'cyl': geo=new T.CylinderGeometry(rt/Math.max(rt,rb),rb/Math.max(rt,rb),1,n);break
      case 'ball': geo=new T.SphereGeometry(.5,16,12);break
      case 'ring': geo=new T.TorusGeometry(1,t/r,9,32);break
    }
    if(type==='box'&&r)geo.setIndex(roundedBoxIndices())
    const lit=first.color.startsWith('!')
    const mesh=new T.InstancedMesh(geo,lit?bright:matte,batch.length)
    batch.forEach((o,i)=>{
      dummy.position.set(o.x,o.y,o.z)
      dummy.rotation.set(o.rx||0,o.ry||0,o.rz||0,'YXZ')
      if(type==='cyl'){
        const rad=Math.max(o.rt,o.rb)
        dummy.scale.set(rad,o.h,rad)
      } else if(type==='ring') dummy.scale.setScalar(o.r)
      else dummy.scale.set(o.w,o.h,o.d)
      dummy.updateMatrix()
      mesh.setMatrixAt(i,dummy.matrix)
      mesh.setColorAt(i,paint.set(o.color.replace(/^!/,'')))
    })
    mesh.castShadow=!first.shell&&!lit
    mesh.receiveShadow=!lit
    scene.add(mesh)
  }
  // Soft ambient contact shadows at the feet of furniture.
  const ground=solids.filter(o=>o.y-o.h*.5<.09&&o.h>.1&&o.w*o.d>.045)
  const canvas=document.createElement('canvas')
  canvas.width=2048;canvas.height=1638
  const ctx=canvas.getContext('2d')
  ctx.scale(102.4,102.4)
  ctx.shadowColor='rgba(29,14,34,.56)';ctx.shadowBlur=24
  ctx.fillStyle='#261531'
  for(const o of ground) ctx.fillRect(o.x+10-o.w/2,o.z+8-o.d/2,o.w,o.d)
  const material=new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,opacity:.27,depthWrite:false})
  const m=new T.Mesh(new T.PlaneGeometry(20,16),material)
  m.rotation.x=-half; m.position.y=.019
  scene.add(m)
}

function part(parent,geo,color,x,y,z,basic=false){
  const mat=basic?new T.MeshBasicMaterial({color}):new T.MeshLambertMaterial({color})
  const mesh=new T.Mesh(geo,mat)
  mesh.position.set(x,y,z)
  mesh.receiveShadow=true
  parent.add(mesh)
  return mesh
}
function box(g,x,y,z,w,h,d,c,r=0){
  return part(g,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),c,x,y,z)
}
function ball(g,x,y,z,r,c){
  return part(g,new T.SphereGeometry(r,24,15),c,x,y,z)
}
// Bake each rigid part into a single coloured mesh. Arms, handguard,
// muzzle flash and walking legs can still move independently.
function rigidMesh(group,lit=true){
  const pieces=group.children.map(m=>{
    m.updateMatrix()
    const geo=m.geometry.index?m.geometry.toNonIndexed():m.geometry
    geo.applyMatrix4(m.matrix)
    const rgb=new Float32Array(geo.attributes.position.count*3)
    for(let i=0;i<rgb.length;i+=3)m.material.color.toArray(rgb,i)
    geo.setAttribute('color',new T.BufferAttribute(rgb,3))
    m.geometry.dispose()
    m.material.dispose()
    return geo
  })
  const material=lit?new T.MeshLambertMaterial({vertexColors:true}):new T.MeshBasicMaterial({vertexColors:true})
  return new T.Mesh(mergeGeometries(pieces),material)
}
function gun(){
  const frame=new T.Group(),grip=new T.Group(),flare=new T.Group()
  const steel='#344b72',gold='#ffb51c',orange='#ff681f'
  // Red enamel breech, split rear sight and a pair of blue-black tubes.
  box(frame,0,-.09,.065,.067,.17,.092,ink,.016).rotation.x=.31
  box(frame,0,-.015,.17,.116,.116,.18,red,.026)
  box(frame,0,-.026,.25,.124,.143,.04,ink,.012)
  box(frame,0,-.006,.007,.173,.147,.26,snow,.03)
  box(frame,0,-.004,.052,.183,.154,.112,red,.023)
  box(frame,0,.04,-.005,.058,.067,.236,ink,.012)
  box(frame,0,.074,.001,.009,.006,.17,gold)
  box(frame,0,.042,-.283,.026,.023,.346,steel,.006)
  ball(frame,0,.064,-.431,.012,orange)
  for(const side of [-1,1]){
    box(frame,.031*side,.078,.08,.024,.031,.042,steel,.006)
    box(frame,.031*side,.08,.102,.011,.014,.004,blue)
    box(frame,.088*side,-.009,-.062,.014,.077,.102,ink,.005)
    for(let j=0;j<3;j++){
      box(frame,.096*side,-.009,-.091+j*.03,.011,.044,.014,gold,.003).rotation.x=-.34
    }
    const x=side*.052
    for(const [z,r,h,color] of [
      [-.312,.043,.395,steel],[-.15,.05,.045,ink],[-.177,.046,.015,red],
      [-.216,.045,.058,snow],[-.424,.049,.029,ink],[-.467,.051,.062,red],
      [-.493,.052,.022,gold],[-.515,.049,.022,orange],[-.527,.036,.004,'#06091d']
    ])part(frame,new T.CylinderGeometry(r,r,h,24),color,x,.008,z).rotation.x=half
    const spark=part(flare,new T.IcosahedronGeometry(.065,0),'#ffb022',x,0,-.06)
    spark.scale.set(1.12,.93,1.69)
    const core=part(flare,new T.IcosahedronGeometry(.052,0),'#fff7a2',x,0,-.127)
    core.scale.set(.93,1.12,2.32)
  }
  box(grip,0,-.055,-.292,.17,.075,.175,orange,.024)
  for(let i=-2;i<=2;i++)box(grip,0,-.061,-.292+.029*i,.178,.077,.014,red,.006)
  ball(grip,-.048,-.102,-.294,.074,snow).scale.set(1.18,.9,1.14)
  ball(grip,-.105,-.071,-.255,.037,snow).scale.set(.85,1.15,1)
  ball(frame,.024,-.134,.084,.075,snow)
  const g=rigidMesh(frame),pump=rigidMesh(grip),flash=rigidMesh(flare,false)
  flash.position.set(0,.008,-.529)
  flash.visible=false
  g.add(pump,flash)
  g.userData={flash,pump,age:1}
  return g
}
function cycleGun(g,dt){
  const {age,flash,pump}=g.userData
  const recoil=Math.exp(-age*18)
  flash.visible=age<.062
  flash.scale.set(1,1,1.2-.6*(1-recoil))
  pump.position.z=.059*Math.sin(pi*clamp((age-.102)/.213,0,1))
  g.userData.age=Math.min(1,age+dt)
  return recoil
}
function hunterAvatar(){
  const g=new T.Group()
  const limbs=[]
  const rig=new T.Group(),weapon=gun()
  rig.position.y=1.015
  weapon.position.set(.042,.007,-.38)
  rig.add(weapon)
  g.add(rig)
  g.userData.rig=rig
  g.userData.weapon=weapon
  const body=new T.Group(),navy='#0b1d43',crimson='#b61932'
  part(body,new T.CapsuleGeometry(.146,.228,6,20),snow,0,.84,0)
  box(body,0,.856,.021,.359,.413,.264,crimson,.057)
  box(body,0,.868,-.13,.064,.346,.024,navy,.008)
  box(body,0,.87,-.145,.034,.333,.011,snow)
  box(body,0,.844,-.155,.022,.053,.012,'#fdb327',.006)
  ball(body,0,1.343,0,.319,snow).scale.set(1,.964,1)
  for(const side of [-1,1]) {
    for(let i=0;i<3;i++){
      box(body,.104*side,.733+i*.134,-.022,.162,.145,.277,red,.044)
    }
    const eye=ball(body,.104*side,1.303,-.299,.044,navy)
    eye.scale.set(.91,1.36,.47)
    eye.rotation.y=-side*.336
    const brow=box(body,.119*side,1.36,-.292,.173,.019,.028,navy,.008)
    brow.rotation.set(0,-side*.39,side*.34,'YXZ')
    const shoulder=V(.149*side,0,0)
    const elbow=V(.211*side,-.213,side>0?-.091:-.32)
    const hand=side>0?V(.066,-.127,-.296):V(-.006,-.095,-.674)
    for(const [a,b] of [[shoulder,elbow],[elbow,hand]]){
      const mid=a.clone().lerp(b,.5)
      const bone=part(rig,new T.CapsuleGeometry(.072,a.distanceTo(b),5,12),snow,...mid.toArray())
      bone.quaternion.setFromUnitVectors(V(0,1,0),b.clone().sub(a).normalize())
    }
    const pivot=new T.Group()
    pivot.position.set(side*.093,.676,0)
    g.add(pivot)
    part(pivot,new T.CapsuleGeometry(.081,.475,5,12),snow,0,-.239,0)
    pivot.rotation.z=side*.06
    ball(pivot,0,-.57,-.052,.106,snow).scale.set(1.035,1,1.48)
    limbs.push({pivot,arm:false,side})
  }
  // Backwards cap, front opening and a four-hole snap strap.
  part(body,new T.SphereGeometry(.342,32,16,0,pi*2,0,1.36),red,0,1.343,0)
  part(body,new T.TorusGeometry(.331,.011,8,44),crimson,0,1.414,0).rotation.x=half
  const brim=ball(body,0,1.406,.237,.312,red)
  brim.scale.set(.886,.083,1.04)
  brim.rotation.x=.134
  ball(body,0,1.675,0,.035,crimson).scale.y=.58
  const opening=part(body,new T.SphereGeometry(.108,24,12,0,pi*2,0,half),navy,0,1.454,-.319)
  opening.scale.set(1.04,.93,.39)
  opening.rotation.x=.37
  box(body,0,1.439,-.318,.228,.065,.052,crimson,.015)
  box(body,0,1.44,-.341,.21,.047,.016,red,.008)
  for(const i of [-3,-1,1,3])ball(body,i*.025,1.44,-.349,.01,navy)
  g.add(rigidMesh(body))
  g.userData.limbs=limbs
  return g
}

// Folded figures only need one draw call. Keep shoulders and hips as
// independent pivots on a standing figure for the walk/jump cycle.
const poseMeshes=new Map()
function trimJoint(geo,length){
  // Adjacent bones share an endpoint and radius. The first bone already
  // supplies the whole ball of the joint. A second coplanar hemisphere
  // flickers between its two paint tiles as the elbow or knee bends.
  const pos=geo.attributes.position,idx=geo.index.array,triangles=[]
  for(let i=0;i<idx.length;i+=3){
    if(Math.max(pos.getY(idx[i]),pos.getY(idx[i+1]),pos.getY(idx[i+2]))<=length/2+1e-7)
      triangles.push(idx[i],idx[i+1],idx[i+2])
  }
  geo.setIndex(triangles)
}
function poseMesh(pose){
  if(poseMeshes.has(pose))return poseMeshes.get(pose)
  const groups=new Map()
  for(const [index,{a,b,r,limb}] of pose.parts.entries()){
    const key=pose===standing&&limb?limb:'body'
    if(!groups.has(key))groups.set(key,{at:key==='body'?V():V(...a),bones:[]})
    const {at,bones}=groups.get(key)
    const axis=V(...a).sub(V(...b)),length=axis.length()
    const mid=V(...a).lerp(V(...b),.5).sub(at)
    const geo=length?new T.CapsuleGeometry(r,length,6,20):new T.SphereGeometry(r,32,24)
    if(limb)trimJoint(geo,length)
    mapPartUV(geo,index,r,length)
    // Anchor the head to its neck, and each segment to the shoulder
    // direction. A shortest-arc rotation alone would twist paint on folds.
    const up=(length?axis:V(...a).sub(V(...pose.parts[1].b))).normalize()
    const right=V(...pose.side).projectOnPlane(up)
    if(right.lengthSq()<.001)right.crossVectors(up,V(...pose.front).negate())
    right.normalize()
    geo.applyMatrix4(new T.Matrix4().makeBasis(right,up,V().crossVectors(right,up)))
    bones.push(geo.translate(mid.x,mid.y,mid.z))
  }
  const pieces=Array.from(groups,([key,{at,bones}])=>({key,at,geometry:mergeGeometries(bones)}))
  poseMeshes.set(pose,pieces)
  return pieces
}
export function miniature(shape,color='#ffffff',paint=''){
  const g=new T.Group()
  const limbs=g.userData.limbs=[]
  for(const {key,at,geometry} of poseMesh(shapes[shape]||standing)){
    const pivot=part(g,geometry.clone(),color,at.x,at.y,at.z)
    if(key!=='body')limbs.push({pivot,arm:key.startsWith('arm'),side:key.endsWith('0')?-1:1})
  }
  if(paint)applyPaint(g,color,paint)
  return g
}
function blob(){
  const m=new T.Mesh(new T.CircleGeometry(.33,24),new T.MeshBasicMaterial({color:'#231223',transparent:true,opacity:.22,depthWrite:false}))
  m.rotation.x=-half
  return m
}

// A straight slide stays attached only when the same extremity touches
// the same convex face at both ends. Check the swept body for obstacles
// between those ends. The room geometry is static between snapshots.
function canSlide(boxes,actor,p){
  if(!boxes||actor.pin!==p.pin||actor.model.rotation.y!==bodyYaw(p))return false
  const n=actor.normal,m=p.normal
  if(n?.x!==m?.x||n?.y!==m?.y||n?.z!==m?.z)return false
  if(actor.target.equals(p))return true
  const s=size(p),{x,y,z}=actor.pos
  const a=supportFace(boxes,{...p,x,y,z},s),b=supportFace(boxes,p,s)
  if(!a||!b||a.box!==b.box||a.hull!==b.hull||a.plane!==b.plane)return false
  const travel={x:p.x-x,y:p.y-y,z:p.z-z}
  for(const k of ['x','y','z']){
    if(Math.abs(b.point[k]-a.point[k]-travel[k])>EPS)return false
  }
  return fits(boxes,x,y,z,s,travel)
}

// Keep the miniature's contact shadow on its actual supporting surface,
// including the underside of a shelf. Its origin is the centre of its feet.
function contactShadow(shadow,pos,p){
  if(!p.pin&&!p.onGround){shadow.visible=false;return}
  const s=size(p),{w,h}=s
  const face=p.pin||'y+',axis=face[0],sign=face[1]==='+'?1:-1
  shadow.material.opacity=axis==='y'?.22:.12
  if(p.normal&&s.segments){
    const normal=V().copy(p.normal)
    const points=restingPoints(s,normal)
    shadow.position.copy(pos).addScaledVector(normal,.0006)
    for(const point of points)shadow.position.addScaledVector(point,1/points.length)
    shadow.quaternion.setFromUnitVectors(V(0,0,1),normal)
    const width=axis==='y'?w:Math.min(w,.05)
    shadow.scale.set(width, width*.8,1)
    return
  }
  shadow.position.copy(pos)
  shadow.position.y+=h/2
  shadow.position[axis]=pos[axis]+faceOffset(s,face)+sign*.001
  if(axis==='y')shadow.rotation.set(-sign*half,0,0)
  else shadow.rotation.set(0,axis==='x'?sign*half:sign<0?pi:0,0)
  shadow.scale.set(w*1.25,axis==='y'?w:Math.min(h,w*1.7),1)
}

function createScene(renderer,map){
  const scene=new T.Scene()
  scene.background=new T.Color('#8fcff9')
  scene.fog=new T.FogExp2('#ffeddd',.0125)
  scene.add(new T.HemisphereLight('#fffeff','#ffdfcd',1.84))
  const fill=new T.DirectionalLight('#d3eeff',.65)
  fill.position.set(6,5,-7)
  const sun=new T.DirectionalLight('#fff2dc',1.98)
  sun.position.set(-7.5,14,6)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-13,right:13,top:13,bottom:-13,near:.1,far:43})
  sun.shadow.mapSize.setScalar(2048)
  sun.shadow.normalBias=.025
  sun.shadow.bias=-.00023
  sun.shadow.radius=3
  scene.add(sun,fill)
  buildRoom(scene,map)
  renderer.shadowMap.needsUpdate=true
  return scene
}


export class View {
  constructor(canvas){
    this.canvas=canvas
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.autoUpdate=false
    this.renderer.shadowMap.type=T.PCFSoftShadowMap
    this.camera=new T.PerspectiveCamera(65,1,.004,60)
    this.camera.rotation.order='YXZ'
    this.hands=new T.Scene()
    this.firstGun=gun()
    this.hands.add(this.firstGun,new T.HemisphereLight('#ffffff','#ffeaff',2.15))
    const key=new T.DirectionalLight('#fff6da',2.1)
    key.position.set(-3,5,3)
    this.hands.add(key)
    this.handsCam=new T.PerspectiveCamera(62,1,.01,2)
    this.resize()
    this.actors=new Map()
    this.effects=[]
    this.focus=V()
    this.boxes=[]
  }
  resize(){
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.65))
    this.renderer.setSize(innerWidth,innerHeight,false)
    this.camera.aspect=this.handsCam.aspect=innerWidth/innerHeight
    this.camera.fov=this.camera.aspect<1?78:64
    this.camera.updateProjectionMatrix()
    this.handsCam.updateProjectionMatrix()
    this.projectSpread()
  }
  projectSpread(){
    const diameter=innerHeight*this.camera.projectionMatrix.elements[5]*SPREAD
    document.getElementById('hud')?.style.setProperty('--spread',diameter+'px')
  }
  clear(){
    this.preview()
    this.zoom(false)
    if(this.scene) free(this.scene)
    this.scene=null
    this.actors.clear()
    this.effects=[]
    this.lastShot=0
    this.firstGun.userData.age=1
    this.showGrab(null)
  }
  setup(map) {
    this.clear()
    this.scene=createScene(this.renderer,map)
    this.boxes=detailBoxes(map)
    this.resize()
  }
  thumbnail(map,position,target,fov){
    this.setup(map)
    this.camera.fov=fov
    this.camera.aspect=1.6
    this.camera.updateProjectionMatrix()
    this.camera.position.set(...position)
    this.camera.lookAt(...target)
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(640,400,false)
    this.renderer.render(this.scene,this.camera)
    return this.canvas.toDataURL('image/jpeg',.93)
  }
  zoom(on){
    this.camera.zoom=on?3:1
    this.camera.updateProjectionMatrix()
    this.projectSpread()
  }
  // When a shelf or wall leaves no room behind us, the unobstructed view
  // takes priority. Provide a second grab target only for that close view.
  showGrab(id){
    if(this.grabId===id)return
    this.grabId=id
    const handle=globalThis.document?.getElementById('nearGrab')
    if(handle)handle.hidden=id==null
  }
  grabs(id,x,y,touch){
    if(id===this.grabId){
      const rect=document.getElementById('nearGrab')?.getBoundingClientRect?.()
      return !!rect&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom
    }
    const model=this.actors.get(id)?.model
    if(!model?.visible)return false
    const caster=new T.Raycaster(),point=new T.Vector2()
    const pad=touch?12:5
    for(const [dx,dy] of [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-.7,-.7],[.7,-.7],[-.7,.7],[.7,.7]]){
      point.set(2*(x+dx*pad)/innerWidth-1,1-2*(y+dy*pad)/innerHeight)
      caster.setFromCamera(point,this.camera)
      const hit=caster.intersectObject(model,true)[0]
      if(hit&&hit.distance<=sceneRay(this.boxes,caster.ray.origin,caster.ray.direction))return true
    }
    return false
  }
  flightCamera(flight){
    // Direct placement keeps the exact viewpoint from the start of the drag.
    if(flight.direct)return
    this.camera.position.copy(flight.eye)
    this.camera.rotation.set(flight.pitch,flight.yaw,0,'YXZ')
    this.camera.updateMatrixWorld()
  }
  selectRay(x,y,flight){
    if(flight)this.flightCamera(flight)
    const caster=new T.Raycaster()
    caster.setFromCamera(new T.Vector2(2*x-1,1-2*y),this.camera)
    const {origin,direction}=caster.ray
    return {eye:{...origin},dir:{...direction}}
  }
  preview(at,me,ray,distance){
    if(!at&&!ray){
      if(this.ghost)free(this.ghost)
      if(this.mark)free(this.mark)
      this.ghost=this.mark=null
      return
    }
    if(!this.mark){
      const material=new T.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,fog:false})
      const mark=this.mark=new T.Mesh(new T.RingGeometry(.8,1,48),material)
      mark.renderOrder=5
      for(const sign of [-1,1]){
        const line=new T.Mesh(new T.PlaneGeometry(1.14,.18),material)
        line.rotation.z=sign*pi/4
        line.renderOrder=5
        mark.add(line)
      }
      this.scene.add(mark)
    }
    const mark=this.mark
    mark.material.color.setHex(at?0x28ffcd:0xff354e)
    for(const line of mark.children)line.visible=!at
    // Reuse the placement cast, even when there was no room for the pose.
    // Keep the marker under the pointer if the body shifts along a ledge.
    const t=distance??sceneRay(this.boxes,ray.eye,ray.dir)
    mark.position.copy(ray.eye).addScaledVector(ray.dir,at?t:Math.max(.02,t))
    if(!at){
      if(this.ghost)this.ghost.visible=false
      return
    }
    const paint=me.paint||''
    if(!this.ghost||this.ghost.shape!==me.shape){
      if(this.ghost)free(this.ghost)
      const ghost=this.ghost=miniature(me.shape,me.color,paint)
      Object.assign(ghost,{shape:me.shape,color:me.color,paint})
      this.scene.add(ghost)
    }else if(this.ghost.color!==me.color||this.ghost.paint!==paint){
      applyPaint(this.ghost,me.color,paint)
      Object.assign(this.ghost,{color:me.color,paint})
    }
    this.ghost.visible=true
    this.ghost.position.set(at.x,at.y,at.z)
    this.ghost.rotation.y=at.bodyYaw??bodyYaw(me)
  }
  sample(x,y){
    const picker=new T.Raycaster()
    picker.setFromCamera(new T.Vector2(2*x-1,1-2*y),this.camera)
    const hit=picker.intersectObjects(this.scene.children.filter(o=>o.isInstancedMesh),false)[0]
    if(!hit)return null
    const color=new T.Color()
    hit.object.getColorAt(hit.instanceId,color)
    return '#'+color.getHexString()
  }
  updateActor(p,delta,time,hidden,yaw,cloud=false){
    let actor=this.actors.get(p.id)
    if(!actor){
      const shadow=blob()
      this.scene.add(shadow)
      actor={shadow,phase:0,pos:V(p.x,p.y,p.z),target:V(p.x,p.y,p.z)}
      this.actors.set(p.id,actor)
    }
    const hunter=p.role==='hunter'
    if(p.shape!==actor.shape||actor.hunter!==hunter){
      if(actor.model) free(actor.model)
      actor.shape=p.shape
      actor.hunter=hunter
      actor.color=p.color
      actor.paint=p.paint
      actor.model=hunter?hunterAvatar():miniature(p.shape,p.color,p.paint)
      actor.shadow.scale.setScalar(1)
      actor.shadow.rotation.set(-half,0,0)
      actor.pos.set(p.x,p.y,p.z)
      this.scene.add(actor.model)
    }
    const {pos,model,shadow}=actor
    const gap=pos.distanceTo(p)
    // Smooth network steps and larger corrections without slowing local turns.
    const rate=cloud&&(yaw===undefined||gap>.32)?12:28
    // 38 cm leaves room for the widest pose in the grid's 50 cm halo.
    const snap=actor.placementId!==p.placementId||(p.pin
      ?gap<.0001||gap>.38||!canSlide(this.boxes,actor,p)
      :gap>(cloud?2.4:1.4))
    if(snap)pos.copy(p)
    else pos.lerp(p,1-Math.exp(-delta*rate))
    actor.target.copy(p)
    actor.pin=p.pin
    actor.normal=p.normal
    actor.placementId=p.placementId
    // A straight interpolation between valid positions can cut through a
    // corner or the top of a step. Keep even the intermediate frame clear.
    if(!hunter&&gap&&!p.pin&&this.boxes&&!fits(this.boxes,pos.x,pos.y,pos.z,size(p)))pos.copy(p)
    model.visible=shadow.visible=!hidden&&p.hp>0
    model.position.copy(pos)
    if(hunter)shadow.position.set(pos.x,p.onGround?pos.y+.034:.034,pos.z)
    else if(shadow.visible)contactShadow(shadow,pos,p)
    model.rotation.y=hunter?(yaw??p.yaw):bodyYaw(p)
    if(hunter){
      const {rig,weapon}=model.userData
      const kick=cycleGun(weapon,delta)
      rig.rotation.x=clamp(p.pitch,-1.36,.72)+kick*.105
      rig.position.z=.042*kick
    }
    if(!hunter&&(actor.color!==p.color||actor.paint!==p.paint)){
      applyPaint(model,p.color,p.paint)
      actor.color=p.color
      actor.paint=p.paint
    }
    if(p.shape<0){
      if(p.moving)actor.phase+=delta*(hunter?11:18)
      const stride=p.pin||p.tight?0:!p.onGround?.65:p.moving?Math.sin(actor.phase):0
      for(const {pivot,arm,side} of model.userData.limbs) {
        if(arm&&hunter)continue
        pivot.rotation.x=stride*(arm?-side:side)*(hunter?.58:arm?.32:.33)
      }
      if(hunter)model.position.y+=p.moving?.045*Math.abs(Math.sin(actor.phase)):.008*(1+Math.sin(time*2.3))
    }
    return pos
  }
  trace(shot,firstPerson){
    const origin=V(shot.x,shot.y,shot.z)
    const weapon=firstPerson?this.firstGun:this.actors.get(shot.id)?.model.userData.weapon
    const muzzles=[-1,1].map(side=>{
      if(!weapon)return origin.clone()
      const pos=weapon.localToWorld(V(side*.052,.008,-.529))
      if(firstPerson){
        // The overlay uses a fixed camera. Match the projected muzzle even
        // when the world camera is zoomed or uses a portrait field of view.
        const scale=this.handsCam.projectionMatrix.elements[5]/this.camera.projectionMatrix.elements[5]
        pos.x*=scale
        pos.y*=scale
        pos.applyQuaternion(this.camera.quaternion).add(this.camera.position)
      }
      return pos
    })
    const ends=[{end:V(shot.tx,shot.ty,shot.tz),hit:!!shot.hit}]
    for(let i=0;i<shot.points?.length;i+=3){
      ends.push({end:V().fromArray(shot.points,i).multiplyScalar(.001),hit:true})
    }
    if(shot.ranges){
      const rays=pellets(shot)
      for(const [i,range] of shot.ranges.entries()){
        const end=origin.clone().addScaledVector(rays[i],range*.001)
        if(!ends.some(e=>e.end.distanceToSquared(end)<.000004))ends.push({end,hit:false})
      }
    }
    const g=new T.Group(),dummy=new T.Object3D(),sparks=[]
    const streaks=new T.InstancedMesh(new T.CylinderGeometry(.45,1,1,5),
      new T.MeshBasicMaterial({transparent:true,depthWrite:false}),ends.length)
    const fragments=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
      new T.MeshBasicMaterial(),ends.length*6)
    for(const [i,{end,hit}] of ends.entries()){
      const from=muzzles[i%2].clone(),distance=origin.distanceTo(end)
      if(from.distanceTo(origin)>distance*.75)from.sub(origin).setLength(distance*.75).add(origin)
      const dir=end.clone().sub(from)
      dummy.position.copy(from).lerp(end,.5)
      const radius=Math.min(distance*.006,hit?.009:.005)
      dummy.scale.set(radius,dir.length(),radius)
      dummy.quaternion.setFromUnitVectors(V(0,1,0),dir.normalize())
      dummy.updateMatrix()
      streaks.setMatrixAt(i,dummy.matrix)
      streaks.setColorAt(i,new T.Color(hit?'#fffad4':i%2?'#ffd249':'#ffef9c'))
      for(let j=0;j<(hit?6:1);j++){
        const speed=Math.min(1,distance)*(.55+Math.random()*.88)
        fragments.setColorAt(sparks.length,new T.Color(hit?'#ff465a':'#ffca34'))
        sparks.push({pos:end.clone(),v:V().randomDirection().multiplyScalar(speed),r:radius*(hit?2.3:1.9)})
      }
    }
    fragments.count=sparks.length
    fragments.frustumCulled=false
    g.add(streaks,fragments)
    this.scene.add(g)
    this.effects.push({g,sparks,streaks,fragments,dummy,age:0})
  }
  draw(state,focusId,yaw,pitch,dt,t,flight) {
    const me=state.players.find(p=>p.id===focusId)
    if(!me||!this.scene)return
    const first=me.role==='hunter',blind=first&&state.phase==='hide'
    const cloud=window.DUO_PUBLIC&&state.code!=='000000'
    const camera=this.camera
    const {h:height,w:width}=size(me)
    let closeView=false
    for(const s of state.shots)if(s.seq>this.lastShot){
      const weapon=first&&s.id===me.id?this.firstGun:this.actors.get(s.id)?.model.userData.weapon
      if(weapon)weapon.userData.age=0
    }
    for(const p of state.players){
      const mine=p.id===me.id
      const pos=this.updateActor(p,dt,t,blind||(p.role==="hunter"&&state.phase==="hide")||(mine&&(first||flight?.direct)),mine&&p.id===state.id?yaw:undefined,cloud)
      if(mine)this.focus.copy(pos)
    }
    for(const [id,actor] of this.actors){
      if(!state.players.some(p=>p.id===id)){
        free(actor.model); free(actor.shadow)
        this.actors.delete(id)
      }
    }
    if(flight){
      this.flightCamera(flight)
      if(this.mark){
        this.mark.quaternion.copy(camera.quaternion)
        const depth=-this.mark.position.clone().applyMatrix4(camera.matrixWorldInverse).z
        this.mark.scale.setScalar(30*Math.max(0,depth)/(innerHeight*camera.projectionMatrix.elements[5]))
      }
    }else if(first){
      camera.position.copy(this.focus);camera.position.y+=1.48
      camera.rotation.set(pitch,yaw,0,'YXZ')
    } else {
      // Orbit without steering the body, or overriding the requested pitch
      // when the camera meets a wall. Only shorten the viewing distance.
      const center=this.focus.clone();center.y+=height*.57
      const tilt=clamp(pitch,-half,half),c=Math.cos(tilt)
      const dir=V(Math.sin(yaw)*c,-Math.sin(tilt),Math.cos(yaw)*c)
      const boxes=nearby(this.boxes,center.x,center.z)
      // Protect all four near-plane corners, including on wide phone screens.
      const margin=camera.near*Math.hypot(1,Math.hypot(1,camera.aspect)/camera.projectionMatrix.elements[5])+.0004
      const dist=clamp(sceneRay(boxes,center,dir,null,margin),0,.48)
      camera.position.copy(center).addScaledVector(dir,dist)
      camera.rotation.set(tilt,yaw,0,'YXZ')
      if(dist<Math.max(height*1.18,width)){
        const actor=this.actors.get(me.id)
        actor.model.visible=actor.shadow.visible=false
        closeView=state.id===me.id&&me.hp>0&&!document.pointerLockElement
      }
    }
    this.showGrab(closeView?me.id:null)
    if(first&&!blind){
      const kick=cycleGun(this.firstGun,dt),scope=camera.zoom>1
      const bounce=me.moving?.008*Math.cos(11*t):.002*Math.sin(t*1.8)
      const right=Math.min(.244,.164*camera.aspect)
      this.firstGun.position.set(right+bounce*.68,(scope?-.369:-.233)+kick*.012+Math.abs(bounce),-.432+kick*.058)
      this.firstGun.rotation.set((scope?.005:.118)+kick*.124,Math.min(scope?.094:.214,right*.93),.025-kick*.029)
    }
    for(const s of state.shots){
      if(s.seq>this.lastShot) {
        this.trace(s,first&&s.id===me.id)
        this.lastShot=s.seq
      }
    }
    this.effects=this.effects.filter(e=>{
      if(e.age>.245){free(e.g);return false}
      e.streaks.visible=e.age<.096
      e.streaks.material.opacity=Math.max(0,1-e.age/.096)
      for(const [i,{pos,v,r}] of e.sparks.entries()){
        e.dummy.position.copy(pos)
        e.dummy.scale.setScalar(r*(1-e.age/.25))
        e.dummy.updateMatrix()
        e.fragments.setMatrixAt(i,e.dummy.matrix)
        pos.addScaledVector(v,dt)
        v.y-=dt*6
      }
      e.fragments.instanceMatrix.needsUpdate=true
      e.age+=dt
      return true
    })
    const r=this.renderer
    r.render(this.scene,camera)
    if(first&&!blind){
      r.autoClear=false
      r.clearDepth()
      r.render(this.hands,this.handsCam)
      r.autoClear=true
    }
  }
}
