// Shared wire format for miniature paint. Each stroke contains six RGB digits,
// one brush-size digit and a path of three ASCII characters per sample. Each
// sample stores a 4-bit body part and two 7-bit local surface coordinates.
// Never accept uploaded images, CSS, markup or arbitrary drawing instructions.
export const PAINT_LIMIT=2700
export const BRUSH_MM=[2,5,10,18]
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const point=(a,b,c)=>(alphabet.indexOf(a)<<12)|(alphabet.indexOf(b)<<6)|alphabet.indexOf(c)

export function validPaint(value){
  if(typeof value!=='string'||value.length>PAINT_LIMIT)return false
  if(!value)return true
  return value.split('.').every(s=>{
    if(s.length<10||(s.length-7)%3||!/^[\da-fA-F]{6}[0-3]/.test(s)||/[^a-zA-Z0-9_-]/.test(s))return false
    for(let i=7;i<s.length;i+=3)if(alphabet.indexOf(s[i])>=13*4)return false
    return true
  })
}

// Simplify separately on each surface. Unwrap the seam before measuring
// distance, and keep enough vertices to disambiguate a stroke around a limb.
export function simplifyPath(path){
  const line=[]
  for(let start=0;start<path.length;){
    const u=[path[start].u]
    let end=start
    while(end+1<path.length&&path[end+1].part===path[start].part){
      const step=path[end+1].u-path[end].u
      u.push(u[end-start]+step-127*Math.round(step/127))
      end++
    }
    const stack=[[0,end-start]]
    while(stack.length){
      const [a,b]=stack.pop()
      const dx=u[b]-u[a],y=path[start+a].v,dy=path[start+b].v-y
      let split=-1,max=.8**2
      for(let i=a+1;i<b;i++){
        const x1=u[i]-u[a],y1=path[start+i].v-y
        const t=Math.min(1,Math.max(0,(x1*dx+y1*dy)/(dx*dx+dy*dy||1)))
        const d=(x1-t*dx)**2+(y1-t*dy)**2
        if(d>max){max=d;split=i}
      }
      if(b-a>1&&Math.abs(dx)>60)split=(a+b)>>1
      if(split<0)line.push(path[start+a])
      else stack.push([split,b],[a,split])
    }
    if(end>start)line.push(path[end])
    start=end+1
  }
  return line
}

export function encodeStroke(color,size,path){
  let result=color.slice(1)+size
  for(const {part,u,v} of path){
    const n=(part<<14)|(u<<7)|v
    result+=alphabet[n>>12]+alphabet[(n>>6)&63]+alphabet[n&63]
  }
  return result
}

export function readPaint(value,draw){
  if(!value||!validPaint(value))return
  for(const s of value.split('.')){
    const path=[]
    for(let i=7;i<s.length;i+=3){
      const n=point(s[i],s[i+1],s[i+2])
      path.push({part:n>>14,u:(n>>7)&127,v:n&127})
    }
    draw('#'+s.slice(0,6),Number(s[6]),path)
  }
}
