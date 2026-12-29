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
    // The near plane also has width. A ray down the centre alone can skim
    // the edge of a rug or a shelf closely enough for the camera to clip.
    const padded=sceneRay(boxes,this.eye,dir,null,.012)
    // Initialising from inside the safety margin must still allow escape.
    const space=padded>0?padded-.002:sceneRay(boxes,this.eye,dir)-.014
    this.eye[k]+=dir[k]*Math.min(Math.abs(delta),Math.max(0,space))
  }
  move(right,forward,vertical,dt){
    if(!right&&!forward&&!vertical)return
    const {x,y,z}=this.eye
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
    const f=dt*3.1/Math.max(1,Math.hypot(right,forward,vertical))
    this.slide('x',(c*right-s*forward)*f)
    this.slide('z',(-s*right-c*forward)*f)
    this.slide('y',vertical*f)
    this.changed||=x!==this.eye.x||y!==this.eye.y||z!==this.eye.z
  }
  choose(ray,me,dragging=false){
    const heading=ray?.yaw??this.yaw
    this.selection=ray&&{...ray,yaw:heading}
    this.changed=false
    const trace={}
    const at=this.at=ray&&placement(this.map,me,ray.eye,ray.dir,heading,trace)
    this.ray=at?{...ray,yaw:at.bodyYaw}:null
    this.facing=({'x+':Math.PI/2,'x-':-Math.PI/2,'z+':0,'z-':Math.PI})[at?.pin]??this.yaw
    if(at?.normal&&at.pin[0]!=='y')this.facing=Math.atan2(at.normal.x,at.normal.z)
    this.tilt=at?.pin==='y-'?.65:-.365
    this.view.preview(at,ray&&{...me,...at},ray,trace.distance)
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
