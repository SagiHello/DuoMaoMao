import {icon as I} from './icons.mjs'
import {BRUSH_MM,PAINT_LIMIT} from './paint.mjs'
import {PaintPreview,canStartStroke} from './paint-preview.mjs'

const $=id=>document.getElementById(id)
const palette=['#ffffff','#b7c8d4','#728798','#2c3850','#111931','#8f5b36','#d79151','#ffcf8a',
  '#ff5261','#ff8133','#ffcd23','#86d542','#18c6ad','#26b3ff','#4367ed','#a06ce7']
const eraser='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 9-9a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21H8l-5-5a2 2 0 0 1 0-3ZM7 9l8 8M9 21h12"/></svg>'
const swatch=c=>`<button data-color="${c}" aria-label="选择颜色 ${c}" title="${c}" style="--ink-color:${c}"></button>`
function studioMarkup(){
  return `<div id="studioCard" class="panel" role="dialog" aria-modal="true" aria-labelledby="studioTitle">
    <header class="row head">
      <h2 class="row" id="studioTitle">${I('Palette')}伪装画室</h2>
      <span class="row" id="studioClock">${I('Clock3')}<b></b></span>
      <button class="round" data-ink="cancel" title="取消修改 (Esc)" aria-label="取消修改">${I('X')}</button>
    </header>
    <div class="studioBody">
      <div class="easel">
        <div class="previewStage"><canvas aria-label="在小人身上涂画，拖动空白处转动" id="paintCanvas"></canvas><i id="inkCursor" hidden></i></div>
        <div class="row studioView">
          <button data-ink="flip" class="row" title="旋转 180 度">${I('RotateCw')}翻面</button>
          <button data-ink="pose" id="inkPose" hidden></button>
          <button data-ink="home" title="重置角度" aria-label="重置角度">${I('ScanEye')}</button>
        </div>
        <span id="studioTip">在身上画 · 拖空白处旋转</span>
      </div>
      <div class="studioControls">
        <div class="inkModes">
          <button data-ink="brush" class="row">${I('Pencil')}画笔</button>
          <button data-ink="erase" class="row" title="局部擦除会占用额度，全部擦净后释放额度">${eraser}橡皮</button>
          <button data-ink="turn" class="row">${I('Hand')}旋转</button>
        </div>
        <div class="row inkSizes"><b>粗细</b>${BRUSH_MM.map((n,i)=>`<button data-size="${i}" aria-label="${n} 毫米" title="${n} 毫米"><i style="width:${n+3}px"></i></button>`).join('')}</div>
        <div class="row inkColors">
          <label class="row" title="选择自定义颜色"><input id="custom" type="color" aria-label="自定义颜色"><span id="inkHex"></span>${I('Pencil')}</label>
          <button class="row" data-ink="sample">${I('Pipette')}场景取色</button>
        </div>
        <div class="inkWells" role="group" aria-label="常用色">${palette.map(swatch).join('')}</div>
        <div class="savedInk"><b>最近取色</b><div id="inkRecent" class="inkWells"></div></div>
        <div class="inkHistory row">
          <button data-ink="fill" title="用当前颜色覆盖全身，可撤销" class="row">${I('Shirt')}整身上色</button>
          <button data-ink="undo" class="row" title="撤销 (Ctrl / ⌘ Z)" aria-label="撤销">${I('RotateCcw')}</button>
          <button data-ink="redo" class="row" title="重做 (Ctrl / ⌘ Shift Z)" aria-label="重做">${I('RotateCw')}</button>
        </div>
      </div>
    </div>
    <div id="studioBottom" class="row">
      <div id="inkMeter"><div id="inkStatus" role="status"></div><div><i></i></div></div>
      <button data-ink="apply" class="push gold">${I('Check')}应用涂装</button>
    </div>
  </div>
  <div id="sampleBar" hidden>
    <div class="row">${I('Pipette')}连点场景取多色 · 拖动转向</div>
    <div class="row"><div id="inkSamples" class="inkWells"></div><button data-ink="back" class="push gold">返回画室</button></div>
  </div>`
}

export function addSample(samples,color){
  return [color,...samples.filter(c=>c!==color)].slice(0,8)
}

export class Studio {
  constructor(match){
    this.match=match
    this.panel=$('paintPanel')
    this.panel.innerHTML=studioMarkup()
    this.card=$('studioCard')
    this.preview=new PaintPreview($('paintCanvas'),$('inkCursor'),(...args)=>this.finish(...args),(...args)=>this.meter(...args))
    this.samples=[]
    this.size=2
    this.color=palette[12]
    this.panel.addEventListener('click',e=>{
      const button=e.target.closest('button')
      if(!button||button.disabled||this.preview.drag)return
      const {ink,color,size}=button.dataset
      if(color)this.choose(color)
      else if(size!==undefined){this.size=Number(size);this.tools()}
      else this.action(ink)
    })
    $('custom').oninput=e=>this.choose(e.target.value)
    $('custom').onchange=e=>this.choose(e.target.value,true)
    window.addEventListener('blur',()=>{if(this.preview.drag)this.preview.cancel();this.sampleDrag=null})
  }
  get draft(){return this.history[this.position]}
  open(me){
    this.active=true
    this.shape=me.shape
    this.standing=false
    this.mode='brush'
    this.history=[{color:me.color,paint:me.paint||''}]
    this.position=0
    this.panel.hidden=false
    this.panel.classList.remove('sampling')
    this.card.hidden=false
    this.card.querySelector('.studioControls').scrollTop=0
    $('hud').inert=true
    this.pose()
    this.original=me.paint?this.preview.atlas.pixels.slice():null
    this.refresh()
    this.sampling(false)
  }
  close(){
    this.active=false
    this.original=null
    this.match.picking=false
    this.panel.hidden=true
    this.sampleDrag=null
    $('hud').inert=false
    $('hud').classList.remove('sampling')
    $('world').classList.remove('sample')
    this.preview.clear()
    if(this.match.active&&!this.match.paused)$('world').focus({preventScroll:true})
  }
  clock(timer,phase){
    const label=$('studioClock').lastElementChild
    const value=(phase==='hide'?'躲藏 ':'搜寻 ')+timer
    if(label.textContent!==value)label.textContent=value
  }
  pose(){
    $('inkPose').hidden=this.shape<0
    $('inkPose').textContent=this.standing?'看原姿势':'站直画'
    this.preview.show(this.standing?-1:this.shape,this.draft)
  }
  choose(color,save=false){
    if(save)this.samples=addSample(this.samples,color)
    this.mode='brush'
    this.color=color
    this.tools()
  }
  tools(){
    const ink=this.mode==='erase'?this.draft.color:this.color
    Object.assign(this.preview,{mode:this.mode,color:ink,sizeIndex:this.size})
    $('custom').value=this.color
    $('inkHex').textContent=this.color.toUpperCase()
    this.panel.style.setProperty('--brush-color',ink)
    if(this.recent!==this.samples){
      this.recent=this.samples
      for(const id of ['inkRecent','inkSamples']){
        $(id).innerHTML=this.samples.map(swatch).join('')+'<i></i>'.repeat(8-this.samples.length)
      }
    }
    const pressed=(query,test)=>this.panel.querySelectorAll(query).forEach(el=>el.setAttribute('aria-pressed',String(test(el.dataset))))
    pressed('[data-color]',d=>d.color===this.color)
    pressed('[data-size]',d=>Number(d.size)===this.size)
    pressed('.inkModes button',d=>d.ink===this.mode)
    const eraseTip=this.draft.paint?'擦回底色 · 局部擦除占用额度':'还没有笔画 · 无需擦除'
    $('studioTip').textContent=this.mode==='turn'?'拖动旋转 · 选画笔继续画':this.mode==='erase'?eraseTip:'在身上画 · 拖空白处旋转'
  }
  meter(length,full=false){
    const low=full||!canStartStroke(length)
    const used=low?100:length?Math.max(1,Math.min(99,Math.round(length*100/PAINT_LIMIT))):0
    const hint=this.position||length>this.draft.paint.length?'已满，撤销或整身上色':'已满，整身上色可重画'
    const status=$('inkStatus'),text=low?hint:'涂装用量 '+used+'%'
    if(status.textContent===text)return
    status.textContent=text
    $('inkMeter').classList.toggle('full',low)
    $('inkMeter').querySelector('i').style.width=used+'%'
  }
  refresh(full=false){
    this.meter(this.draft.paint.length,full)
    this.panel.querySelector('[data-ink="undo"]').disabled=!this.position
    this.panel.querySelector('[data-ink="redo"]').disabled=this.position===this.history.length-1
    this.tools()
    this.preview.reset(this.draft)
  }
  save(color,paint){
    if(color.toLowerCase()===this.draft.color.toLowerCase()&&paint===this.draft.paint){this.tools();return}
    this.history.length=this.position+1
    this.history.push({color,paint})
    this.position++
    this.refresh()
  }
  finish(paths,{clear=false}={}){
    if(!paths?.length){this.refresh();return}
    const paint=clear?'':[this.draft.paint,...paths].filter(Boolean).join('.')
    if(paint.length>PAINT_LIMIT){this.refresh(true);return}
    this.save(this.draft.color,paint)
  }
  action(name){
    switch(name){
      case 'cancel':this.match.cancelTool();break
      case 'apply':{
        const {color,paint}=this.draft
        const first=this.history[0]
        const changed=color.toLowerCase()!==first.color.toLowerCase()||
          paint!==first.paint&&(!paint||!this.original||!this.preview.matches(this.original))
        this.match.cancelTool()
        if(changed)this.match.send({type:'skin',color,paint})
        break
      }
      case 'undo':if(this.position){this.position--;this.refresh()}break
      case 'redo':if(this.position+1<this.history.length){this.position++;this.refresh()}break
      case 'brush':case 'erase':case 'turn':this.mode=name;this.tools();break
      case 'fill':this.mode='brush';this.save(this.color,'');break
      case 'sample':this.sampling(true);break
      case 'back':this.sampling(false);break
      case 'pose':this.standing=!this.standing;this.pose();break
      case 'flip':this.preview.pivot.rotation.y+=Math.PI;this.preview.render();break
      case 'home':this.preview.home();break
    }
  }
  sampling(on){
    this.match.picking=on
    this.sampleDrag=null
    this.card.hidden=on
    $('sampleBar').hidden=!on
    $('hud').classList.toggle('sampling',on)
    $('world').classList.toggle('sample',on)
    this.panel.classList.toggle('sampling',on)
    $('notice').hidden=true
    if(!on)this.preview.resize()
    this.panel.querySelector(on?'[data-ink="back"]':'[data-ink="brush"]').focus({preventScroll:true})
  }
  sample(e){
    const {pointerId:id,clientX:x,clientY:y}=e
    if(e.type==='pointerdown'){
      if(this.sampleDrag)return
      $('world').setPointerCapture(id)
      this.sampleDrag={id,x,y,sx:x,sy:y,moved:false}
      return
    }
    const d=this.sampleDrag
    if(!d||id!==d.id)return
    if(e.type!=='pointermove')this.sampleDrag=null
    if(e.type!=='pointerup'&&e.type!=='pointermove')return
    d.moved||=Math.hypot(x-d.sx,y-d.sy)>6
    if(d.moved){
      this.match.rotate(x-d.x,y-d.y,e.pointerType==='touch')
      d.x=x;d.y=y
    }else if(e.type==='pointerup'&&e.button===0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight){
      const c=this.match.view.sample(x/innerWidth,y/innerHeight)
      if(c){this.choose(c,true);this.match.sound('change')}
      else this.match.toast('请点选墙面、地板或家具',1200)
    }
  }
  keydown(e){
    if(e.isComposing||e.repeat)return
    if(e.code==='Escape'||(e.code==='KeyC'&&!e.ctrlKey&&!e.metaKey&&!e.altKey)){
      e.preventDefault()
      if(this.match.picking)this.sampling(false)
      else this.action('cancel')
    }else if(e.key==='Tab'){
      const root=this.match.picking?$('sampleBar'):this.card
      const items=root.querySelectorAll('input:enabled,button:enabled:not([hidden])')
      const first=items[0],last=items[items.length-1]
      if(!root.contains(document.activeElement)||document.activeElement===(e.shiftKey?first:last)){
        e.preventDefault()
        const target=e.shiftKey?last:first
        target?.focus()
      }
    }else if(!this.match.picking&&!this.preview.drag&&(e.ctrlKey||e.metaKey)&&['KeyZ','KeyY'].includes(e.code)){
      e.preventDefault()
      this.action(e.shiftKey||e.code==='KeyY'?'redo':'undo')
    }
  }
}
