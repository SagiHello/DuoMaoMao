import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {shapes, world} from './world.mjs'

const pi=Math.PI, half=pi/2
const V=(...a)=>new T.Vector3(...a)
const ink='#111932',red='#fe3544',snow='#f6f8ff',blue='#11bdfa'
const clamp=T.MathUtils.clamp

function free(group){
  group.traverse(o=>{
    o.geometry?.dispose()
    if(o.material?.map) o.material.map.dispose()
    o.material?.dispose()
    o.shadow?.dispose()
    o.dispose?.()
  })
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
    if(o.type==='box'&&o.r) key+=':'+Math.round(Math.min(.48,o.r/Math.min(o.w,o.h,o.d))*12)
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
      case 'box': geo=r?new RoundedBoxGeometry(1,1,1,2,Math.min(.32,r/Math.min(first.w,first.h,first.d))):new T.BoxGeometry();break
      case 'cyl': geo=new T.CylinderGeometry(rt/Math.max(rt,rb),rb/Math.max(rt,rb),1,n);break
      case 'ball': geo=new T.SphereGeometry(.5,16,12);break
      case 'ring': geo=new T.TorusGeometry(1,t/r,9,32);break
    }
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
function gun(){
  const g=new T.Group()
  box(g,0,-.06,.055,.074,.17,.09,ink,.015).rotation.x=.28
  box(g,0,0,0,.132,.145,.3,snow,.03)
  box(g,0,.003,.12,.146,.15,.083,red,.019)
  box(g,0,.082,.024,.06,.025,.148,ink,.005)
  box(g,0,.1,.042,.02,.02,.03,blue,.004)
  box(g,0,.005,.164,.089,.048,.011,ink,.006)
  box(g,0,.005,.172,.063,.022,.012,blue,.005)
  for(const [z,r,h,c] of [[-.177,.058,.11,ink],[-.191,.062,.048,blue],[-.269,.084,.11,red],[-.315,.086,.021,snow],[-.334,.063,.02,ink],[-.35,.045,.017,blue]]){
    part(g,new T.CylinderGeometry(r,r,h,24),c,0,0,z).rotation.x=half
  }
  for(const s of [-1,1]){
    box(g,.067*s,0,0,.01,.07,.151,ink,.005)
    for(let i=-1;i<=1;i++) box(g,.075*s,0,.043*i,.012,.044,.021,blue,.004).rotation.x=-.3
  }
  ball(g,0,-.134,.09,.078,ink)
  const flash=part(g,new T.IcosahedronGeometry(.105,0),'#ffec62',0,0,-.43,true)
  flash.visible=false
  g.userData.flash=flash
  return g
}
function avatar(hunter){
  const g=new T.Group()
  const limbs=[]
  part(g,new T.CapsuleGeometry(.094,.39,6,14),ink,0,.83,0)
  if(hunter){
    box(g,0,.887,0,.344,.418,.26,red,.064)
    box(g,0,.94,-.132,.108,.337,.021,ink)
    box(g,0,.765,0,.345,.064,.273,ink,.022)
  }
  ball(g,0,1.355,0,.322,'#10162a')
  for(const side of [-1,1]) {
    const eye=ball(g,.117*side,1.358,-.287,.088,snow)
    eye.scale.set(.89,1.41,.46);eye.rotation.z=hunter?side*.4:0
    ball(g,.117*side,1.36,-.322,.035,ink).scale.set(.85,1.37,.45)
    for(const arm of [false,true]){
      const pivot=new T.Group()
      pivot.position.set(side*(arm?.149:.1),arm?1.015:.671,0)
      g.add(pivot)
      const len=arm?.465:.506
      part(pivot,new T.CapsuleGeometry(.057,len,5,12),ink,0,-len*.5,0)
      if(arm){
        ball(pivot,0,-len,0,.086,ink)
        if(hunter) {
          pivot.rotation.x=1.11;pivot.rotation.z=-side*.22
          if(side===1) {
            const blaster=gun()
            blaster.scale.setScalar(1.55);blaster.position.set(.04,.897,-.49)
            g.add(blaster)
          }
        } else pivot.rotation.z=side*.22
      } else {
        pivot.rotation.z=side*.06
        box(pivot,0,-.554,-.057,.183,.17,.318,hunter?red:snow,.077)
        box(pivot,0,-.637,-.055,.189,.066,.326,snow,.028)
      }
      limbs.push({pivot,arm,side})
    }
  }
  if(hunter) {
    part(g,new T.SphereGeometry(.345,28,14,0,pi*2,0,1.19),red,0,1.346,0)
    ball(g,0,1.485,.223,.319,red).scale.set(.86,.091,1)
    ball(g,0,1.686,0,.044,ink)
  }
  g.userData.limbs=limbs
  return g
}

function disguise(p){
  const g=new T.Group(),{w,h,d}=shapes[p.shape]
  const geo=[
    ()=>new RoundedBoxGeometry(w,h,d,2,.025),
    ()=>new T.SphereGeometry(w/2,32,22),
    ()=>new T.CylinderGeometry(w/2,w/2,h,32),
    ()=>new T.ConeGeometry(w/2,h,32),
    ()=>new T.ConeGeometry(w/Math.SQRT2,h,4).rotateY(pi/4),
    ()=>new T.CapsuleGeometry(w/2,h-w,12,24),
    ()=>new T.TorusGeometry((w-d)/2,d/2,16,40),
    ()=>new T.CylinderGeometry(w/2,w/2,h,6).rotateY(pi/6)
  ][p.shape]()
  g.userData.prop=part(g,geo,p.color,0,h/2,0)
  return g
}
function blob(){
  const m=new T.Mesh(new T.CircleGeometry(.33,24),new T.MeshBasicMaterial({color:'#231223',transparent:true,opacity:.22,depthWrite:false}))
  m.rotation.x=-half
  return m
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

const vtemp=V()
export class View {
  constructor(canvas){
    this.canvas=canvas
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.autoUpdate=false
    this.renderer.shadowMap.type=T.PCFSoftShadowMap
    this.camera=new T.PerspectiveCamera(65,1,.036,60)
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
  }
  clear(){
    if(this.scene) free(this.scene)
    this.scene=null
    this.actors.clear()
    this.effects=[]
    this.lastShot=0
    this.recoil=0
    this.targetId=null
  }
  setup(map) {
    this.clear()
    this.scene=createScene(this.renderer,map)
    this.boxes=[...world(map).solids,...world(map).objects.filter(o=>o.shell)].map(o=>
      new T.Box3().setFromCenterAndSize(V(o.x,o.y,o.z),V(o.w+.13,o.h+.13,o.d+.13)))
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
      actor={shadow,phase:0,pos:V(p.x,p.y,p.z)}
      this.actors.set(p.id,actor)
    }
    if(p.shape!==actor.shape){
      if(actor.model) free(actor.model)
      actor.shape=p.shape
      actor.model=p.shape<0?avatar(p.role==='hunter'):disguise(p)
      this.scene.add(actor.model)
    }
    const {pos,model,shadow}=actor
    const dest=V(p.x,p.y,p.z)
    const gap=dest.distanceTo(pos)
    // Smooth network steps and larger corrections without slowing local turns.
    const rate=cloud&&(yaw===undefined||gap>.32)?12:28
    pos.lerp(dest,gap>(cloud?2.4:1.4)?1:1-Math.exp(-delta*rate))
    model.visible=shadow.visible=!hidden&&p.hp>0
    model.position.copy(pos)
    shadow.position.set(pos.x,p.onGround?pos.y+.034:.034,pos.z)
    if(p.shape<0){
      model.rotation.y=yaw??p.yaw
      if(p.moving) actor.phase+=delta*11
      const stride=!p.onGround?.39:p.moving?Math.sin(actor.phase)*.58:0
      for(const {pivot,arm,side} of model.userData.limbs) {
        if(arm&&p.role==='hunter')continue
        pivot.rotation.x=stride*(arm?-side:side)
      }
      model.position.y+=p.moving?.045*Math.abs(Math.sin(actor.phase)):.008*(1+Math.sin(time*2.3))
    }else model.userData.prop.material.color.set(p.color)
    return pos
  }
  trace(shot,firstPerson){
    const from=V(shot.x,shot.y-.22,shot.z), end=V(shot.tx,shot.ty,shot.tz)
    if(firstPerson) {
      this.recoil=1
      from.set(.17,-.123,-.64).applyQuaternion(this.camera.quaternion).add(this.camera.position)
    }
    const g=new T.Group(),dir=end.clone().sub(from)
    const m=part(g,new T.CylinderGeometry(.007,.015,dir.length(),6),'#ffec78',0,0,0,true)
    m.position.copy(from).lerp(end,.5)
    m.quaternion.setFromUnitVectors(V(0,1,0),dir.normalize())
    const sparks=[]
    for(let i=0;i<9;i++){
      const n=part(g,new T.IcosahedronGeometry(.036,0),shot.hit?'#ff4864':'#ffe55a',...end.toArray(),true)
      sparks.push({n,v:V().randomDirection().multiplyScalar(1+Math.random()*1.3)})
    }
    this.scene.add(g)
    this.effects.push({g,sparks,m,age:0})
  }
  draw(state,focusId,yaw,pitch,dt,t) {
    const me=state.players.find(p=>p.id===focusId)
    if(!me||!this.scene)return
    const hunter=me.role==='hunter',blind=hunter&&state.phase==='hide'
    const first=hunter&&focusId===state.id
    const cloud=window.DUO_PUBLIC&&state.code!=='000000'
    const camera=this.camera
    const standing=shapes[me.shape]?.h||1.68
    for(const p of state.players){
      const mine=p.id===me.id
      const pos=this.updateActor(p,dt,t,blind||(p.role==="hunter"&&state.phase==="hide")||(mine&&first),mine&&p.id===state.id?yaw:undefined,cloud)
      if(mine)this.focus.copy(pos)
    }
    for(const [id,actor] of this.actors){
      if(!state.players.some(p=>p.id===id)){
        free(actor.model); free(actor.shadow)
        this.actors.delete(id)
      }
    }
    if(first){
      camera.position.copy(this.focus);camera.position.y+=1.48
      camera.rotation.set(pitch,yaw,0,'YXZ')
    } else {
      // Lift the camera toward an overhead view when a wall crowds the player.
      // Every candidate is clipped against the same solids used for movement.
      const center=this.focus.clone();center.y+=standing*.68
      const tilt=clamp(pitch,-1.24,.73)
      const dir=V(),ray=new T.Ray(center,dir)
      const clip=angle=>{
        dir.set(Math.sin(yaw)*Math.cos(angle),-Math.sin(angle),Math.cos(yaw)*Math.cos(angle))
        let available=me.shape<0?3.48:2.64
        for(const b of this.boxes) if(ray.intersectBox(b,vtemp)) available=Math.min(available,vtemp.distanceTo(center))
        return available
      }
      const straight=clip(tilt)
      let aim=tilt
      if(straight<1.55){
        let best=straight
        for(let i=1;i<=6;i++){
          const a=T.MathUtils.lerp(tilt,-1.535,i/6)
          const score=clip(a)-i*.09
          if(score>best){best=score;aim=a}
          if(best>2.1)break
        }
      }
      if(this.targetId!==me.id){this.targetId=me.id;this.cameraLift=0}
      this.cameraLift=T.MathUtils.lerp(this.cameraLift,aim-tilt,1-Math.exp(-dt*11))
      const angle=Math.max(-1.535,tilt+this.cameraLift)
      const dist=clip(angle)
      camera.position.copy(center).addScaledVector(dir,Math.max(.01,dist-.025))
      camera.rotation.set(angle+.085,yaw,0,'YXZ')
      if(dist<.57) this.actors.get(me.id).model.visible=false
    }
    for(const s of state.shots){
      if(s.seq>this.lastShot) {
        this.trace(s,first&&s.id===me.id)
        this.lastShot=s.seq
      }
    }
    this.effects=this.effects.filter(e=>{
      e.age+=dt
      if(e.age>.245){free(e.g);return false}
      e.m.visible=e.age<.085
      for(const {n,v} of e.sparks){
        n.position.addScaledVector(v,dt)
        n.scale.setScalar(1-e.age/.25)
        v.y-=dt*6
      }
      return true
    })
    const r=this.renderer
    r.render(this.scene,camera)
    if(first&&!blind){
      const bounce=me.moving?.009*Math.cos(11*t):.002*Math.sin(t*1.8)
      const right=Math.min(.224,.157*camera.aspect)
      this.firstGun.position.set(right+bounce*.68,-.211+this.recoil*.024+Math.abs(bounce),-.385+this.recoil*.061)
      this.firstGun.rotation.set(.152+this.recoil*.155,.195,.022)
      this.firstGun.userData.flash.visible=this.recoil>.54
      this.recoil*=Math.exp(-dt*17)
      r.autoClear=false
      r.clearDepth()
      r.render(this.hands,this.handsCam)
      r.autoClear=true
    }
  }
}
