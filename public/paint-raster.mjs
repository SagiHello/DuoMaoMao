import {standing} from './poses.mjs'

// One stable tile per segment, including two wrap texels for filtering.
// Dimensions along the capsule and around each latitude are in millimetres.
export const tile=128,edge=2,span=tile-2*edge,width=4*tile
export const parts=standing.parts.map(({a,b,r,limb},i)=>{
  const radius=r*1000,arc=1000*(Math.PI*r+Math.hypot(...a.map((x,k)=>x-b[k])))
  const heights=new Float64Array(tile),radii=new Float64Array(tile)
  for(let row=0;row<tile;row++){
    const h=heights[row]=Math.max(0,Math.min(1,(row+.5-edge)/span))*arc
    radii[row]=radius*Math.sin(Math.min(Math.PI/2,h/radius,(arc-h)/radius))
  }
  return {x:i%4*tile,y:(i>>2)*tile,arc,heights,radii,trim:limb?Math.PI*radius/2:0}
})

export const wrapDelta=du=>du-127*Math.round(du/127)

// A fixed brush covers a larger angle near a pole. At the pole itself
// every longitude maps to the same vertex.
export function brushReach(radial,r,dy){
  return radial<.001?span:Math.max(.65,span*Math.sqrt(Math.max(0,r*r-dy*dy))/(2*Math.PI*radial))
}
