import {nearby,sceneRay,size,placement} from './space.mjs'
import {detailBoxes} from './surfaces.mjs'

const axis={x:{x:1,y:0,z:0},y:{x:0,y:1,z:0},z:{x:0,y:0,z:1}}
const $=id=>document.getElementById(id)
export class Flight {
  constructor(view,state,me,yaw){
    this.view=view
    this.map=state.map
    this.boxes=detailBoxes(this.map)
    this.eye={x:me.x,y:me.y+size(me).h/2,z:me.z}
    this.yaw=yaw
    this.pitch=-.42
    this.slide('y',1.6)
    this.choose(null)
  }
  slide(k,delta){
    if(!delta)return
    const dir={...axis[k]}
    dir[k]=Math.sign(delta)
    const boxes=Math.abs(delta)<.48?nearby(this.boxes,this.eye.x,this.eye.z):this.boxes
    const space=sceneRay(boxes,this.eye,dir)
    this.eye[k]+=dir[k]*Math.min(Math.abs(delta),Math.max(0,space-.014))
  }
  move(right,forward,vertical,dt){
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
    const f=dt*3.1/Math.max(1,Math.hypot(right,forward,vertical))
    this.slide('x',(c*right-s*forward)*f)
    this.slide('z',(-s*right-c*forward)*f)
    this.slide('y',vertical*f)
  }
  choose(ray,me){
    const at=ray&&placement(this.map,me,ray.eye,ray.dir)
    this.ray=at?ray:null
    this.facing=({'x+':Math.PI/2,'x-':-Math.PI/2,'z+':0,'z-':Math.PI})[at?.pin]??this.yaw
    this.tilt=at?.pin==='y-'?.65:-.365
    this.view.preview(at,at&&{...me,yaw:this.facing})
    $('placeConfirm').disabled=!at
    $('placeHint').textContent=at?'可摆放 · 点别处重新选点':ray?'空间不足，请重新选点':'点选表面，拖动转向'
    $('placeHint').classList.toggle('invalid',!!ray&&!at)
  }
}
