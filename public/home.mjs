// Modular furniture is drawn facing +Z. A station can be placed on any wall.
// Keep axis-aligned boxes in world axes so their collision bounds match.
const PI = Math.PI
const white = '#FFF4DC', oak = '#CE8451', honey = '#EDB671', walnut = '#834D39'
const coral = '#F66446', mango = '#FFBE35', petrol = '#176B77', blue = '#459AD1'
const teal = '#2FB7AC', ink = '#25384A', pale = '#BCE4CB', pink = '#FFAD9B'
const swatches = [coral, mango, petrol, white, blue, teal, pink, pale]

function station(b, x, z, turn = 0) {
  const yaw = turn * PI / 2, c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw))
  const point = (u, y, v) => [x + u * c + v * s, y, z + v * c - u * s]
  const size = (w, h, d) => s ? [d,h,w] : [w,h,d]
  function box(u,y,v,w,h,d,color,solid=false,r=0,ry=0,rx=0,rz=0) {
    if (ry || rx || rz) b.box(...point(u,y,v),w,h,d,color,solid,yaw+ry,rx,rz,r)
    else b.box(...point(u,y,v),...size(w,h,d),color,solid,0,0,0,r)
  }
  const solid = (u,y,v,w,h,d,color) => b.solid(...point(u,y,v),...size(w,h,d),color)
  const ball = (u,y,v,w,h,d,color,s=false) => b.ball(...point(u,y,v),...size(w,h,d),color,s)
  const cyl = (u,y,v,rt,rb,h,color,solid=false,n=24) => b.cyl(...point(u,y,v),rt,rb,h,color,solid,n)
  const ring = (u,y,v,r,tube,color) => b.ring(...point(u,y,v),r,tube,color,0,yaw)
  const label = (text,u,y,v,w,h,fg,bg) => b.label(text,...point(u,y,v),w,h,fg,bg,yaw)
  return { box, solid, ball, cyl, ring, label, point }
}

function trim(b, base, crown) {
  for (const [y,h,color] of [[.105,.21,base], [4.88,.24,crown]]) {
    for (const sign of [-1,1]) {
      b.box(0,y,sign*7.96,20,h,.08,color)
      b.box(sign*9.96,y,0,.08,h,16,color)
    }
  }
}

// A layered view beyond the glass. Drawn as shallow relief so players
// can't see through the shell or reach any of the scenery behind it.
function windowView(g, y, w, h, curtains = false) {
  const {box,ball} = g
  box(0,y,.033,w,h,.045,'!#A1DEF6')
  box(0,y-h*.24,.063,w,h*.52,.02,'!#CEEDFE')
  for (const side of [-1,1]) {
    for (const [u,v,d] of [[0,0,.29],[.14,.06,.26],[-.11,.07,.2]]) {
      ball(w*(side*.27+u*.45), y+h*(.25+v), .09, w*d*.65,h*.1,.015,'!#F9FDF9')
    }
  }
  const trees = ['!#96D890', '!#7DC895', '!#5BBE97', '!#8CD482']
  for (let i=0; i<10; i++) {
    const x = w*(-.402+i*.089), height = (1+Math.cos(i*1.53))*.082+.18
    ball(x,y-h*(.5-height*.57),.11+i*.003,w*.176,h*height*1.14,.013,trees[i%4])
  }
  box(0,y-h*.43,.15,w,h*.17,.02,'!#ABDF9B')
  for (const sign of [-1,1]) {
    box(w*.5*sign,y,.16,.16,h+.19,.25,white)
    box(0,y+h*.5*sign,.16,w+.16,.17,.25,white)
  }
  for (const f of [-.25,0,.25]) box(w*f,y,.158,.083,h,.13,white)
  box(0,y+h*.13,.158,w,.088,.13,white)
  box(0,y-h*.5-.07,.21,w+.39,.14,.42,white,true,.025)
  g.solid(0,y,.141,w+.16,h+.16,.282,white)
  if (curtains) {
    box(0,y+h*.5+.23,.37,w+1.06,.083,.08,walnut)
    for (const side of [-1,1]) g.solid(side*(w*.5-.21),y-.077,.351,1.131,h+.55,.248,'#FFBE59')
    for (const side of [-1,1]) for (let i=0; i<5; i++) {
      const u=side*(w*.5+.23-i*.22)
      box(u,y-.077,.34+.045*(i%2),.26,h+.55,.18,i%2 ? '#FFD680' : '#FFBE59',false,.046)
      box(u,y+h*.5+.20,.35,.109,.19,.09,white)
    }
  }
}

function door(g, frame, color, industrial=false) {
  const {box,ball} = g
  g.solid(0,1.68,.089,2.27,3.36,.178,color)
  box(0,1.68,.042,2.27,3.36,.075,frame)
  box(0,1.588,.092,1.94,3.176,.07,color)
  if (industrial) {
    box(0,2.29,.14,1.47,1.03,.08,ink)
    box(0,2.29,.19,1.33,.89,.035,'!#B4E2EC')
    box(0,.58,.138,1.6,.59,.05,'#7E96A4')
    for (let i=0;i<5;i++) box(0,.41+i*.08,.175,1.42,.025,.03,ink)
  } else {
    for (const [y,h] of [[2.15,1.58],[.69,.84]]) {
      box(0,y,.137,1.5,h,.029,frame)
      box(0,y,.16,1.39,h-.11,.029,color)
    }
  }
  ball(.72,1.37,.212,.19,.19,.17,industrial?ink:mango)
}

function art(g, u, y, w, h, base, sun, hill, frame = oak) {
  const {box,ball} = g
  g.solid(u,y,.119,w,h,.238,frame)
  box(u,y,.066,w,h,.12,frame)
  box(u,y,.133,w-.11,h-.11,.03,white)
  box(u,y,.159,w*.84,h*.84,.025,base)
  ball(u+w*.15,y+h*.185,.191,h*.31,h*.31,.045,sun)
  ball(u-w*.19,y-h*.198,.205,w*.46,h*.432,.04,hill)
  ball(u+w*.14,y-h*.264,.223,w*.56,h*.304,.03,petrol)
  box(u,y-h*.465,.245,w-.105,.09*h,.035,white)
  box(u,y-h*.483,.266,w,h*.034,.04,frame)
}

function books(g, u, y, v, n, offset=0) {
  for (let i=0; i<n; i++) {
    const index = offset+i, h = .37+.045*(index*7%5)
    g.box(u+i*.136,y+h*.5,v,.131,h,.36,swatches[index%8])
    if (i%2===0) g.box(u+i*.136,y+h*.72,v+.181,.129,.029,.013,white)
  }
}

function vase(g, u, y, v, scale, color) {
  g.ball(u,y+.265*scale,v,.56*scale,.55*scale,.56*scale,color)
  g.cyl(u,y+.5*scale,v,.13*scale,.19*scale,.26*scale,color)
  g.cyl(u,y+.64*scale,v,.16*scale,.16*scale,.06*scale,color)
  g.cyl(u,y+.672*scale,v,.119*scale,.119*scale,.01*scale,walnut)
  g.solid(u,y+.31*scale,v,.46*scale,.62*scale,.46*scale,color)
}

function drawers(g, u,y,v,w,h,d,n, color, handle, solid=true) {
  const step = h/n
  g.box(u,y,v,w,h,d,handle,solid)
  for (let i=0; i<n; i++) {
    const cy = y-h*.5+step*(i+.5)
    g.box(u,cy,v+d*.5,w-.035,step-.025,.081,color)
    g.box(u,cy+step*.16,v+d*.5+.068,w*.33,.049,.067,handle)
  }
}

function bookcase(g, columns, levels, finish, backing) {
  const {box,ball,solid} = g
  const dx=1.27, dy=.79, w=columns*dx+.09, h=levels*dy+.12
  box(0,h*.5,-.38,w,h,.09,backing)
  for(let r=0; r<=levels; r++) box(0,.06+r*dy,0,w,.12,.83,finish)
  for(let c=0; c<=columns; c++) box(dx*(c-columns*.5),h*.5,0,.1,h,.83,finish)
  for(let r=0; r<levels; r++) for(let c=0; c<columns; c++) {
    const u=dx*(c+.5-columns*.5), y=.12+r*dy
    const n=r*7+c*3
    if (n%5===0) {
      box(u,y+.252,.035,1.01,.498,.696,swatches[n%8],false,.035)
      box(u,y+.49,.035,1.06,.083,.735,swatches[n%8])
      box(u,y+.31,.384,.29,.078,.018,walnut)
    } else if (n%5===1) {
      ball(u-.12,y+.29,.051,.58,.58,.58,mango)
      box(u+.33,y+.188,.09,.38,.38,.38,teal)
    } else if (n%5===3) {
      for (let i=0;i<3;i++) box(u-.13,y+.067+i*.134,.102,.63,.13,.47,swatches[(i+n)%8])
    } else books(g,u-.49,y,.148,5+n%4,n)
  }
  solid(0,h*.5,0,w,h,.83,finish)
  return h
}

function couch(g, seats, color, dark, chaise=false) {
  const {box,solid}=g
  const step=1.47, w=seats*step+.68
  for (const x of [-1,1]) for(const z of [-1,1])
    box(x*(w*.5-.28),.145,z*.61,.185,.29,.185,walnut)
  box(0,.417,0,w,.43,1.79,dark,false,.105)
  box(0,1.02,-.66,w,1.23,.475,dark,false,.139)
  solid(0,.325,0,w,.65,1.79,dark)
  solid(0,1.135,-.66,w,.99,.475,dark)
  for (const sign of [-1,1]) box(sign*(w*.5-.17),.88,.11,.391,.72,1.61,color,true,.133)
  for (let j=0; j<seats; j++) {
    const x=(j+.5-seats*.5)*step, long=chaise&&j===0
    box(x,.716,long ? .83 : .281,step-.017,.32,long ? 2.47 : 1.37,color,true,.116)
    box(x,1.21,-.322,step-.006,.951,.431,color,true,.136)
    if (long) {
      box(x,.415,1.404,step,.45,1.25,dark,true,.086)
      box(x,.15,1.873,1.218,.291,.18,walnut)
    }
    if (j===0 || j===seats-1) {
      const side=j===0?-1:1
      box(x+side*.198,1.21,.08,.73,.751,.268,j===0?mango:coral,false,.092,0,-.18,side*.26)
      solid(x+side*.198,1.21,.08,.69,.661,.268,j===0?mango:coral)
      box(x+side*.198,1.21,.219,.26,.26,.026,white,false,0,0,-.18,side*.26+PI*.25)
    }
  }
}

function floorLamp(b,x,z) {
  b.cyl(x,.062,z,.34,.39,.124,walnut,true)
  b.cyl(x,1.14,z,.045,.067,2.22,oak,true)
  b.cyl(x,2.33,z,.362,.65,.65,'!#FFE9A5',true)
  b.cyl(x,2.022,z,.65,.65,.059,mango)
  b.ball(x,2.67,z,.135,.126,.135,walnut)
}

function kitchen(b) {
  const g=station(b,5.77,-7.33)
  const {box, cyl}=g
  // Mint ceramic splashback and shaker cabinets
  box(.81,1.97,-.627,6.38,1.52,.052,pale)
  for(let i=0;i<12;i++) box(-2.18+i*.532,1.97,-.594,.018,1.49,.022,white)
  for(let i=0;i<5;i++) box(.81,1.35+i*.32,-.593,6.38,.017,.022,white)
  box(.81,.613,0,6.38,1.22,1.28,petrol,true)
  box(.81,1.276,0,6.48,.135,1.36,white,true,.032)
  for(let i=0;i<5;i++) {
    const u=-1.715+1.265*i
    if (i===2) {
      box(u,.688,.65,1.24,1.115,.089,ink)
      box(u,.569,.70,.962,.552,.03,'#46647B')
      box(u,.914,.744,1.053,.072,.113,white)
      for(const x of [-.38,0,.38]) g.ball(u+x,1.09,.711,.132,.132,.084,white)
      box(u,1.355,0,1.195,.047,.888,ink)
      for(const x of [-.289,.289]) cyl(u+x,1.39,.032,.231,.231,.055,'#506070')
      box(u,3.455,-.355,.791,1.107,.544,'#ABCCC9',true)
      box(u,2.854,-.134,1.36,.224,1.029,'#ABCCC9',true,.04)
      box(u,2.732,-.02,1.164,.041,.691,'!#FFFCE6')
      cyl(u-.27,1.592,.032,.286,.26,.333,coral,true)
      cyl(u-.27,1.772,.032,.189,.303,.089,white)
      cyl(u-.27,1.854,.032,.084,.059,.089,walnut)
    } else {
      drawers(g,u,.667,.588,1.265,1.061,.135,i%2===0 ? 3 : 1,teal,petrol,false)
      box(u,3.243,-.285,1.224,1.53,.728,honey,true)
      box(u,3.243,.111,1.169,1.463,.087,white)
      box(u,2.678,.181,.409,.067,.06,oak)
    }
  }
  for(let i=0;i<3;i++) {
    const h=.41+.115*i, x=-2.063+i*.395
    cyl(x,1.348+h/2,-.163,.178,.178,h,[pink,white,mango][i],true)
    cyl(x,1.377+h,-.163,.184,.184,.084,oak)
  }
  // Retro refrigerator with notes and two bar handles
  box(-3.185,1.757,-.007,1.512,3.513,1.36,petrol,true,.124)
  for(const [y,h] of [[1.15,2.235],[2.925,1.233]]) {
    box(-3.185,y,.658,1.494,h,.382,'#97DCCD',true,.112)
    box(-2.631,y===1.15?1.751:2.876,.906,.079,.679,.133,white,false,.029)
  }
  box(-3.376,1.762,.86,.466,.567,.028,white,false,0,0,0,-.148)
  g.ball(-3.402,2.002,.906,.123,.123,.069,coral)
  for (const i of [-1,0,1]) box(-3.372,1.739+i*.089,.89,.29,.019,.011,petrol,false,0,0,0,-.148)
  b.plant(8.83,1.347,-7.21,.432,'#FFBB52')
  const island=station(b,5.572,-3.254)
  island.box(0,.643,0,4.269,1.286,1.334,oak,true)
  for(let i=0;i<21;i++) island.box((i-10)*.203,.648,.68,.164,1.267,.064,honey)
  island.box(0,1.348,0,4.545,.168,1.607,white,true,.047)
  island.cyl(-.94,1.563,-.061,.53,.262,.266,coral,true)
  for(const [u,v,c] of [[-.66,-.058,mango],[-1.11,-.198,'#99C441'],[-1.081,.125,coral],[-.925,-.033,mango]]) {
    const y=u===-.925 ? 1.912 : 1.729
    island.ball(u,y,v,.365,.369,.365,c)
    island.cyl(u,y+.189,v,.022,.019,.103,walnut)
  }
  island.solid(-.94,1.834,-.061,.762,.339,.679,mango)
  island.box(1.305,1.487,.073,.783,.114,.581,honey)
  island.cyl(1.316,1.703,.082,.171,.124,.331,teal,true)
  island.ring(1.471,1.716,.082,.111,.027,teal)
  for (const x of [-1.28,1.28]) {
    island.cyl(x,.515,1.327,.096,.123,.997,walnut,true)
    island.cyl(x,.078,1.327,.287,.395,.154,walnut,true)
    island.cyl(x,1.003,1.327,.412,.408,.162,mango,true)
    island.cyl(x,4.43,0,.023,.023,1.139,ink)
    island.cyl(x,3.765,0,.12,.591,.459,coral,true)
    island.cyl(x,3.524,0,.582,.582,.035,'!#FFF6CD')
    island.ball(x,3.528,0,.279,.281,.279,'!#FFF6CD')
  }
}

function mediaWall(b) {
  const g=station(b,-9.947,-.372,1)
  const {box,ball}=g
  for(let i=0;i<24;i++) box((i-11.5)*.267,2.416,.043,.248,4.774,.084,i%3===0 ? honey : '#E9AB6D')
  box(0,.537,.518,5.892,.914,.918,oak,true,.046)
  box(0,1.018,.518,6.007,.092,.968,white,true)
  for (const u of [-2.15,-.719,.719,2.15]) drawers(g,u,.56,.948,1.422,.735,.116,1,white,oak,false)
  box(0,2.622,.206,4.52,2.471,.182,ink,true,.055)
  box(0,2.628,.307,4.338,2.286,.036,'#354961')
  box(0,2.671,.333,3.995,.036,.011,'#5B7694')
  for (const [x,y,w,h,c] of [[-1.153,3.109,1.31,.202,'#6683A5'],[-1.433,2.928,.753,.056,pale]]) {
    box(x,y,.336,w,h,.014,c)
  }
  for(let i=0;i<4;i++) {
    const x=-1.438+i*.967
    box(x,2.113,.354,.881,.627,.034,[teal,coral,mango,blue][i],false,.015)
    ball(x,2.113,.379,.323,.323,.015,white)
  }
  vase(g,2.5,1.075,.587,.986,coral)
  b.plant(-9.348,1.074,2.106,.483,petrol)
}

export function home(b) {
  b.shell('#D59A64','#FFEAC6','#95D8C7','#FFF1D7','#FFE5BF','#FFF3D8')
  trim(b,white,white)
  // Plank floor and woven rug
  for(let row=0;row<25;row++) {
    const z=(row-12)*.64
    const colors=['#EFBE83','#F1C48D','#F9CD95','#F2C389','#F3C58B']
    b.box(0,.002,z,20,.011,.628,colors[(row*3)%5])
    for(let i=0;i<4;i++) b.box(-9.67+(row%3)*1.387+i*5,.009,z,.016,.006,.635,'#D99F6A')
  }
  const rug=station(b,-2.684,-.154)
  rug.box(0,.024,0,7.48,.031,5.446,coral)
  rug.box(0,.043,0,7.128,.014,5.151,'#FFF0C7')
  for (const side of [-1,1]) {
    rug.box(0,.058,side*2.312,6.709,.015,.074,mango)
    for(let i=0;i<10;i++) {
      rug.box((i-4.5)*.68,.071,side*1.955,.289,.013,.289,i%2 ? coral : mango,false,0,PI/4)
    }
    for(let i=0; i<26;i++) rug.box(side*3.828,.019,(i-12.5)*.197,.203,.019,.079,white)
  }
  windowView(station(b,-3.019,-8),2.682,5.997,3.094,true)
  windowView(station(b,10,-2.489,-1),2.779,5.442,2.88)
  const shelf=station(b,-8.327,-7.398)
  bookcase(shelf,2,4,honey,walnut)
  vase(shelf,.691,3.288,0,.951,teal)
  b.plant(-8.833,3.289,-7.412,.57,coral)
  b.plant(-.183,.015,-6.854,1.626,coral)
  b.plant(-9.019,.015,-5.311,1.154,white)
  b.plant(-8.984,.015,6.889,1.37,mango)
  floorLamp(b,-6.32,-2.983)
  couch(station(b,-2.587,-2.665),3,teal,petrol,true)
  const table=station(b,-1.935,.644)
  for (const x of [-1,1]) for (const z of [-1,1]) table.box(x*.984,.415,z*.486,.141,.827,.141,walnut,true)
  table.box(0,.86,0,2.465,.163,1.451,honey,true,.073)
  table.box(-.554,.99,.085,.759,.103,.474,coral)
  table.box(-.54,1.069,.085,.708,.063,.462,teal,false,0,.137)
  table.cyl(.656,1.141,-.118,.185,.153,.399,white,true)
  table.cyl(.656,1.342,-.118,.153,.153,.01,walnut)
  table.ring(.833,1.137,-.118,.119,.029,white)
  mediaWall(b)
  kitchen(b)

  // Reading corner, open shelving separates the kitchen from the play area.
  const divider=station(b,6.006,1.418)
  const h=bookcase(divider,3,3,honey,oak)
  b.plant(7.31,h,1.368,.764,teal)
  vase(divider,-1.264,h,0,1.149,coral)
  b.cyl(5.73,.031,4.964,2.491,2.491,.047,'#F0896A',false,48)
  b.cyl(5.73,.061,4.964,2.313,2.313,.019,'#FFD78B',false,48)
  couch(station(b,7.793,4.872,-1),1,coral,'#C74242')
  floorLamp(b,8.901,6.694)
  b.cyl(5.248,.394,5.214,.702,.739,.711,petrol,true)
  b.cyl(5.248,.751,5.214,.743,.726,.135,teal,true)
  const wall=station(b,10,4.26,-1)
  art(wall,-1.453,2.883,2.348,2.354,pink,mango,teal,walnut)
  art(wall,1.157,2.883,2.348,2.354,pale,coral,blue,walnut)
  door(station(b,-10,5.045,1),white,teal)
  door(station(b,0,8,2),white,petrol)
  const front=station(b,-4.617,8,2)
  art(front,0,2.828,3.219,2.227,'#91DDEF',mango,teal)
  const low=station(b,-4.617,7.382,2)
  bookcase(low,4,1,honey,oak)
  vase(low,-1.8,.918,0,1.192,mango)
  b.plant(-5.889,.918,7.382,.693,coral)
  couch(station(b,-5.275,4.311,2),2,'#F4A53B','#DD7839')
  const toys=station(b,2.721,3.876)
  for(const [x,y,z,c] of [[0,.331,0,teal],[.724,.331,-.118,coral],[.386,.976,-.071,mango]]) {
    toys.box(x,y,z,.65,.65,.65,c,true,.033)
    toys.ball(x,y,z+.325,.33,.33,.016,white)
  }
  b.ball(2.314,.389,4.515,.746,.746,.746,coral,true)
  for(const [x,z] of [[-3.964,-.01],[-3.964,5.59],[5.901,4.687]]) {
    b.cyl(x,4.864,z,.61,.61,.234,oak)
    b.cyl(x,4.734,z,.598,.571,.063,'!#FFF7DD')
  }
}

const metal='#74869A', silver='#D4E2EB', navy='#30455B', tire='#202B39'
const cobalt='#2163AB', orange='#FF5A24', safety='#FFC327', red='#E63935'

function coupe(b,x,z) {
  const {box,solid,ball,label}=station(b,x,z)
  // Orange grand-tourer on the inspection bay, facing +Z.
  box(0,.607,0,2.702,.436,5.352,tire,false,.112)
  box(0,.856,0,2.813,.721,5.466,orange,false,.205)
  box(0,1.132,.019,2.718,.369,5.192,orange,false,.129)
  solid(0,.695,0,2.802,1.272,5.43,orange)
  box(0,1.449,-.314,2.359,.784,2.792,navy,false,.186)
  box(0,1.647,-.247,2.116,.658,2.426,'#384F69',false,.15)
  box(0,1.973,-.29,2.213,.185,2.187,orange,false,.089)
  box(0,1.624,.982,2.111,.824,.146,'#4B647F',false,0,0,-.701)
  box(0,1.618,-1.526,2.094,.776,.123,'#4B647F',false,0,0,.704)
  solid(0,1.692,-.287,2.317,.74,2.741,navy)
  for(const side of [-1,1]) {
    // Slanted pillars, tinted side windows, stripes and race livery
    box(side*1.042,1.64,.988,.121,.826,.141,orange,false,0,0,-.696)
    box(side*1.042,1.638,-1.532,.11,.798,.136,orange,false,0,0,.693)
    box(side*1.168,1.552,-.644,.053,.565,.111,orange)
    box(side*1.411,.697,0,.023,.136,4.822,white)
    box(side*1.415,1.122,-.517,.058,.058,.268,ink)
    box(side*1.372,1.397,.844,.311,.131,.311,orange,false,.056)
    box(side*.238,1.321,1.963,.313,.018,1.273,white)
    box(side*.238,2.064,-.282,.313,.011,2.04,white)
    box(side*.238,1.323,-2.141,.313,.011,.788,white)
    box(side*.238,1.155,2.695,.313,.281,.028,white,false,0,0,-.369)
    box(side*1.004,1.017,2.702,.569,.202,.113,tire,false,.045)
    box(side*1.004,1.023,2.759,.493,.133,.069,'!#FFF8BE',false,.031)
    box(side*.972,.963,-2.712,.685,.197,.12,'!#D5302B',false,.054)
    box(side*.91,1.424,-2.429,.103,.264,.123,tire)
    for(const end of [-1,1]) {
      const zz=z+end*1.766
      b.cyl(x+side*1.285,.559,zz,.561,.561,.424,tire,false,36,0,0,PI/2)
      b.cyl(x+side*1.497,.559,zz,.391,.391,.041,silver,false,24,0,0,PI/2)
      b.cyl(x+side*1.522,.559,zz,.316,.316,.018,navy,false,24,0,0,PI/2)
      b.cyl(x+side*1.56,.559,zz,.123,.123,.084,safety,false,16,0,0,PI/2)
      for(let i=0;i<5;i++) b.box(x+side*1.546,.559,zz,.034,.69,.061,silver,false,0,PI*i/5)
      b.solid(x+side*1.332,.56,zz,.437,1.12,1.122,tire)
    }
  }
  box(0,1.596,-2.441,2.941,.14,.421,ink,true,.037)
  box(0,.679,2.704,2.223,.343,.126,tire,false,.06)
  for(let i=0;i<3;i++) box(0,.584+i*.093,2.772,2.081,.022,.015,metal)
  box(0,.469,2.696,2.63,.112,.197,navy)
  label('07',0,.674,2.795,.677,.252,'#192F44','#FFE66A')
  ball(0,1.012,2.747,.185,.163,.033,silver)
}

function drum(b,x,y,z,c) {
  b.cyl(x,y+.683,z,.539,.539,1.364,c,true)
  for(const h of [.04,.361,1.018,1.346]) b.cyl(x,y+h,z,.562,.562,.071,ink)
  b.cyl(x,y+.693,z,.546,.546,.467,white)
  b.cyl(x,y+1.389,z,.516,.516,.033,c)
  b.cyl(x+.274,y+1.421,z-.178,.076,.076,.066,silver)
}

function tyres(b,x,z,count) {
  for(let i=0; i<count;i++) {
    const y=.227+i*.453
    b.cyl(x,y,z,.587,.587,.438,tire)
    b.cyl(x,y+.211,z,.526,.526,.046,navy)
    b.cyl(x,y+.238,z,.321,.321,.021,'#121B25')
    for(const t of [-1,0,1]) b.cyl(x,y+t*.133,z,.604,.604,.086,ink)
  }
  b.solid(x,.227*count,z,1.194,.454*count,1.194,tire)
}

function toolbox(g, body) {
  for(const side of [-1,1]) g.ball(.664*side,.119,0,.227,.238,.31,tire)
  drawers(g,0,.812,0,1.787,1.227,.919,5,body,ink)
  g.box(0,1.453,0,1.89,.104,1.057,silver,true)
  for(let i=0;i<5;i++) g.box(0,.353+.246*i,.561,1.431,.037,.05,silver)
  g.box(0,.124,0,1.58,.249,.735,tire,true)
}

function workbench(g) {
  const {box, ring, ball}=g
  box(0,1.241,0,5.441,.201,1.339,honey,true)
  for(const side of [-1,1]) {
    box(side*2.492,.583,0,.251,1.166,1.145,cobalt,true)
    drawers(g,side*1.674,.61,0,1.338,1.166,1.017,3,cobalt,ink)
  }
  box(0,2.705,-.482,5.363,2.724,.146,ink,true)
  box(0,2.705,-.388,5.244,2.57,.081,metal)
  for(let j=0;j<11;j++) for(let i=0;i<25;i++) {
    box((i-12)*.206,1.605+j*.218,-.344,.045,.045,.026,navy)
  }
  for(let i=0;i<6;i++) {
    const x=-2.179+i*.353, y=3.452-i*.114
    ring(x,y,-.239,.103,.036,silver)
    box(x,y-.396,-.248,.097,.577,.091,silver)
    ball(x,y-.697,-.236,.19,.194,.081,white)
    ball(x,y-.697,-.184,.092,.088,.02,metal)
  }
  for(let i=0;i<4;i++) {
    const x=.141+i*.287
    box(x,3.013,-.244,.05,.932,.048,silver)
    box(x,2.504,-.244,.14,.476,.15,i%2?orange:safety)
  }
  box(.576,2.741,-.127,1.334,.071,.22,navy)
  for(let i=0;i<2;i++) {
    const x=1.604+i*.618, y=3.648-i*.447
    box(x,y-.526,-.186,.147,1.103,.159,honey)
    box(x,y,-.217,.521,.211,.251,ink)
    box(x,y-.921,-.186,.18,.422,.205,cobalt)
  }
  box(0,4.09,-.219,5.526,.191,.724,navy)
  box(0,3.971,-.021,5.319,.061,.21,'!#FFFEE6')
  for(let j=0;j<4;j++) {
    const u=1.262+.338*j
    g.cyl(u,1.615,.273,.149,.149,.552,[red,blue,teal,orange][j],true)
    g.cyl(u,1.829,.273,.153,.153,.097,white)
    g.cyl(u,1.936,.273,.11,.114,.143,ink)
  }
  box(-1.645,1.537,.118,1.297,.422,.653,red,true,.035)
  box(-1.645,1.721,.118,1.339,.15,.674,ink)
  box(-1.645,1.818,.118,.497,.099,.087,silver)
}

function parcel(g,x,y,z,w,h,d,c) {
  g.box(x,y+h*.5,z,w,h,d,c,true)
  g.box(x,y+h+.006,z,w*.178,.024,d,white)
  g.box(x,y+h*.864,z+d*.5,w*.178,h*.263,.027,white)
  g.box(x+w*.241,y+h*.394,z+d*.5,w*.321,h*.319,.025,white)
  for(const sign of [-1,1]) g.box(x+w*.234,y+h*(.394+sign*.043),z+d*.5+.021,w*.225,.023,.023,ink)
}

function rack(g) {
  const {box}=g
  for(let i=-1;i<=1;i++) for(const s of [-1,1]) box(i*2.291,1.853,s*.59,.138,3.706,.128,cobalt,true)
  for(let i=0;i<4;i++) {
    const y=.201+i*1.112
    box(0,y,0,4.746,.146,1.178,metal,true)
    box(0,y,.586,4.746,.169,.133,orange)
    box(0,y,-.586,4.746,.169,.133,orange)
  }
  parcel(g,-1.528,.281,-.029,1.026,.759,.941,honey)
  parcel(g,1.077,.281,0,1.777,.832,.969,oak)
  parcel(g,1.587,1.396,0,.946,.891,1.043,honey)
  parcel(g,-1.167,2.504,0,1.841,.692,.963,oak)
  for(const [u,y,c] of [[-1.136,1.784,red],[1.211,2.837,teal]]) {
    box(u,y,0,1.648,.641,1.043,c,true)
    box(u,y+.34,0,1.719,.118,1.071,ink)
    box(u,y+.083,.531,.418,.1,.028,navy)
  }
}

function cone(b,x,z) {
  b.box(x,.074,z,.809,.148,.809,tire,true,0,0,0,.026)
  b.cyl(x,.597,z,.067,.341,.923,orange,true)
  b.cyl(x,.695,z,.134,.214,.249,white)
}

export function garage(b) {
  b.shell('#8094A4','#CED9DF','#C6D4DC','#D4DFE3','#CFD8DC','#AAB8C5')
  trim(b,navy,navy)
  for(const [x,z,t,w] of [[0,-8,0,20],[-10,0,1,16],[0,8,2,20],[10,0,-1,16]]) {
    const g=station(b,x,z,t)
    g.box(0,.877,.026,w,1.75,.047,cobalt)
    g.box(0,1.861,.026,w,.157,.049,safety)
    for(let i=-1;i<=1;i++) g.box(i*w*.319,2.492,.079,.217,4.983,.152,metal,true)
  }
  for(let i=-4;i<=4;i++) b.box(i*2,.004,0,.024,.008,16,metal)
  for(let i=-3;i<=3;i++) b.box(0,.004,i*2,20,.008,.024,metal)
  const bay=station(b,-3.481,-.688)
  bay.box(0,.016,0,6.418,.018,9.164,'#596E83')
  for (const side of [-1,1]) {
    bay.box(side*3.204,.032,0,.145,.018,9.293,safety)
    bay.box(0,.032,side*4.571,6.394,.018,.154,safety)
    bay.box(side*1.992,.032,0,.071,.018,8.757,white)
    for(let i=-4;i<=4;i++) bay.box(side*2.591,.034,i*.936,.258,.019,.611,metal)
  }
  // Sectional roll-up door, inspection pit and suspended work lights.
  const gate=station(b,-3.481,-8)
  gate.box(0,2.206,.116,8.903,4.412,.189,navy,true)
  for(let j=0;j<8;j++) gate.box(0,.319+j*.516,.234,8.589,.479,.071,j%2 ? '#819CB2':'#8DA7BB')
  for(let i=-2;i<=2;i++) {
    gate.box(i*1.582,3.372,.295,1.348,.671,.074,navy)
    gate.box(i*1.582,3.372,.348,1.208,.535,.039,'!#B3E7F3')
  }
  gate.box(0,4.338,.235,8.94,.196,.219,safety)
  for(const side of [-1,1]) for(let j=0;j<4;j++) {
    gate.box(side*4.34,.22+j*.447,.252,.193,.258,.146,safety)
  }
  coupe(b,-3.481,-.798)
  for(const x of [-6.142,-.822]) {
    b.box(x,.128,-1.519,.856,.256,1.248,ink,true)
    b.box(x,1.793,-1.519,.415,3.57,.581,cobalt,true)
    b.box(x,3.557,-1.519,.534,.174,.672,navy)
    b.box(x,1.889,-1.169,.331,.536,.131,silver)
    b.ball(x,1.953,-1.08,.183,.179,.084,red)
    for(let i=0;i<4;i++) b.box(x,.414+i*.239,-1.514,.433,.105,.592,safety)
  }
  for(const z of [-5.072,-.135,5.451]) {
    b.box(0,4.759,z,19.99,.465,.201,navy,true)
    b.box(0,4.524,z,19.99,.093,.31,navy)
    for(const x of [-5.366,4.894]) {
      b.box(x,4.424,z,4.877,.159,.648,metal,true)
      for(const side of [-1,1]) b.box(x,4.318,z+side*.129,4.642,.079,.142,'!#FCFFE8')
    }
  }
  // Side aisles and storage
  windowView(station(b,-10,-.607,1),3.485,7.979,1.426)
  windowView(station(b,10,-2.949,-1),3.496,5.645,1.364)
  door(station(b,-10,5.259,1),ink,red,true)
  workbench(station(b,4.669,-7.164))
  toolbox(station(b,8.481,-7.151),red)
  toolbox(station(b,-8.938,-1.448,1),red)
  toolbox(station(b,2.262,-1.956),cobalt)
  rack(station(b,8.677,2.846,-1))
  rack(station(b,-5.258,7.145,2))
  tyres(b,-8.863,-6.322,4)
  tyres(b,-8.769,-4.995,3)
  tyres(b,-8.762,1.4,5)
  tyres(b,-7.456,1.441,2)
  tyres(b,1.275,2.481,2)
  tyres(b,2.525,2.489,4)
  tyres(b,3.839,2.343,1)
  for (const [x,z,c] of [[1.935,-5.719,red],[8.859,-4.686,teal],[8.765,-3.471,safety],
    [7.607,-4.581,cobalt],[6.218,6.952,red],[7.452,6.941,red],[6.811,5.852,cobalt]]) drum(b,x,0,z,c)
  drum(b,6.228,1.419,6.948,cobalt)
  const pile=station(b,5.304,-1.598)
  parcel(pile,-.338,0,0,1.705,1.34,1.326,oak)
  parcel(pile,1.191,0,.137,1.226,.998,1.167,honey)
  parcel(pile,-.419,1.346,.028,1.109,.989,.982,honey)
  cone(b,-6.717,3.899)
  cone(b,-1.019,4.335)
  cone(b,4.781,5.185)
  cone(b,4.779,6.367)
  cone(b,-7.327,-3.643)
  const front=station(b,3.224,8,2)
  door(front,navy,cobalt,true)
  const clock=station(b,0,8,2)
  clock.ball(0,3.592,.166,1.429,1.429,.181,navy)
  clock.ball(0,3.592,.237,1.281,1.281,.087,white)
  clock.box(0,3.784,.292,.051,.415,.049,ink)
  clock.box(.177,3.592,.292,.421,.051,.049,red)
  clock.ball(0,3.592,.324,.125,.125,.062,ink)
  const decal=station(b,7.661,8,2)
  decal.box(0,3.621,.204,3.333,1.341,.132,ink)
  decal.label('PIT  07',0,3.621,.293,2.891,1.008,'#FFCC42','#25384A')
}
