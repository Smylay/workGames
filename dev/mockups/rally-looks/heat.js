// Heat: a thermal camera. Everything is drawn as a temperature from 0 to 1; the last pass turns that into colour.
window.LOOKS.heat = {
  sun: [-0.62, 0.55, 0.45],
  treeWide: 1,
  plate(g) { g.fillStyle = '#888'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#d8d8d8'; g.font = '700 190px "Heat Mono", monospace'; g.textAlign = 'center'; g.fillText('27', 128, 196); },
  treeShape(THREE) {
    const q = [];
    for (let i = 0; i < 5; i++) { const y = 0.14 + i * 0.16, r = 0.235 * (1 - i / 5.6); q.push([r * 0.35, y + 0.02], [r, y], [r * 0.95, y + 0.02]); }
    return new THREE.LatheGeometry([[0, 0], [0.024, 0], [0.022, 0.15], ...q, [0, 0.98]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  },
  common: `
  vec3 iron(float t){ t=sat(t); vec3 c0=vec3(.030,.030,.150),c1=vec3(.10,.13,.52),c2=vec3(.45,.09,.62),c3=vec3(.86,.22,.33),c4=vec3(.99,.52,.12),c5=vec3(1.,.83,.25),c6=vec3(1.,.985,.90);
    float x=t*6.; vec3 c=mix(c0,c1,sat(x)); c=mix(c,c2,sat(x-1.)); c=mix(c,c3,sat(x-2.)); c=mix(c,c4,sat(x-3.)); c=mix(c,c5,sat(x-4.)); return mix(c,c6,sat(x-5.)); }`,
  ground: `
  vec3 ground(vec3 p,vec3 n,float sh){ float d=vRoad.x,s=vRoad.y,hw=vRoad.z,a=abs(d),cold=vB.w,x=a-hw+(vnoise(p.xz*1.6)-.5)*.4;
    float big=fbm(p.xz/7.)-.47,fine=vnoise(p.xz*3.)-.5; float fd=1.-smoothstep(12.,50.,vZ); vec3 m=normalize(vec3(n.x*2.,n.y,n.z*2.)); float sun=max(dot(m,uSun),0.)*sh;
    float lane=exp(-pow((a-.82)/.42,2.)); // the swept lanes hold the sun
    float r=vA.x*(.53+.03*big)+vA.y*(.24+.10*big)+vA.z*(.43+.10*big+.03*lane)+vA.w*(.37+.12*big+.07*lane+.10*fine*fd)+vB.x*(.27+.22*big)+vB.y*(.225+.10*big+.07*lane)+vB.z*(.03+.10*step(.5,fbm(vec2(s*.25,d*1.5))));
    float grass=.255+.16*big+.09*fine*fd; float snow=.115+.10*big; float land=mix(grass,snow,cold);
    float t=mix(r+.10*(sun-.55)*(1.-vB.z)*mix(1.,.5,cold),land+mix(.16,.06,cold)*(sun-.45),smoothstep(-.1,.15,x));
    vec3 u=p-uCar; float under=exp(-dot(u.xz,u.xz)*.22)*.22; t+=under; return vec3(mix(t,.10,smoothstep(120.,330.,vZ)*.75)); }`,
  thing: `
  vec3 thing(vec3 p,vec3 n,float k,vec3 o,float sh){ float sun=max(dot(n,uSun),0.)*sh; float t=.34+.16*sun+.05*n.y;
    if(k<.5||k>7.5&&k<8.5){ t+=.34*smoothstep(.5,1.7,o.x)*smoothstep(.45,.85,o.y)+.10*smoothstep(-1.2,-1.9,o.x); if(k>7.5) t-=.05; t+=.16*exp(-pow(length(o.xy-vec2(1.16,.32))-.40,2.)*60.)*(.4+uBrake)+.12*exp(-pow(length(o.xy-vec2(-1.4,.32))-.40,2.)*60.)*(.4+uBrake); }
    else if(k<1.5) t=.20+.10*o.y*.5+.07*sin(o.z*4.+o.y*9.)*.4; else if(k<2.5){ t=.30; if(o.x<-1.99&&o.y<.4) t=1.05; if(abs(o.x-1.15)<.2&&o.y>.8) t=.98; if(o.x>1.98&&o.y>.5) t=.74; }
    else if(k<3.5) t=.93; else if(k<4.5) t=.55+.4*uBrake; else if(k<5.5){ float r=length(o.xy); t=.55+.10*smoothstep(.26,.32,r)+.05*sin(atan(o.y,o.x)*22.)*step(.31,r)+uSpeed*.004; } else if(k<6.5) t=.60+.42*uBrake*(1.-length(o.xy)*1.6); else if(k<7.5) t=mix(.30,.46,texture2D(uPlate,vUv).r); else if(k<9.5) t=.42; else if(k<11.5) t=.22+.1*sun; else t=.30+.1*sun; 
    return vec3(t); }`,
  tree: `
  vec4 tree(vec3 p,vec3 n,vec3 o,vec2 uv,float seed,float cold,float sh){ float sun=max(dot(n,uSun),0.); float t=mix(.15,.055,cold)+.17*sun*mix(1.,.7,cold)+.05*(vnoise(vec2(atan(o.z,o.x)*5.,o.y*30.))-.5)+.05*(seed-.5)+.05*(1.-o.y); if(o.y<.14) t=mix(.33,.22,cold); return vec4(vec3(mix(t,.10,smoothstep(120.,330.,vZ)*.7)),1.); }`,
  sky: `vec3 sky(vec3 d){ float c=fbm(vec2(atan(d.z,d.x)*2.2,d.y*9.)+3.); float t=.115-.13*sat(d.y*2.)+.10*smoothstep(.48,.75,c)*smoothstep(.0,.15,d.y); vec3 S=normalize(vec3(uSun.x,.30,uSun.z)); return vec3(t+smoothstep(.9975,.9985,dot(d,S))+.25*pow(max(dot(d,S),0.),60.)); }`,
  mark: `
  vec4 mark(float x,float s,float k,float age,float kind,vec3 p){ // rubbed hot, then cooling
    float e=1.-smoothstep(.45,1.,abs(x)); float hot=(kind>4.5?.62:.92)*exp(-age/2.6)+(kind>4.5?.20:.42)*exp(-age/14.); return vec4(vec3(hot),e*sat(k*1.25)*sat(hot*2.2)*(1.-smoothstep(90.,170.,vZ))); }`,
  puff: `
  vec4 puff(vec2 q,float age,float k,float seed,float kind,vec3 p){ float r=length(q); bool cold=mod(kind,10.)>4.5; if(kind>9.5) return vec4(vec3(cold?.35:.80),(1.-smoothstep(.4,.7,r))*smoothstep(3.,5.,vZ));
    float n=vnoise(q*2.6+seed*30.)*.6+vnoise(q*6.+seed*11.)*.4; float t=mix(cold?.36:.62,cold?.14:.34,smoothstep(0.,.75,age)); float a=(1.-smoothstep(.2,1.,r+(n-.5)*.7))*k*(1.-age)*.42*mix(.22,1.,clearView())*smoothstep(3.,5.,vZ); return vec4(vec3(t+.10*(n-.5)),a); }`,
  post: `
  float T(vec2 u){ return texture2D(tColour,u).r; }
  vec3 post(vec2 u){ vec2 px=1./uRes*uRes.x/1600.; float t=T(u); float b=0.; for(int i=0;i<24;i++){ float a=float(i)*2.4,r=sqrt(float(i)+.5)*5.; b+=max(0.,T(u+vec2(cos(a),sin(a))*r*px)-.62); } t+=b/24.*.55;
    float n=hash2(floor(u*uRes/(uRes.x/1600.)*.66)+floor(uTime*30.))-.5;  
    float lv=14.; float s=floor(t*lv)/lv+.5/lv; float q=mix(t,s,.62); vec3 c=iron(q*1.02+n*.022);
    float w=fwidth(t*lv); float e=abs(fract(t*lv+.5)-.5); c=mix(c,c*.72+.02,(1.-smoothstep(w*.4,w*1.3,e))*(1.-smoothstep(.12,.45,w))*(1.-smoothstep(.62,.80,t))*.8);
    vec2 v=u-.5; c*=1.-dot(v,v)*.55; return c; }`,
};
