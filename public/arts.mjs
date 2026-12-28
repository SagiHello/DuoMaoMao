// Art spaces. All coordinates use metres. The 2D compositions are made
// from geometry so they stay sharp when viewed from very close up.
const PI = Math.PI, Q = PI / 2
const ink = '#192f54', bone = '#fff5df', red = '#ef5542', blue = '#275bd8'
const ochre = '#ffb42f', mint = '#63ceae', teal = '#087976', pink = '#ffa99d'
const brass = '#c8873e', oak = '#c2824a', wood = '#874932', steel = '#324654'

// Objects in local XY, with their front facing +Z, on any cardinal wall.
function wall(b, x, y, z, a = 0) {
  const c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a))
  const X = (u, d) => x + c*u + s*d, Z = (u, d) => z - s*u + c*d
  function box(u, v, d, w, h, t, col, rz = 0, r = 0) {
    b.box(X(u,d),y+v,Z(u,d),w,h,t,col,false,a,0,rz,r)
  }
  function disk(u, v, d, radius, col) {
    b.cyl(X(u,d),y+v,Z(u,d),radius,radius,.009,col,false,40,c?Q:0,0,s?Q:0)
  }
  function panel(u, v, d, w, h, t, col) {
    box(u,v,d,w,h,t,col)
    b.solid(X(u,d),y+v,Z(u,d),c?w:t,h,c?t:w,col)
  }
  function word(text, u, v, d, w, h, col) {
    b.label(text,X(u,d),y+v,Z(u,d),w,h,col,'transparent',a)
  }
  return {box, disk, panel, word}
}

function picture(b, x, y, z, w, h, motif, a = 0) {
  const {box,disk,word,panel} = wall(b,x,y,z,a)
  const m = Math.min(w,h)
  const paper = [bone,blue,'#ffd05a','#f8d6bd',ink,teal,'#fde6cf',bone][motif]
  const edge = motif % 3 === 1 ? oak : ink
  panel(0,0,.049,w+.2,h+.2,.098,edge)
  box(0,0,.100,w+.12,h+.12,.006,'#fffaf0')
  box(0,0,.106,w,h,.007,paper)
  let layer=.111
  function rect(u,v,width,height,col,angle=0) {
    box(w*u,h*v,layer+=.008,w*width,h*height,.006,col,angle)
  }
  function dot(u,v,r,col) {
    disk(w*u,h*v,layer+=.010,r*m,col)
  }
  switch (motif) {
    case 0: // rising sun
      dot(.13,.11,.32,red)
      rect(0,-.14,1,.16,teal)
      rect(0,-.32,1,.21,ink)
      rect(0,-.46,1,.08,blue)
      for (let i=0;i<5;i++) rect(.13,-.11-i*.074,.23-i*.04,.022,ochre)
      for (let i=0;i<3;i++) {
        const u=-.31+i*.095, v=.25+(i===1 ? .09 : 0)
        rect(u-.017,v,.046,.013,ink,-.32)
        rect(u+.017,v,.046,.013,ink,.32)
      }
      break
    case 1: // orbit
      dot(-.17,.13,.28,bone)
      dot(-.17,.13,.16,blue)
      dot(.21,-.19,.26,pink)
      dot(.21,-.19,.115,red)
      rect(0,0,.076,.85,ochre,-.52)
      dot(.24,.30,.09,ochre)
      break
    case 2: // a vase of poppies
      rect(0,-.34,1,.32,red)
      rect(0,.02,.018,.47,teal)
      rect(-.09,.11,.018,.36,teal,.48)
      rect(.10,.10,.018,.35,teal,-.56)
      for (const [u,v,col] of [[-.18,.26,red],[.02,.35,bone],[.2,.23,red]]) {
        dot(u,v,.103,col)
        dot(u,v,.032,ink)
      }
      dot(0,-.16,.20,blue)
      rect(0,-.035,.24,.16,blue)
      rect(0,.038,.27,.032,ink)
      rect(0,-.32,.25,.09,blue)
      rect(.31,-.385,.29,.035,ink)
      break
    case 3: // grid
      rect(-.265,.24,.46,.52,red)
      rect(.245,-.26,.51,.48,blue)
      rect(-.367,-.35,.26,.30,ochre)
      dot(.218,.222,.169,teal)
      rect(0,-.02,1,.033,ink)
      rect(-.022,0,.027,1,ink)
      rect(-.23,-.255,.018,.48,ink)
      rect(-.26,-.20,.48,.022,ink)
      break
    case 4: // moon over buildings
      dot(-.18,.13,.30,ochre)
      dot(-.102,.204,.26,ink)
      for (const [i,v] of [.35,.2,.45,.24,.41,.64,.46,.32].entries()) {
        const u=-.4375+i*.125
        rect(u,v/2-.5,.125,v,[teal,blue,red][i%3])
        rect(u,v-.57,.04,.045,bone)
      }
      dot(.3,.31,.029,bone)
      dot(.18,.22,.015,bone)
      break
    case 5: // counterpoint
      for (let i=0;i<3;i++) {
        dot((i-1)*.18,(1-i)*.21,.205,[mint,bone,ochre][i])
        dot((i-1)*.18,(1-i)*.21,.086,[ink,red,ink][i])
      }
      break
    case 6: // stripes
      for (let i=0;i<6;i++) {
        const color=[red,ochre,teal,blue,ink,pink][i]
        const u=(i-2.5)*.135
        rect(u,(i%2-.5)*.28,.13,.45,color)
        dot(u,(i%2-.5)*.75,.065,color)
      }
      break
    case 7: // wordmark
      dot(.19,.125,.266,pink)
      rect(-.275,.01,.17,.745,blue)
      rect(.18,-.22,.365,.18,teal)
      dot(-.04,-.19,.14,ochre)
      word('FORM',.03,.115,.192,w*.72,h*.26,ink)
      break
  }
  // Title card and two rows of tiny captions.
  const u=w/2+.34, v=-h/2+.18
  box(u,v,.022,.32,.205,.044,'#fffaf1')
  box(u-.024,v+.04,.046,.20,.023,.006,ink)
  box(u-.048,v-.02,.046,.15,.009,.006,steel)
  box(u-.013,v-.05,.046,.22,.009,.006,steel)
}

function windowBay(b, x, z, a, width, industrial = false) {
  const {box,panel} = wall(b,x,0,z,a)
  const sill = industrial ? 1.42 : .73
  const height = 4.38-sill, mid = 4.38-height/2
  const frame = industrial?steel:'#fff8ec'
  box(0,mid,.02,width,height,.04,'!#aee5fb')
  box(0,sill+height*.23,.05,width,height*.46,.015,'!#d6f4ff')
  // Broad, softly coloured silhouettes beyond the mullions.
  const n = Math.round(width/.65)
  for(let i=0;i<n;i++) {
    const h=(.17+.055*((i*7)%5))*height
    box((i-(n-1)/2)*width/n,sill+h/2,.073,width/n,h,.02,i%2?'!#94c5cf':'!#b1d5d5')
  }
  const count = Math.round(width/(industrial?1.3:1.06))
  for (let i=0;i<=count;i++) box(width*(i/count-.5),mid,.12,.08,height+.09,.095,frame)
  for (const f of (industrial?[0,.36,.72,1]:[0,.72,1])) box(0,sill+height*f,.135,width+.12,.085,.12,frame)
  panel(0,sill-.075,.16,width+.34,.15,.32,industrial?oak:'#fffbef')
}

function galleryBench(b,x,z,vertical=false) {
  const a = vertical ? Q : 0
  const {box} = wall(b,x,0,z,a)
  for (const u of [-.97,.97]) {
    box(u,.24,0,.15,.48,.6,ink)
    box(u,.035,0,.26,.07,.68,brass)
  }
  box(0,.44,0,2.85,.16,.78,oak,0,.035)
  for (const u of [-.69,.69]) box(u,.56,0,1.34,.15,.72,'#be6944',0,.055)
  b.solid(x,.315,z,vertical ? .78 : 2.85,.63,vertical ? 2.85 : .78,'#be6944')
}

function plinth(b,x,z,size,h) {
  b.box(x,.065,z,size-.12,.13,size-.12,ink)
  b.box(x,h/2+.045,z,size,h-.09,size,'#fffaf4',false,0,0,0,.025)
  b.box(x,h-.085,z,size+.012,.023,size+.012,brass)
  b.solid(x,h/2,z,size,h,size,'#fffaf4')
}

// Ceramic gallery mascot.
function cat(b,x,z) {
  plinth(b,x,z,2.48,.71)
  const clay = '#f67431', stripe = '#c54426', cream='#fff0cc'
  b.ball(x,1.56,z,1.9,1.99,1.65,clay)
  b.ball(x,1.45,z+.5,1.25,1.53,.75,cream)
  b.ring(x+.93,1.49,z-.26,.585,.195,clay)
  b.cyl(x,2.08,z,.91,.88,.175,teal)
  b.ball(x,2.09,z+.89,.32,.32,.10,ochre)
  b.ball(x,2.79,z,2.38,1.73,1.87,clay)
  for (const s of [-1,1]) {
    b.ball(x+s*.61,1.35,z+.53,.56,1.24,.56,clay)
    b.ball(x+s*.61,.89,z+.665,.63,.40,.68,cream)
    b.cyl(x+s*.785,3.49,z,.028,.56,.95,clay,false,4,0,0,-s*.29)
    b.cyl(x+s*.79,3.5,z+.2,.012,.32,.645,'#ffb594',false,4,0,0,-s*.29)
    b.ball(x+s*.45,2.86,z+.865,.165,.245,.086,ink)
    b.ball(x+s*.467,2.907,z+.906,.047,.047,.028,bone)
    b.ball(x+s*.18,2.57,z+.855,.47,.39,.19,cream)
    b.ball(x+s*.697,2.63,z+.731,.22,.092,.112,'#ffaf93')
  }
  for(let i=-1;i<=1;i++) b.ball(x+i*.24,3.445,z+.479,.137,i ? .32 : .44,.29,stripe)
  b.ball(x,2.694,z+.96,.196,.142,.11,stripe)
  b.solid(x,2.16,z,2.1,2.9,1.76,clay)
  b.solid(x+1.345,1.53,z-.26,.59,1.28,.38,clay)
}

function artObject(b,x,z,kind) {
  plinth(b,x,z,1.44,1.08)
  if(kind===0) {
    b.box(x,1.40,z,.96,.64,.8,red,false,.36,0,0,.075)
    b.ring(x,2.26,z,.419,.145,blue,0,-.39)
    b.ball(x+.27,2.95,z,.56,.56,.56,ochre)
    b.solid(x,2.07,z,1,1.98,.90,blue)
  } else {
    b.cyl(x,1.52,z,.135,.6,.88,teal,false,8)
    b.cyl(x,2.31,z,.518,.135,.70,ochre,false,8)
    b.ball(x,2.95,z,.635,.635,.635,pink)
    b.solid(x,2.17,z,.84,2.18,.84,teal)
  }
}

export function gallery(b) {
  b.shell('#bd895f','#f8eddb','#e88b6d','#f6f0e4','#203d63','#fff7e8')
  const parquet=['#eac08b','#edc692','#eabd88','#f2c793','#ebbd89']
  for(let j=0;j<20;j++) {
    for (let i=0;i<8;i++) {
      const start = -10+i*3-(j%2?1.5:0), L=Math.max(start,-10), R=Math.min(10,start+3)
      if (R<=L) continue
      b.box((L+R)/2,-.008,-7.6+j*.8,R-L-.012,.021,.79,parquet[(i+3*j)%5])
    }
  }
  for(const [x,z,a,len] of [[0,-8,0,20],[0,8,PI,20],[-10,0,Q,16],[10,0,-Q,16]]) {
    const {box}=wall(b,x,0,z,a)
    box(0,.104,.04,len,.208,.08,'#fff7df')
    box(0,4.71,.10,len,.37,.20,'#fffaf0')
    box(0,4.505,.102,len,.04,.203,'!#fff7db')
  }
  // A diffusing roof lantern and rows of track lights.
  b.box(0,4.94,0,5.25,.115,7.56,'!#fffbea')
  for(const x of [-2.68,0,2.68]) b.box(x,4.841,0,.105,.20,7.75,bone)
  for(let i=-2;i<=2;i++) b.box(0,4.84,i*1.91,5.47,.20,.11,bone)
  for(const x of [-8,-4,4,8]) {
    b.box(x,4.75,0,.084,.105,13.4,steel)
    for(let i=-2;i<=2;i++) {
      const z=i*3
      b.cyl(x,4.84,z,.028,.028,.32,steel,false,8)
      b.cyl(x,4.523,z,.14,.155,.33,steel,false,12,.23)
      b.cyl(x,4.36,z-.04,.135,.135,.016,'!#fff6bc',false,12,.23)
    }
  }
  for (const z of [-4.96,4.85]) windowBay(b,-10,z,Q,3.76)
  windowBay(b,10,-5.13,-Q,4)
  picture(b,0,2.47,-8,5.25,3.14,0)
  picture(b,6.38,2.34,-8,3.52,2.78,1)
  picture(b,-6.55,2.24,-8,3.42,2.72,2)
  picture(b,-10,2.39,0,3.67,2.5,5,Q)
  picture(b,10,2.47,.02,3.42,2.9,4,-Q)
  picture(b,10,2.32,4.65,2.84,2.94,3,-Q)
  picture(b,6.03,2.33,8,3.27,2.6,6,PI)
  picture(b,-6.0,2.32,8,3.6,2.6,7,PI)
  const entry=wall(b,0,0,8,PI)
  entry.word('M U S E U M',0,3.82,.035,4.91,.65,bone)
  for (const u of [-.74,.74]) {
    entry.box(u,1.55,.026,1.46,3.1,.052,oak)
    entry.box(u,1.99,.061,1.06,1.68,.02,'#9ac6ce')
    entry.box(u*.23,1.29,.103,.062,.71,.09,ink)
  }
  const screen=(x,z,w,h,a,c,m1,m2)=>{
    const p=wall(b,x,0,z,a)
    p.panel(0,h/2,0,w,h,.41,c)
    p.box(0,.075,0,w+.12,.15,.59,ink)
    p.box(0,h,0,w+.05,.062,.475,brass)
    for(const side of [1,-1]) picture(b,x+Math.sin(a)*side*.206,h*.56,z+Math.cos(a)*side*.206,
      w*.66,h*.595,side===1?m1:m2,side===1?a:a+PI)
  }
  screen(-5.34,3.49,4.57,3.31,0,'#fff9ed',1,3)
  screen(5.32,3.85,4.08,2.87,0,teal,2,6)
  screen(-4.73,-3.06,4.72,3.24,Q,ink,3,0)
  screen(5.02,-3.29,4.83,3.36,0,'#ee8767',5,4)
  cat(b,0,-.34)
  artObject(b,-2.47,-4.56,0)
  artObject(b,7.67,1.57,1)
  artObject(b,-7.57,.19,1)
  galleryBench(b,-5.19,5.67)
  galleryBench(b,4.85,1.87)
  galleryBench(b,-7.15,-3.53,true)
  galleryBench(b,4.8,-5.47)
  galleryBench(b,.48,-6.18)
  for (const [x,z,s] of [[-8.85,-6.86,1.52],[8.93,-6.91,1.28],[8.74,6.86,1.53],
    [-9.04,6.85,1.31],[-3.18,2.43,.94],[3.27,-2.23,1.21],[-8.89,2.56,.9],[8.83,-2.57,1.19],[7.23,5.24,1.08]])
    b.plant(x,0,z,s,'#f8efd9')
}

// Sculptor's workshop --------------------------------------------------------
const chalk='#f8ecd4', clay='#d47650', shadowClay='#af523a', verdigris='#359486'
function turntable(b,x,z,r,h) {
  b.cyl(x,.085,z,r*.93,r,.17,steel,false,16)
  b.cyl(x,h*.49,z,r*.81,r*.88,h*.85,wood,false,16)
  for(let i=0;i<16;i++) {
    const a=i*PI/8
    b.box(x+r*.844*Math.sin(a),h*.48,z+r*.844*Math.cos(a),r*.27,h*.65,r*.075,i%2?oak:'#b87342',false,a)
  }
  b.cyl(x,h-.115,z,r,r,.12,steel,false,24)
  b.cyl(x,h-.04,z,r,r,.08,oak,false,24)
  b.solid(x,h/2,z,r*1.81,h,r*1.81,oak)
}

function bust(b,x,y,z,s,stone) {
  const hue=stone?chalk:clay, dark=stone?'#d5c3a6':shadowClay
  const block=(u,v,d,w,h,t,c,roll=0,r=0)=>b.box(x+s*u,y+s*v,z+s*d,s*w,s*h,s*t,c,false,0,0,roll,s*r)
  const orb=(u,v,d,w,h,t,c)=>b.ball(x+s*u,y+s*v,z+s*d,s*w,s*h,s*t,c)
  b.cyl(x,y+s*.14,z,s*.5,s*.72,s*.28,dark,false,12)
  b.cyl(x,y+s*.53,z,s*.98,s*.72,s*.55,hue,false,12)
  orb(0,.76,0,2.07,.65,1.1,hue)
  b.cyl(x,y+s*1.15,z,s*.49,s*.41,s*.78,hue,false,12)
  block(0,1.82,.03,1.24,1.37,1.12,hue,0,.23)
  block(0,1.53,.31,.95,.62,.65,hue,0,.12)
  for(const side of [-1,1]) {
    orb(.61*side,1.79,.01,.26,.45,.21,hue)
    block(.26*side,1.92,.62,.41,.11,.15,hue,side*.19,.035)
    orb(.27*side,1.83,.578,.217,.077,.095,dark)
    block(.36*side,1.679,.545,.306,.18,.14,hue,side*.17,.043)
    orb(.56*side,2.22,.13,.38,.69,.82,dark)
    for(let j=0;j<3;j++) orb(.48*side,2.38,.34-j*.35,.41,.44,.4,hue)
  }
  block(0,1.78,.67,.195,.407,.253,hue,0,.043)
  block(0,1.44,.65,.28,.054,.068,dark,-.036,.014)
  orb(0,2.44,.02,1.34,.61,1.18,dark)
  for(let j=-2;j<=2;j++) orb(.225*j,2.365+.1*Math.cos(j),.434,.372,.422,.453,hue)
  b.solid(x,y+.655*s,z,s*1.81,s*1.31,s*1.07,hue)
  b.solid(x,y+1.996*s,z+.053*s,s*1.34,s*1.462,s*1.275,hue)
}

function bird(b,x,z) {
  turntable(b,x,z,1.26,.76)
  for(const d of [-.35,.35]) {
    b.cyl(x+d,1.22,z,.084,.09,.95,red,false,8)
    b.ball(x+d,.836,z+.12,.48,.15,.61,red)
  }
  b.ball(x,1.91,z,1.89,1.85,1.82,ochre)
  b.ball(x,2.39,z+.14,1.64,1.52,1.54,ochre)
  for(const d of [-1,1]) {
    b.ball(x+d*.866,1.94,z-.03,.48,1.08,.85,'#fc842b')
    b.ball(x+d*.348,2.514,z+.808,.168,.229,.153,ink)
    b.ball(x+d*.36,2.566,z+.867,.06,.06,.054,bone)
    b.ball(x+d*.504,2.282,z+.698,.234,.143,.111,'#fd8940')
    b.ball(x+d*.24,3.104,z+.18,.322,.42,.288,red)
  }
  b.ball(x,3.136,z+.175,.34,.57,.31,red)
  b.cyl(x,2.295,z+.993,.029,.205,.436,red,false,6,Q)
  b.solid(x,1.956,z,1.787,2.392,1.603,ochre)
}

function rings(b,x,z) {
  turntable(b,x,z,1.19,.83)
  b.box(x,1.09,z,1.49,.52,1.3,steel,true,0,0,0,.046)
  b.ring(x,2.285,z,.845,.214,verdigris,0,.32)
  b.ring(x-.061,2.332,z,.814,.185,ochre,0,-.821)
  b.ring(x+.095,2.35,z,.75,.135,clay,-1.026)
  b.ball(x,2.35,z,.71,.71,.71,red)
  b.solid(x,2.343,z,1.773,1.991,1.447,verdigris)
}

function crate(b,x,y,z,s) {
  b.box(x,y+s*.5,z,s*.945,s*.964,s*.945,'#c18a58')
  for (const a of [0,Q,PI,-Q]) {
    const {box}=wall(b,x,y,z,a)
    box(0,s*.5,s*.482,s*.109,s*1.137,s*.024,'#deb07c',-.7854)
    for(const sign of [-1,1]) {
      box(sign*.438*s,s*.5,s*.486,.124*s,s,s*.028,'#dfa56b')
      box(0,(.5+.44*sign)*s,s*.49,.768*s,.12*s,s*.021,'#e4ad76')
    }
  }
  b.solid(x,y+s/2,z,s,s,s,'#c18a58')
}

function easel(b,x,z,a,study) {
  const {box,disk,panel}=wall(b,x,0,z,a)
  for (const sign of [-1,1]) {
    box(sign*.5,1.24,.06,.101,2.564,.12,wood,sign*.284)
    box(sign*.492,.04,-.25,.165,.08,.862,wood)
  }
  box(0,1.57,0,.16,3.14,.138,oak)
  panel(0,1.81,.197,1.715,1.99,.154,'#edc790')
  box(0,1.81,.28,1.557,1.833,.018,bone)
  box(0,2.72,.314,.29,.12,.055,steel)
  box(0,.839,.292,1.913,.14,.39,oak)
  box(-.52,.927,.401,.348,.036,.06,steel)
  for(let i=0;i<8;i++) box(0,1.21+.19*i,.293,1.45,.009,.005,'#e4ceb2')
  if(study===0) {
    disk(.01,1.96,.304,.436,shadowClay)
    disk(.083,2.024,.316,.348,clay)
    box(-.137,1.753,.326,.56,.446,.016,clay)
    box(-.44,1.844,.338,.166,.192,.016,clay,-.49)
    box(-.031,1.377,.326,.326,.41,.016,shadowClay)
    box(0,1.229,.339,.975,.154,.013,clay)
    box(-.292,1.937,.349,.161,.034,.013,wood,.163)
    box(-.332,1.678,.346,.182,.029,.013,wood,-.053)
  } else {
    let layer = .297
    for(const [u,v,c] of [[-.19,2.04,teal],[.2,1.87,red],[-.1,1.568,blue]]) {
      disk(u,v,layer+=.01,.337,c)
      disk(u,v,layer+=.01,.241,bone)
    }
    box(0,1.175,.343,.937,.139,.021,ink)
  }
  for (const d of [-1,1]) box(d*.559,2.494,.308,.203,.052,.018,brass,d*-.169)
  const turned=Math.abs(Math.sin(a))>.5
  b.solid(x,.422,z,turned ? .96 : 1.717,.844,turned ? 1.717 : .96,wood)
}

function tools(b,x,z,a) {
  const {box,disk}=wall(b,x,0,z,a)
  box(0,2.334,.067,3.877,1.872,.134,'#bf8757')
  for (const row of [1.56,3.1]) for(let i=0;i<8;i++)
    disk((i-3.5)*.427,row,.135,.025,wood)
  for(let j=0;j<8;j++) {
    const u=(j-3.5)*.427, h=.47+.085*(j%3)
    box(u,2.071,.177,.149,.428,.122,[ink,red,teal][j%3],0,.029)
    box(u,2.28,.189,.132,.079,.128,brass)
    box(u,2.218+h/2,.174,.071,h,.08,'#d4ded6')
    if(j%3===0) box(u,2.22+h,.176,.339,.145,.15,steel,0,.015)
    else box(u,2.214+h,.186,j%2 ? .167 : .11,.217,.086,'#d4ded6')
    box(u,2.35,.219,.201,.03,.05,wood)
  }
}

function shelf(b,x,z,a) {
  const {box}=wall(b,x,0,z,a)
  const s=Math.round(Math.sin(a)), c=Math.round(Math.cos(a))
  const X=(u,d)=>x+c*u+s*d, Z=(u,d)=>z-s*u+c*d
  box(0,1.77,-.436,4.17,3.38,.08,wood)
  for(const u of [-2,0,2]) {
    box(u,1.76,.002,.131,3.52,.933,oak)
    box(u,1.76,.46,.142,3.52,.049,wood)
  }
  for(let i=0;i<5;i++) box(0,.135+i*.84,0,4.166,.09,.944,oak)
  for(const u of [-1,1]) {
    for(let i=0;i<2;i++) {
      const p=(.555+i*.856)*u
      box(p,.488,0,.783,.624,.732,i?teal:'#dbad76')
      box(p,.744,0,.812,.109,.754,ink)
      box(p,.484,.38,.309,.163,.026,bone)
      box(p,.484,.4,.15,.044,.02,steel)
    }
    for(let i=0;i<6;i++) {
      const p=u*(.292+i*.143), h=.494+(i%3)*.079
      box(p,1.024+h/2,0,.124,h,.618,[red,bone,ink,brass,teal,clay][i])
      box(p,1.168,.318,.128,.033,.023,bone)
    }
    const p=u*1.513
    b.cyl(X(p,0),1.228,Z(p,0),.21,.283,.408,clay,false,10)
    b.cyl(X(p,0),1.514,Z(p,0),.098,.212,.169,clay,false,10)
    b.cyl(X(p,0),1.626,Z(p,0),.124,.103,.077,shadowClay,false,10)
    for(let j=0;j<3;j++) {
      const u2=u*(.43+.554*j)
      b.ball(X(u2,0),2.091,Z(u2,0),.44,.472,.437,[ochre,bone,red][j])
      b.cyl(X(u2,0),2.357,Z(u2,0),.074,.114,.125,brass,false,8)
    }
    if(u===-1) {
      b.ring(X(-1,0),3.028,Z(-1,0),.26,.085,chalk,0,a)
      for(const i of [-.46,-1.536]) box(i,2.909,0,.331,.42,.361,clay,.21)
    } else {
      for(const i of [.531,1.422]) box(i,3.028,0,.78,.643,.754,'#deb07c')
    }
  }
  b.solid(x,1.76,z,c ? 4.166 : .944,3.52,c ? .944 : 4.166,oak)
}

function bench(b,x,z,a=0) {
  const {box,panel}=wall(b,x,0,z,a)
  const c=Math.round(Math.cos(a)),s=Math.round(Math.sin(a))
  const X=(u,d)=>x+c*u+s*d, Z=(u,d)=>z-s*u+c*d
  // Low shapes fit under the top. Keep the legs individually solid.
  for(const side of [-1,1]) {
    for(const dir of [-1,1]) panel(1.384*side,.478,dir*.461,.178,.956,.173,wood)
    box(1.384*side,.274,0,.153,.157,1.128,oak)
  }
  panel(0,1.002,0,3.46,.165,1.381,oak)
  for(let i=0;i<4;i++) box(0,1.085,(i-1.5)*.324,3.428,.012,.307,i%2?'#e7b26f':'#dfab6d')
  box(-1.347,1.153,0,.735,.119,.836,steel)
  b.ball(X(-1.3,0),1.446,Z(-1.3,0),.674,.582,.688,clay)
  b.ball(X(-1.243,0),1.742,Z(-1.243,0),.528,.398,.442,clay)
  b.solid(X(-1.3,0),1.487,Z(-1.3,0),.634,.821,.634,clay)
  box(-.19,1.097,.12,1.19,.016,.874,chalk)
  box(-.185,1.107,.031,.79,.012,.318,'#e7d2b8')
  box(.053,1.134,.334,.531,.069,.077,red)
  b.cyl(X(1.244,-.262),1.35,Z(1.244,-.262),.243,.197,.53,teal,false,14)
  b.cyl(X(1.244,-.262),1.618,Z(1.244,-.262),.254,.254,.08,brass,false,14)
  b.cyl(X(1.244,-.262),1.664,Z(1.244,-.262),.225,.225,.019,steel,false,14)
  for (let j=-2;j<=2;j++) {
    const u=1.244+j*.081, v=1.764+(j%2)*.073
    box(u,v,-.262,.047,.683,.051,wood,-j*.158)
    box(u+j*.056,v+.336,-.262,.088,.158,.089,[chalk,brass,red,clay,teal][j+2],-j*.158)
  }
  b.solid(X(1.244,-.262),1.376,Z(1.244,-.262),.443,.581,.443,teal)
  for(let j=0;j<3;j++) {
    const u=.746+.265*j
    b.cyl(X(u,.332),1.256,Z(u,.332),.119,.119,.329,[red,blue,ochre][j],false,12)
    b.cyl(X(u,.332),1.421,Z(u,.332),.123,.123,.042,steel,false,12)
  }
}

function stool(b,x,z) {
  for(const u of [-.2,.2]) for(const d of [-.2,.2]) b.cyl(x+u,.318,z+d,.048,.048,.636,wood,false,8)
  b.ring(x,.29,z,.278,.032,brass,Q)
  b.cyl(x,.653,z,.392,.387,.122,oak)
  b.cyl(x,.728,z,.328,.328,.045,clay)
  b.solid(x,.375,z,.648,.75,.648,clay)
}

export function studio(b) {
  b.shell('#d9a277','#efe0c5','#f1dbbb','#f3e5cf','#e2c8a5','#f7edd8')
  const tile = ['#c47656','#bf7254','#c37a5d','#c47657','#c67c5c']
  for(let i=0;i<14;i++) for(let j=0;j<12;j++)
    b.box(-10+(i+.5)*20/14,-.009,-8+(j+.5)*16/12,20/14-.018,.024,16/12-.018,tile[(i+3*j+j*i)%5])
  for(const [x,z,a,len] of [[0,-8,0,20],[0,8,PI,20],[-10,0,Q,16],[10,0,-Q,16]]) {
    const {box}=wall(b,x,0,z,a)
    box(0,.731,.031,len,1.462,.062,'#358985')
    for(let i=0;i<len;i++) box(i+.5-len/2,.731,.065,.032,1.462,.014,teal)
    box(0,.093,.069,len,.186,.115,steel)
    box(0,1.44,.075,len,.138,.14,oak)
    box(0,4.653,.115,len,.29,.23,wood)
  }
  for(const x of [-8,-4,0,4,8]) {
    b.box(x,4.732,0,.177,.38,16,wood)
    for(const side of [-1,1]) {
      b.box(x,2.429,7.864*side,.225,4.858,.243,oak)
      b.box(x,4.055,7.334*side,.176,1.59,.205,wood,false,0,-side*.81)
    }
  }
  for(const z of [-4,0,4]) {
    b.box(0,4.845,z,20,.273,.172,wood)
    for(const x of [-6,0,6]) {
      b.cyl(x,4.603,z,.032,.032,.584,steel,false,10)
      b.cyl(x,4.334,z,.134,.142,.194,steel,false,10)
      b.cyl(x,4.149,z,.17,.483,.25,teal,false,16)
      b.cyl(x,4.021,z,.446,.446,.042,'!#ffedc2',false,16)
    }
  }
  windowBay(b,-2,-8,0,3.56,true)
  windowBay(b,2,-8,0,3.56,true)
  windowBay(b,-10,-4.81,Q,4.78,true)
  windowBay(b,-10,4.73,Q,4.91,true)
  windowBay(b,10,4.33,-Q,5.21,true)
  windowBay(b,10,-4.26,-Q,5.34,true)
  const doors=wall(b,0,0,8,PI)
  for(const u of [-1.14,1.14]) {
    doors.box(u,1.861,.079,2.261,3.722,.157,teal)
    for(let i=-3;i<=3;i++) doors.box(u+.304*i,1.861,.168,.286,3.641,.062,verdigris)
    for(const v of [.341,3.282]) doors.box(u,v,.217,2.245,.214,.073,wood)
    doors.box(u,1.81,.219,.206,3.663,.082,wood,u*.52)
    doors.box(u*.221,1.273,.304,.072,.492,.121,steel)
  }
  doors.box(0,3.962,.133,5.13,.167,.267,steel)
  doors.word('S T U D I O',0,4.282,.031,2.79,.361,wood)
  tools(b,-5.92,-8,0)
  tools(b,10,0,-Q)
  shelf(b,6.13,-7.437,0)
  shelf(b,-9.461,.105,Q)
  shelf(b,-6.135,7.449,PI)
  bench(b,-5.92,-7.136)
  bench(b,9.176,0,-Q)
  bench(b,-5.747,3.383)
  bench(b,5.197,-2.464,Q)
  stool(b,-5.113,4.872)
  stool(b,3.745,-2.86)
  stool(b,-6.332,-5.772)
  stool(b,7.562,.059)

  turntable(b,-.442,-.449,1.454,.779)
  bust(b,-.442,.779,-.449,1.154,true)
  rings(b,-5.391,-2.462)
  bird(b,5.76,3.763)
  turntable(b,2.491,-5.592,.878,.92)
  bust(b,2.491,.92,-5.592,.662,false)
  turntable(b,-2.91,5.384,.834,.93)
  bust(b,-2.91,.93,5.384,.591,false)
  easel(b,2.693,2.018,0,0)
  easel(b,-3.161,-.428,Q,1)
  easel(b,-1.29,-5.454,0,0)
  for(const [x,z,size,stack] of [[-7.972,-5.64,1.273,true],[-7.945,-4.372,1.175,false],
    [-8.48,4.568,1.291,false],[-3.031,2.776,1.143,false],[7.652,-3.776,1.413,true],
    [7.755,-2.446,1.126,false],[4.336,6.623,1.324,true],[5.621,6.71,1.146,false],
    [-2.961,-6.785,1.4,false],[-2.147,-3.274,.873,false]]) {
    crate(b,x,0,z,size)
    if(stack) crate(b,x,size,z,size*.83)
  }
  for (const [x,z,s] of [[-8.998,6.894,1.399],[8.825,6.746,1.5],[8.972,-6.931,1.278],
    [8.63,3.613,1.127],[-8.936,2.854,1.27],[-4.938,.968,1.31]])
    b.plant(x,0,z,s,'#efb457')
}
