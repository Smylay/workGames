// Marquetry: the stage as an inlaid table top. Every surface is a timber.
window.LOOKS.marquetry = {
  sun: [-0.55, 0.52, -0.62],
  treeWide: 1,
  plate(g) { g.fillStyle = '#efdcb2'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#2a1a12'; g.lineWidth = 9; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke(); g.fillStyle = '#2a1a12'; g.font = '150px "Inlay", Georgia'; g.textAlign = 'center'; g.fillText('27', 128, 180); },
  treeShape(THREE) { // turned on a lathe
    const q = [[0, 0], [0.026, 0], [0.026, 0.07], [0.04, 0.085], [0.024, 0.1], [0.024, 0.15], [0.06, 0.16], [0.215, 0.185], [0.232, 0.2], [0.215, 0.222], [0.13, 0.4], [0.115, 0.42], [0.165, 0.435], [0.18, 0.45], [0.165, 0.468], [0.095, 0.63], [0.082, 0.645], [0.115, 0.66], [0.125, 0.673], [0.112, 0.69], [0.03, 0.9], [0.022, 0.915], [0.036, 0.935], [0.03, 0.96], [0, 0.975]];
    return new THREE.LatheGeometry(q.map(([x, y]) => new THREE.Vector2(x, y)), 26);
  },
  common: `
  // grain runs along p.x; fig is the ripple that moves as you pass it
  vec3 wood(vec2 p,vec3 a,vec3 b,float sc,float fig){ p*=sc; float px=fwidth(p.x)+fwidth(p.y);
    float w=fbm(p*vec2(.10,.42)); float r=p.y*1.5+w*5.; float ring=.5+.5*sin(r*6.283*.8); ring=pow(ring,2.2); float fr=1.-smoothstep(.15,.7,px*1.5);
    float pore=smoothstep(.56,.9,vnoise(vec2(p.x*.9,p.y*22.)))*(1.-smoothstep(.02,.09,px)); float mid=vnoise(vec2(p.x*.22,p.y*5.));
    float hair=vnoise(vec2(p.x*2.2,p.y*75.))*(1.-smoothstep(.004,.022,px)); float rip=(sin(p.x*3.+fbm(p*.7)*7.)*.5+.5-.5)*fig;
    vec3 c=mix(a,b,sat(mix(.35,ring,fr)*.55+pore*.38+hair*.30*step(.001,hair)+(mid-.5)*.42)); return c*(1.+rip*.26); }
  vec3 gloss(vec3 c,vec3 p,vec3 n,float sh,float g){ vec3 V=normalize(cameraPosition-p); vec3 H=normalize(V+uSun); float s=pow(max(dot(n,H),0.),90.*g)*.32*g*sh; float fr=pow(1.-max(dot(n,V),0.),4.); 
    float l=max(dot(n,uSun),0.); c*=mix(vec3(.40,.32,.36),vec3(1.10,1.04,.95),sh*smoothstep(0.,.55,l)*.86+.10); return c+vec3(1.,.90,.70)*s+vec3(.98,.88,.72)*fr*.12*g; }
  vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(p.x*c-p.y*s,p.x*s+p.y*c); }
  // pieces of veneer: x is the distance to the joint, yz the piece
  vec3 pieces(vec2 p){ vec2 i=floor(p),f=fract(p); float a=8.,b=8.; vec2 id=vec2(0.); vec2 m=vec2(0.);
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); vec2 o=hash22(i+g)*.8+.1; vec2 r=g+o-f; float d=dot(r,r); if(d<a){ a=d; m=r; id=i+g; } }
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ vec2 g=floor(m+f)*0.+vec2(float(x),float(y)); vec2 o=hash22(i+g)*.8+.1; vec2 r=g+o-f; if(dot(m-r,m-r)>.0001) b=min(b,dot(.5*(m+r),normalize(r-m))); }
    return vec3(b,id); }`,
  ground: `
  const vec3 EBONY=vec3(.09,.06,.05), BOX=vec3(.93,.80,.52);
  vec3 ground(vec3 p,vec3 n,float sh){
    float d=vRoad.x,s=vRoad.y,hw=vRoad.z,a=abs(d),cold=vB.w,x=a-hw; float g=1.;
    // the land: pieces of stained veneer, each with its own grain
    vec3 v=pieces(p.xz/13.+fbm(p.xz/30.)*.5); float k=hash2(v.yz+.5); float k2=hash2(v.yz+9.1); vec2 q=rot(p.xz,k*3.14159);
    vec3 A,B; if(k2<.30){A=vec3(.47,.55,.30);B=vec3(.26,.34,.17);} else if(k2<.52){A=vec3(.62,.60,.34);B=vec3(.41,.38,.18);} else if(k2<.72){A=vec3(.35,.47,.34);B=vec3(.18,.28,.20);} else if(k2<.88){A=vec3(.72,.55,.32);B=vec3(.50,.34,.18);} else {A=vec3(.60,.34,.20);B=vec3(.38,.18,.10);}
    vec3 A2,B2; if(k2<.45){A2=vec3(.955,.915,.83);B2=vec3(.84,.77,.65);} else if(k2<.75){A2=vec3(.86,.87,.85);B2=vec3(.70,.73,.74);} else {A2=vec3(.90,.84,.74);B2=vec3(.74,.65,.54);}
    A=mix(A,A2,cold);B=mix(B,B2,cold);
    vec3 land=wood(q+k*70.,A,B,1.05,.5+.5*k); float jw=max(.035,fwidth(v.x*13.)*.8); land=mix(EBONY,land,mix(1.,smoothstep(jw*.5,jw*1.3,v.x*13.),1.-smoothstep(40.,130.,vZ)*.75));
    // the road: planks laid along it, joints staggered
    float lane=floor(d/1.45+.5); float ls=s+lane*3.7; float pl=floor(ls/7.5); vec2 u=vec2(s,d)+vec2(pl*13.7,lane*5.1+pl*3.3); float pk=hash2(vec2(pl,lane));
    vec3 oak=wood(u,vec3(.80,.58,.32),vec3(.52,.32,.15),1.3,.5);
    vec3 maple=wood(u,vec3(.93,.74,.46),vec3(.74,.51,.27),1.1,.9); { vec2 e=vec2(s,d)*2.6; vec2 i=floor(e); vec2 o=hash22(i)-.5; float r=length(fract(e)-.5-o*.6); float ey=(1.-smoothstep(.10,.17,r))-(1.-smoothstep(.04,.07,r))*.6; maple=mix(maple,vec3(.48,.27,.12),ey*.75*step(.35,hash2(i+4.))*(1.-smoothstep(.3,.8,fwidth(e.x)+fwidth(e.y)))); }
    vec3 tar=wood(u,vec3(.27,.22,.20),vec3(.12,.09,.08),1.4,.3); vec3 wet=wood(u,vec3(.44,.17,.12),vec3(.20,.06,.05),1.2,.4);
    vec2 bu=vec2(s,d)+vec2(fbm(vec2(s,d)*.8),fbm(vec2(d,s)*.8+5.))*3.2; vec3 mud=wood(bu,vec3(.42,.27,.17),vec3(.19,.11,.07),1.6,.8);
    vec3 holly=wood(u,vec3(.985,.955,.885),vec3(.87,.82,.72),.9,.6);
    vec3 V=normalize(cameraPosition-p); float ir=dot(V,vec3(.3,.8,.5))*6.+fbm(vec2(s,d)*.9)*7.; vec3 pearl=vec3(.80,.86,.88)+.17*cos(ir+vec3(0.,2.1,4.2)); { vec3 t=pieces(vec2(s,d)/1.3); pearl=mix(pearl*.72,pearl*(.9+.2*hash2(t.yz)),smoothstep(.01,.04,t.x)); }
    vec3 r=tar*vA.x+wet*vA.y+oak*vA.z+maple*vA.w+mud*vB.x+holly*vB.y+pearl*vB.z; g=1.+vA.y*1.6+vB.z*2.;
    r*=.90+.2*pk; float j=min(abs(fract(d/1.45)-.5)*0.+abs(d-(lane-.5)*1.45),abs(d-(lane+.5)*1.45)); float je=min(fract(ls/7.5),1.-fract(ls/7.5))*7.5; j=min(j,je); float w2=max(.012,fwidth(d)*.6); r=mix(r*.42,r,mix(smoothstep(w2*.4,w2*1.5,j),1.,smoothstep(14.,50.,vZ)));
    // edged with ebony and boxwood, then a band of cross grain
    vec3 band=wood(vec2(d,s)*1.+3.,mix(vec3(.66,.27,.14),vec3(.60,.52,.46),cold*.8),mix(vec3(.38,.12,.07),vec3(.38,.31,.28),cold*.8),1.5,.6); float bj=fract(s/.9); band*=mix(1.,.6,(1.-smoothstep(.0,.05,min(bj,1.-bj)))*(1.-smoothstep(14.,40.,vZ)));
    vec3 c=r; float fw=fwidth(a)*.7; 
    c=mix(c,EBONY,smoothstep(-fw,fw,x)); c=mix(c,BOX,smoothstep(-fw,fw,x-.07)); c=mix(c,EBONY,smoothstep(-fw,fw,x-.21)); c=mix(c,band,smoothstep(-fw,fw,x-.28)); c=mix(c,EBONY,smoothstep(-fw,fw,x-1.05)); c=mix(c,BOX,smoothstep(-fw,fw,x-1.10)); c=mix(c,land,smoothstep(-fw,fw,x-1.17));
    c=gloss(c,p,n,sh,g); vec3 far=mix(vec3(.80,.62,.40),vec3(.90,.80,.64),cold); return mix(c,far,smoothstep(110.,330.,vZ)*.75); }`,
  thing: `
  const vec3 EBONY=vec3(.085,.06,.05), BOX=vec3(.95,.82,.54);
  vec3 thing(vec3 p,vec3 n,float k,vec3 o,float sh){
    vec3 c; float g=1.8; vec2 u=abs(n.y)>.6?vec2(o.x,o.z):vec2(o.x,o.y+o.z*.2); vec3 pad=wood(u*3.+2.,vec3(.80,.24,.11),vec3(.48,.10,.05),1.4,.5);
    if(k<.5){ c=pad; float st=o.y>.80&&abs(n.y)>.35?abs(o.z)-.19:abs(o.y-.60-.09*o.x)-.075; float f=fwidth(st)*.7; vec3 mp=wood(u*3.,vec3(.97,.86,.62),vec3(.83,.66,.40),1.6,.6); c=mix(EBONY,c,smoothstep(-f,f,st-.022)); c=mix(mp,c,smoothstep(-f,f,st)); }
    else if(k<1.5){ c=vec3(.10,.085,.09); g=3.; } else if(k<2.5) c=EBONY; else if(k<3.5) return vec3(1.,.93,.74); else if(k<4.5) c=mix(vec3(.55,.07,.04),vec3(1.5,.32,.12),uBrake);
    else if(k<5.5){ c=wood(vec2(atan(o.y,o.x)*2.,length(o.xy)*9.),vec3(.17,.13,.11),vec3(.07,.05,.04),1.5,.2); g=.5; } else if(k<6.5) c=wood(vec2(atan(o.y,o.x),length(o.xy)*14.),BOX,vec3(.70,.50,.26),1.2,.4);
    else if(k<7.5) c=texture2D(uPlate,vUv).rgb; else if(k<8.5) c=wood(u*3.+7.,vec3(.70,.19,.09),vec3(.42,.08,.04),1.4,.5); else if(k<9.5) c=BOX;
    else if(k<10.5) c=mix(BOX,EBONY,step(.5,fract(p.y*2.))); else if(k<12.5) c=mix(vec3(.80,.24,.11),BOX,step(.5,fract(p.y*2.))); else c=k<13.5?EBONY*1.6:pad;
    return gloss(c,p,n,sh,g); }`,
  tree: `
  vec4 tree(vec3 p,vec3 n,vec3 o,vec2 uv,float seed,float cold,float sh){
    float k=fract(seed*7.3); vec3 A,B; if(k<.45){A=vec3(.36,.45,.24);B=vec3(.18,.25,.13);} else if(k<.75){A=vec3(.50,.52,.27);B=vec3(.30,.31,.14);} else {A=vec3(.66,.40,.19);B=vec3(.42,.21,.09);}
    A=mix(A,k<.6?vec3(.84,.84,.80):vec3(.80,.70,.56),cold*.85); B=mix(B,k<.6?vec3(.58,.61,.61):vec3(.55,.43,.31),cold*.85); if(o.y<.155){A=vec3(.52,.33,.18);B=vec3(.28,.15,.08);}
    float an=atan(o.z,o.x); vec3 c=wood(vec2(o.y*9.+seed*30.,(cos(an)*length(o.xz)*13.)),A,B,1.3,.4); c*=1.-.35*(1.-smoothstep(.0,.02,abs(fract(o.y*11.)-.5)-.0))*(1.-smoothstep(30.,80.,vZ));
    c=gloss(c,p,n,sh,1.5); return vec4(mix(c,mix(vec3(.80,.62,.40),vec3(.90,.80,.64),cold),smoothstep(110.,320.,vZ)*.7),1.); }`,
  sky: `
  vec3 sky(vec3 d){ // a sunburst of matched veneers
    vec3 L=normalize(vec3(uSun.x,.20,uSun.z)); vec3 X=normalize(cross(vec3(0.,1.,0.),L)),Y=cross(L,X); vec2 q=vec2(dot(d,X),dot(d,Y))/(1.+max(-.6,dot(d,L))); float r=length(q),a=atan(q.y,q.x);
    float N=30.; float w=floor(a/6.28318*N); float f=fract(a/6.28318*N); float m=mod(w,2.); vec2 u=vec2(r*9.+w*3.1,(m<.5?f:1.-f)*r*7.);
    vec3 c=m<.5?wood(u,vec3(.96,.82,.56),vec3(.83,.63,.36),1.1,.9):wood(u,vec3(.88,.66,.38),vec3(.70,.45,.22),1.1,.9); c=mix(c,wood(u,vec3(.60,.70,.70),vec3(.42,.53,.55),1.1,.8),smoothstep(.35,1.2,r)*(m<.5?.75:.35));
    float e=min(f,1.-f)*r/N*6.283; float px=fwidth(r)*1.; c=mix(c*.38,c,smoothstep(px*.4,px*1.7,e)); 
    float R=.115; if(r<R){ c=wood(rot(q*14.,.6),vec3(.98,.90,.66),vec3(.90,.74,.45),1.2,1.); } c=mix(vec3(.12,.07,.05),c,smoothstep(.0,.006,abs(r-R)-.002)); c=mix(vec3(.93,.80,.52),c,smoothstep(.0,.006,abs(r-R-.014)-.004)); return c*.97; }`,
  mark: `
  vec4 mark(float x,float s,float k,float age,float kind,vec3 p){ // burnt in, darkest in the middle
    float e=abs(x); float n=vnoise(vec2(s*5.,x*2.)); float core=1.-smoothstep(.35,.62+n*.2,e); float edge=1.-smoothstep(.5,1.,e); vec3 c=mix(vec3(.42,.20,.07),vec3(.09,.04,.02),core); return vec4(c,edge*k*mix(.75,1.,core)*(1.-smoothstep(60.,140.,vZ))*.92); }`,
  puff: `
  vec3 saw(float kind){ float k=mod(kind,10.); return k>4.5?vec3(.985,.95,.87):k>3.5?vec3(.52,.38,.26):vec3(.97,.82,.56); }
  vec4 puff(vec2 q,float age,float k,float seed,float kind,vec3 p){
    float r=length(q),a=atan(q.y,q.x); vec3 c=saw(kind);
    if(kind>9.5){ q*=1.; float t=a/6.283+.5+seed; float sp=abs(fract(r*2.2-t)-.5); float al=(1.-smoothstep(.13,.2,sp))*(1.-smoothstep(.85,.95,r)); return vec4(c*(.75+.35*q.y),al*smoothstep(3.,5.,vZ)); }
    // sawdust: grains, thick in the middle, thin at the edge
    float dens=(1.-smoothstep(.15,1.,r))*k*(1.-age); vec2 g=(q*vSize)*16.+seed*60.; vec2 i=floor(g); float h=hash2(i); float dt=length(fract(g)-.5-(hash22(i+5.)-.5)*.5); float fl=(1.-smoothstep(.20,.36,dt))*step(h,dens*1.1);
    float soft=dens*dens*.50; float near=clearView(); c*=.80+.30*sat(q.y*.6+.5)+.1*(h-.5); return vec4(c,max(fl*.95*mix(.55,1.,near)*smoothstep(3.6,5.5,vZ),soft*near)); }`,
};
