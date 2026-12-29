// Construct the view angles directly from the rendered pose (not a hit result).
import {standing,shapes} from '../public/world.mjs'
export function aim(hunter,target,part=0){
  const segment=(shapes[target.shape]||standing).parts[part]
  const [u,v,w]=segment.a.map((x,i)=>(x+segment.b[i])/2)
  const c=Math.cos(target.yaw),s=Math.sin(target.yaw)
  const x=target.x+u*c+w*s-hunter.x,z=target.z+w*c-u*s-hunter.z
  return {type:'shoot',yaw:Math.atan2(-x,-z),pitch:Math.atan2(target.y+v-hunter.y-1.48,Math.hypot(x,z))}
}
