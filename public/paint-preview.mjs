import * as T from 'three'
import {free,miniature} from './render.mjs'
import {paintPoint,PaintSurface} from './paint-surface.mjs'
import {BRUSH_MM,encodeStroke,simplifyPath} from './paint.mjs'

// A separate, lazily created view leaves the running match and camera intact.
// Render only on user input. Raycast the same vertices the game displays.
export class PaintPreview {
  constructor(canvas,cursor,finish){
    this.canvas=canvas
    this.cursor=cursor
    this.finish=finish
    this.scene=new T.Scene()
    this.camera=new T.OrthographicCamera(-.1,.1,.1,-.1,.01,2)
    this.camera.position.z=1
    this.pivot=new T.Group()
    this.ray=new T.Raycaster()
    const key=new T.DirectionalLight('#fff9ef',2.06)
    key.position.set(3,4,5)
    const rim=new T.DirectionalLight('#acdfff',2.1)
    rim.position.set(-3,2,-4)
    this.scene.add(this.pivot,key,rim,new T.HemisphereLight('#ffffff','#b9cef8',1.74))
    this.renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2))
    if(window.ResizeObserver){
      this.observer=new ResizeObserver(()=>this.resize())
      this.observer.observe(canvas)
    }else window.addEventListener('resize',()=>this.resize())
    canvas.oncontextmenu=e=>e.preventDefault()
    canvas.onpointerdown=e=>this.begin(e)
    canvas.onpointermove=e=>this.move(e)
    canvas.onpointerup=e=>this.end(e)
    canvas.onlostpointercapture=canvas.onpointercancel=e=>{
      if(this.drag?.id===e.pointerId)this.cancel()
    }
    canvas.onpointerleave=()=>{cursor.hidden=true}
  }
  clear(){
    this.drag=null
    this.cursor.hidden=true
    if(this.model)free(this.model)
    this.atlas=this.model=null
  }
  show(shape,draft){
    this.clear()
    this.model=miniature(shape)
    this.atlas=new PaintSurface()
    this.atlas.reset(draft.color,draft.paint)
    for(const {material} of this.model.children)material.map=this.atlas.texture
    const bounds=new T.Box3().setFromObject(this.model,true)
    this.size=bounds.getSize(new T.Vector3())
    this.model.position.copy(bounds.getCenter(new T.Vector3())).negate()
    this.pivot.add(this.model)
    this.home()
  }
  home(){
    this.pivot.rotation.set(0,0,0)
    this.resize()
  }
  resize(){
    const {clientWidth:w,clientHeight:h}=this.canvas
    if(!this.model||!w||!h)return
    this.renderer.setSize(w,h,false)
    const {x,y,z}=this.size
    const scale=this.scale=1.13*Math.max(Math.hypot(x,z)/w,y/h,z/h,x/h)
    Object.assign(this.camera,{left:-w*scale/2,right:w*scale/2,top:h*scale/2,bottom:-h*scale/2})
    this.camera.updateProjectionMatrix()
    this.render()
  }
  render(){
    if(this.model&&this.canvas.clientWidth)this.renderer.render(this.scene,this.camera)
  }
  reset(draft){
    this.drag=null
    this.atlas.reset(draft.color,draft.paint)
    this.render()
  }
  pick(x,y,bounds){
    const p=new T.Vector2((x-bounds.left)*2/bounds.width-1,1-(y-bounds.top)*2/bounds.height)
    if(Math.abs(p.x)>1||Math.abs(p.y)>1)return null
    this.ray.setFromCamera(p,this.camera)
    const hit=this.ray.intersectObject(this.model,true)[0]
    return hit?paintPoint(hit.uv):null
  }
  begin(e){
    if(this.drag||!this.model||![0,2].includes(e.button))return
    e.preventDefault()
    const {clientX:x,clientY:y,pointerId:id}=e
    const start=e.button===0&&this.mode!=='turn'?this.pick(x,y,this.canvas.getBoundingClientRect()):null
    this.canvas.setPointerCapture(id)
    this.drag={x,y,id,turn:!start,paths:[],count:0,color:this.color,size:this.sizeIndex}
    if(start)this.add(start)
    this.move(e)
  }
  add(point){
    const d=this.drag
    if(!point){d.path=null;return}
    if(d.count>=4096){d.full=true;return}
    if(!d.path){d.path=[];d.paths.push(d.path)}
    const prev=d.path[d.path.length-1]
    if(prev&&prev.part===point.part&&prev.u===point.u&&prev.v===point.v)return
    this.atlas.stroke(d.color,d.size,prev?[prev,point]:[point])
    d.path.push(point)
    d.count++
  }
  move(e){
    if(!this.model)return
    const d=this.drag
    if(d&&d.id!==e.pointerId)return
    const {clientX:x,clientY:y}=e,b=this.canvas.getBoundingClientRect()
    const turn=d?d.turn:this.mode==='turn'
    this.canvas.style.cursor=turn?(d?'grabbing':'grab'):'crosshair'
    this.cursor.hidden=turn||e.pointerType==='touch'
    if(!turn){
      const width=Math.max(5,BRUSH_MM[this.sizeIndex]/(1000*this.scale))
      Object.assign(this.cursor.style,{width:width+'px',height:width+'px',left:(x-b.left)+'px',top:(y-b.top)+'px',borderColor:this.color})
    }
    if(!d)return
    const dx=x-d.x,dy=y-d.y
    if(d.turn){
      const factor=Math.PI/Math.min(b.width,b.height)
      this.pivot.rotation.y+=dx*factor
      this.pivot.rotation.x=T.MathUtils.clamp(this.pivot.rotation.x+dy*factor,-Math.PI/2,Math.PI/2)
    }else{
      // Sampling between pointer events preserves thin arms during fast drags.
      const count=Math.min(240,Math.ceil(Math.hypot(dx,dy)/1.85))
      for(let i=1;i<=count;i++)this.add(this.pick(d.x+dx*i/count,d.y+dy*i/count,b))
    }
    d.x=x;d.y=y
    this.render()
  }
  cancel(){
    this.drag=null
    this.cursor.hidden=true
    if(this.model)this.finish(null)
  }
  end(e){
    const d=this.drag
    if(d?.id!==e.pointerId)return
    this.move(e)
    this.drag=null
    if(d.turn){this.canvas.style.cursor='grab';return}
    this.finish(d.paths.map(path=>encodeStroke(d.color,d.size,simplifyPath(path))),d.full)
  }
}
