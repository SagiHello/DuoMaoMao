import * as T from 'three'
import {free,miniature} from './render.mjs'
import {paintPoint,PaintSurface} from './paint-surface.mjs'
import {BRUSH_MM,PAINT_LIMIT,encodeStroke,simplifyPath} from './paint.mjs'

// Six RGB digits and the brush size precede the three characters per point.
// Each stroke after the first also needs a separator.
const pointSize=3,tailSize=64
const headerSize=used=>7+Number(used>0)
export const canStartStroke=used=>used+headerSize(used)+pointSize<=PAINT_LIMIT

// A separate, lazily created view leaves the running match and camera intact.
// Render only on user input. Raycast the same vertices the game displays.
export class PaintPreview {
  constructor(canvas,cursor,finish,meter){
    this.canvas=canvas
    this.cursor=cursor
    this.finish=finish
    this.meter=meter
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
    this.atlas=this.model=this.saved=null
  }
  show(shape,draft){
    this.clear()
    this.model=miniature(shape)
    this.atlas=new PaintSurface()
    this.load(draft)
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
  load(draft){
    this.used=draft.paint.length
    this.base=draft.color.toLowerCase()
    this.atlas.reset(draft.color,draft.paint)
    this.saved??=new Uint32Array(this.atlas.pixels.length)
    this.saved.set(this.atlas.pixels)
    if(!canStartStroke(this.used))this.cursor.hidden=true
  }
  matches(pixels){
    const current=this.atlas.pixels
    for(let i=0;i<current.length;i++)if(current[i]!==pixels[i])return false
    return true
  }
  reset(draft){
    this.drag=null
    this.load(draft)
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
    if(start&&!canStartStroke(this.used)){
      this.move(e)
      this.meter?.(this.used,true)
      return
    }
    if(start&&!this.used&&this.color.toLowerCase()===this.base)return
    this.canvas.setPointerCapture(id)
    this.drag={x,y,id,turn:!start,paths:[],tail:[],used:this.used,color:this.color,size:this.sizeIndex}
    if(start)this.add(start)
    this.move(e)
  }
  // Keep an atlas checkpoint for the fixed part of this gesture. Only the
  // short, still editable tail needs simplifying and drawing on a pointer move.
  plot(line,commit=false){
    const d=this.drag
    const prev=d.path.at(-1)
    this.atlas.pixels.set(this.saved)
    this.atlas.stroke(d.color,d.size,prev?[prev,...line]:line)
    if(commit){
      d.changed||=!this.matches(this.saved)
      this.saved.set(this.atlas.pixels)
      d.path.push(...line)
      d.used+=line.length*pointSize
    }
  }
  add(point){
    const d=this.drag
    if(d.full)return
    if(!point){
      if(d.path){
        this.plot(simplifyPath(d.tail),true)
        d.path=null
        d.tail=[]
      }
      return
    }
    const prev=d.tail.at(-1)
    if(prev&&prev.part===point.part&&prev.u===point.u&&prev.v===point.v)return
    d.dirty=true
    if(!d.path){
      if(!canStartStroke(d.used)){d.full=true;return}
      d.used+=headerSize(d.used)
      d.path=[]
      d.paths.push(d.path)
    }
    const left=Math.floor((PAINT_LIMIT-d.used)/pointSize)
    if(d.tail.length<Math.min(left,tailSize)){d.tail.push(point);return}
    // A straight line may still grow even when only its two ends fit.
    const line=simplifyPath([...d.tail,point])
    if(line.length>left){d.full=true;return}
    if(line.length>=tailSize/2){
      this.plot(line.slice(0,-2),true)
      d.tail=line.slice(-2)
    }else d.tail=line
  }
  move(e){
    if(!this.model)return
    const d=this.drag
    if(d&&d.id!==e.pointerId)return
    const {clientX:x,clientY:y}=e,b=this.canvas.getBoundingClientRect()
    const blocked=d?d.full:!canStartStroke(this.used)
    const turn=d?d.turn:this.mode==='turn'||blocked&&!this.pick(x,y,b)
    this.canvas.style.cursor=turn?(d?'grabbing':'grab'):blocked?'not-allowed':'crosshair'
    this.cursor.hidden=turn||blocked||e.pointerType==='touch'
    if(!this.cursor.hidden){
      const width=Math.max(5,BRUSH_MM[this.sizeIndex]/(1000*this.scale))
      Object.assign(this.cursor.style,{width:width+'px',height:width+'px',left:(x-b.left)+'px',top:(y-b.top)+'px',borderColor:this.color})
    }
    if(!d||d.full)return
    const dx=x-d.x,dy=y-d.y
    if(d.turn){
      const factor=Math.PI/Math.min(b.width,b.height)
      this.pivot.rotation.y+=dx*factor
      this.pivot.rotation.x=T.MathUtils.clamp(this.pivot.rotation.x+dy*factor,-Math.PI/2,Math.PI/2)
    }else{
      // Sampling between pointer events preserves thin arms during fast drags.
      const count=Math.min(240,Math.ceil(Math.hypot(dx,dy)/1.85))
      for(let i=1;i<=count&&!d.full;i++)this.add(this.pick(d.x+dx*i/count,d.y+dy*i/count,b))
      if(d.dirty){
        d.line=simplifyPath(d.tail)
        if(d.path)this.plot(d.line)
        this.meter?.(d.used+d.line.length*pointSize,d.full)
        d.dirty=false
      }
    }
    d.x=x;d.y=y
    if(d.full){
      this.canvas.style.cursor='not-allowed'
      this.cursor.hidden=true
    }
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
    if(d.path)d.path.push(...d.line)
    if(!d.changed&&this.matches(this.saved)){this.meter?.(this.used);return}
    const pixels=this.atlas.pixels
    const clear=d.color.toLowerCase()===this.base&&pixels.every(pixel=>pixel===pixels[0])
    this.finish(d.paths.map(path=>encodeStroke(d.color,d.size,path)),{clear})
  }
}
