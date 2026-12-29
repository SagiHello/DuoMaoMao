import {nearby,sceneRay,size,placement} from './space.mjs'
import {detailBoxes} from './surfaces.mjs'

const axis={x:{x:1,y:0,z:0},y:{x:0,y:1,z:0},z:{x:0,y:0,z:1}}
const $=id=>document.getElementById(id)
export class Flight {
  constructor(view,state,me,yaw,direct=false){
    this.view=view
    this.map=state.map
    this.boxes=detailBoxes(this.map)
    this.direct=direct
    this.eye={x:me.x,y:me.y+size(me).h/2,z:me.z}
    this.yaw=yaw
    this.pitch=-.42
    if(!direct)this.slide('y',1.6)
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
    if(!right&&!forward&&!vertical)return
    this.changed=true
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
    const f=dt*3.1/Math.max(1,Math.hypot(right,forward,vertical))
    this.slide('x',(c*right-s*forward)*f)
    this.slide('z',(-s*right-c*forward)*f)
    this.slide('y',vertical*f)
  }
  choose(ray,me,dragging=false){
    this.selection=ray
    this.changed=false
    const at=this.at=ray&&placement(this.map,me,ray.eye,ray.dir)
    this.ray=at?ray:null
    this.facing=({'x+':Math.PI/2,'x-':-Math.PI/2,'z+':0,'z-':Math.PI})[at?.pin]??this.yaw
    this.tilt=at?.pin==='y-'?.65:-.365
    this.view.preview(at,ray&&{...me,yaw:this.facing},ray)
    const status=!ray?'guide':!at?'invalid':dragging?'drag':'selected'
    if(status===this.status)return
    this.status=status
    const hint=$('placeHint')
    const text=at?(dragging?'松手摆放':'可确认，也可拖到别处')
      :ray?'这里放不下，请换个位置'
      :window.matchMedia?.('(pointer: coarse)').matches?'单指拖放 · 双指转向 · 轻点选位':'左键拖放 · 右键转向 · 单击选位'
    if(hint.textContent!==text)hint.textContent=text
    $('placeConfirm').disabled=dragging||!at
    hint.classList.toggle('invalid',!!ray&&!at)
    hint.classList.toggle('guide',!ray)
  }
}
