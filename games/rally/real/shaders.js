// Every shader of the real picture (real.js), as text. The looks (looks.js) add their sky, lens and film to these.
//
// Written so that they also compile on Windows, where browsers hand them to Direct3D: textures inside branches and loops
// are read with textureGrad or textureLod, and nothing negative is raised to a power (sq and p5 are for that).
//
// All light is linear. The sun gives uSunC, the sky gives what was baked into uPano (and uSH, its average by direction).
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const G = (Rally.GLSL = {});


  // ---------------------------------------------------------------- What every shader starts with: noise, the baked sky, shadows, light, lamps and air
  G.COMMON = `
precision highp float;
precision highp sampler2DArray;
uniform float uTime;
uniform vec3 uSun, uSunC, uCar, uF, uR, uUp;
uniform vec2 uRes;
uniform float uBrake, uSpeed, uLamps, uWet, uAir, uAirH, uAirG, uAirD;
uniform sampler2D uShN, uShF, uPano;
uniform mat4 uShNM, uShFM;
uniform vec3 uSH[9];
uniform vec3 uGroundC;
#define PI 3.14159265
float sat(float x){ return clamp(x,0.,1.); }
float sq(float x){ return x*x; }
float p5(float x){ x=clamp(x,0.,1.); float y=x*x; return y*y*x; }
float hash1(float n){ return fract(sin(n*127.1)*43758.5453); }
float hash2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p) {
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p) {
  float a=.5,s=0.;
  for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); a*=.5; }
  return s/.9375;
}
float fbm6(vec2 p) {
  float a=.5,s=0.;
  for(int i=0;i<7;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); a*=.5; }
  return s;
}
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
float hg(float c,float g){ float k=1.+g*g-2.*g*c; return (1.-g*g)/(4.*PI*k*sqrt(k)); }
vec2 panoUV(vec3 d){ return vec2(atan(d.z,d.x)/(2.*PI)+.5, acos(clamp(d.y,-1.,1.))/PI); }
vec3 pano(vec3 d,float lod) {
  vec2 u=panoUV(d);
  u.y=clamp(u.y,exp2(lod)/1024.,1.-exp2(lod)/1024.);
  return textureLod(uPano,u,lod).rgb;
}
vec3 skyFrom(vec3 n) {
  return max(vec3(0.),uSH[0]+uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x+uSH[4]*n.x*n.y+uSH[5]*n.y*n.z+uSH[6]*(3.*n.z*n.z-1.)+uSH[7]*n.x*n.z+uSH[8]*(n.x*n.x-n.y*n.y));
}
#ifdef FRAG
float tap(sampler2D t,vec2 u,float z){ return step(z,textureLod(t,u,0.).r); }
float soft(sampler2D t,vec3 s,float r,float b) {
  float a=6.283*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))); float k=0.;
  for(int i=0;i<8;i++) {
    float q=sqrt((float(i)+.5)/8.)*r,e=a+float(i)*2.39996;
    k+=tap(t,s.xy+vec2(cos(e),sin(e))*q,s.z-b);
  }
  return k/8.;
}
float shadowAt(vec3 p) {
  vec3 n=(uShNM*vec4(p,1.)).xyz*.5+.5; float e=max(abs(n.x-.5),abs(n.y-.5)); vec3 f=(uShFM*vec4(p,1.)).xyz*.5+.5;
  float g=max(abs(f.x-.5),abs(f.y-.5)); float far=g<.5?mix(soft(uShF,f,.0011,.0011),1.,smoothstep(.42,.5,g)):1.;
  if(e>.5) return far;
  return mix(min(soft(uShN,n,.0012,.0009),far),far,smoothstep(.44,.5,e));
}
// the lamps of the car: four long beams and a wide low one ahead, red behind
vec3 lampsAt(vec3 P,vec3 N,vec3 V,float gloss,out vec3 glint) {
  glint=vec3(0.);
  if(uLamps<=0.) return vec3(0.);
  vec3 o=uCar+uF*1.75+uUp*.30; vec3 l=o-P; float d=length(l);
  l/=d; float c=dot(-l,uF),r=dot(-l,uR),u=dot(-l,uUp); float a=atan(r,c),e=asin(clamp(u,-1.,1.)); float far=0.;
  for(int i=0;i<4;i++){ float q=(float(i)-1.5)*.10; far+=exp(-sq((a-q)/.085)-sq((e+.012)/.040)); }
  float wide=exp(-sq(a/.62))*smoothstep(.02,-.07,e)*smoothstep(-.60,-.10,e);
  vec3 k=(vec3(1.,.93,.80)*far*2300.+vec3(1.,.90,.74)*wide*330.)*step(0.,c)/(d*d+14.); vec3 s=uCar-uF*1.9+uUp*.25;
  vec3 m=s-P; float t=length(m); m/=t;
  vec3 red=vec3(1.,.028,.012)*(.5+uBrake*3.2)*smoothstep(-.15,.7,dot(m,uF))/(t*t+.6); vec3 h=normalize(l+V);
  glint=k*pow(max(dot(N,h),0.),mix(18.,160.,gloss))*mix(.25,3.2,gloss)+red*pow(max(dot(N,normalize(m+V)),0.),40.)*3.*gloss;
  return (k*max(dot(N,l),0.)+red*(.25+.75*max(dot(N,m),0.)))*uLamps;
}
// what a surface mirrors: the sky, and below it the dark wood on both sides of the road
vec3 around(vec3 R,float rough) {
  float s=abs(dot(normalize(R.xz+1e-4),uR.xz)); float a=atan(R.z,R.x);
  float h=.05+.42*smoothstep(.06,.75,s)+(.05+.10*s)*(vnoise(vec2(a*26.,2.))-.4)+.04*vnoise(vec2(a*90.,5.));
  float w=.015+rough*.40;
  return mix(uGroundC*vec3(.34,.38,.32)+skyFrom(vec3(0.,1.,0.))*.035,pano(R,1.+rough*6.5),smoothstep(h-w,h+w,R.y));
}
// light on something. rough 0 to 1, f0 how much it mirrors head on, open 0 to 1 how much sky it sees, thin: light through it
vec3 lit(vec3 P,vec3 N,vec3 V,vec3 alb,float rough,vec3 f0,float open,float sh,float thin) {
  float nl=max(dot(N,uSun),0.),nv=max(dot(N,V),.02); vec3 H=normalize(uSun+V);
  float nh=max(dot(N,H),0.),vh=max(dot(V,H),0.); float a=max(rough*rough,.004),a2=a*a; float k=nh*nh*(a2-1.)+1.;
  float D=a2/(PI*k*k); float G=.5/mix(2.*nl*nv,nl+nv,a); vec3 F=f0+(1.-f0)*p5(1.-vh); vec3 sun=uSunC*sh;
  vec3 c=sun*(alb*nl/PI*(1.-F)+D*G*F*nl);
  c+=sun*alb*thin*(max(dot(-N,uSun),0.)*.55+hg(dot(-V,uSun),.62)*1.6)/PI*vec3(1.05,1.12,.55);
  vec3 E=skyFrom(N)*open+uGroundC*max(0.,.5-.5*N.y)*open; c+=alb*E*(1.-f0); vec3 R=reflect(-V,N);
  R.y=abs(R.y)+.02; vec3 Fr=f0+(max(vec3(1.-rough),f0)-f0)*p5(1.-nv);
  c+=around(normalize(R),rough)*Fr*mix(open*open,open,rough)*(1.-rough*.55); vec3 g;
  vec3 L=lampsAt(P,N,V,1.-rough,g);
  return c+L*alb/PI+g*(f0+.02);
}
// air between the eye and P: thicker low down, and the colour of the sky behind it
vec3 air(vec3 c,vec3 P) {
  vec3 d=P-cameraPosition; float l=length(d);
  d/=l; float h=max(uAirH,1e-3); float y0=cameraPosition.y-uAirG,y1=P.y-uAirG;
  float m=abs(y1-y0)<.05?exp(-y0/h):h*(exp(-y0/h)-exp(-y1/h))/(y1-y0);
  float t=exp(-uAir*max(l-uAirD,0.)*clamp(m,0.,3.)); vec3 s=pano(normalize(vec3(d.x,max(d.y,0.)*.6+.035,d.z)),4.5);
  s+=uSunC*hg(dot(d,uSun),.78)*.055;
  return mix(s,c,t);
}
#endif
`;
  G.VARY = 'varying vec3 vP; varying vec3 vN; varying float vZ;\n';

  // ---------------------------------------------------------------- The sky and the hills far off, drawn once for each look. `airlight` comes from the look
  G.SKY = `
uniform vec4 uCloud;
uniform vec3 uCloudC, uCloudD, uHaze;
uniform float uRidge;
float dens(vec2 p){ return smoothstep(1.-uCloud.x,1.-uCloud.x+uCloud.y,fbm6(p)+.12*(vnoise(p*.35)-.5)); }
vec3 heaven(vec3 d) {
  vec3 c=airlight(d); vec3 s=normalize(uSun);
  if(d.y>.004&&uCloud.x>0.) {
    vec2 p=d.xz/(d.y+.09)*uCloud.z+vec2(3.7,uCloud.w); float a=dens(p); vec2 to=s.xz*.10*uCloud.z; float th=0.;
    for(int i=1;i<6;i++) th+=dens(p+to*float(i)*.55);
    th/=5.; float light=exp(-th*2.6)*(.55+.45*a);
    vec3 k=mix(uCloudD,uCloudC,light)+uSunC*.030*pow(max(dot(d,s),0.),24.)*exp(-a*2.4)*exp(-th*1.5);
    c=mix(c,k,a*smoothstep(.004,.10,d.y)*(.96));
  }
  return c;
}
// hills far off, in rows, with trees along their tops
vec3 far(vec3 c,vec3 d) {
  float a=atan(d.z,d.x); float e=d.y; float w=fwidth(e)*.8+1e-5;
  for(int i=0;i<4;i++) {
    float k=float(i); float h=(.115-.022*k)*uRidge*(.30+.95*fbm(vec2(a*(1.7+k*.75)+k*7.3,k*3.1)))-.012;
    float t=(.0022+.0016*k)*(vnoise(vec2(a*(520.-k*70.),k))*.7+vnoise(vec2(a*(1300.-k*200.),k+4.))*.5);
    float m=1.-smoothstep(h+t-w,h+t+w,e);
    vec3 q=(vec3(.020,.030,.017)+.012*vnoise(vec2(a*300.,e*900.)))*(skyFrom0()+uSunC*.10*max(0.,uSun.y+.2));
    c=mix(c,mix(q,uHaze,exp(-(k*.62+.28)*uRidgeA)),m);
  }
  return mix(c,uHaze*.86,smoothstep(.085,.01,d.y)*.92);
}
void main() {
  float p=(vUv.x-.5)*2.*PI,t=vUv.y*PI; vec3 d=vec3(cos(p)*sin(t),cos(t),sin(p)*sin(t));
  vec3 c=heaven(normalize(vec3(d.x,max(d.y,.0),d.z)));
  if(d.y<.2) c=far(c,d);
  if(d.y<0.){ c=mix(c,uGroundC,smoothstep(0.,-.06,d.y)); }
  gl_FragColor=vec4(min(max(c,0.),vec3(60.)),1.);
}
`;

  // ---------------------------------------------------------------- The land and the road
  G.GROUND_V = `
attribute vec3 aRoad;
attribute vec4 aA, aB;
varying vec3 vRoad;
varying vec4 vA, vB;
void main() {
  vec4 w=modelMatrix*vec4(position,1.);
  vP=w.xyz;
  vN=normal;
  vRoad=aRoad;
  vA=aA;
  vB=aB; vec4 e=viewMatrix*w;
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.GROUND_F = `
uniform float uRain;
varying vec3 vRoad;
varying vec4 vA, vB;
uniform sampler2DArray uGA, uGB;
// one kind of ground: colour and height, slope and wetness, laid over the others by weight and height
vec2 gx,gy; // how fast the place on the ground changes from pixel to pixel: worked out once, so that the layers may stand in branches
struct Mix { vec3 c; float h; vec2 n; float w; float r; };
void lay(inout Mix m,float k,float w,float size,float rough,float bump) {
  if(w<.004) return;
  vec2 u=vP.xz*size,dx=gx*size,dy=gy*size; vec4 a=textureGrad(uGA,vec3(u,k),dx,dy);
  vec4 a2=textureGrad(uGA,vec3(u.yx*.31+.37,k),dx.yx*.31,dy.yx*.31); vec3 mean=textureLod(uGA,vec3(u,k),9.).rgb;
  vec3 c=a.rgb*a.rgb; float l=lum(a2.rgb*a2.rgb)/max(lum(mean*mean),.01); c*=mix(1.,l,.45);
  vec2 b=(textureGrad(uGB,vec3(u,k),dx,dy).rg*2.-1.)*bump;
  float q=w*mix(1.,.15+1.7*a.a,smoothstep(0.,.25,w)*smoothstep(1.,.75,w)); m.c+=c*q; m.h+=a.a*q; m.n+=b*q;
  m.r+=rough*q; m.w+=q;
}
void main() {
  gx=dFdx(vP.xz);
  gy=dFdy(vP.xz); float ad=vRoad.x,hw=max(vRoad.y,.1),fine=vRoad.z;
  vec3 N=normalize(vN),V=normalize(cameraPosition-vP); float cold=vB.w;
  float n1=vnoise(vP.xz*1.7),n2=vnoise(vP.xz*.23+9.),n3=fbm(vP.xz*.055+3.);
  float edge=smoothstep(-.45,.55,ad-hw+(n1-.5)*.9+(n2-.5)*.5);
  float track=exp(-sq((ad-.80-(n2-.5)*.18)/.34)); // where the wheels of others have run
  float loose=sat((1.-track)*(.55+.9*n1)-.12);
  Mix m; m.c=vec3(0.); m.h=0.; m.n=vec2(0.); m.w=0.; m.r=0.; float road=1.-edge; float hard=vA.z,grav=vA.w;
  float wetTar=vA.y;
  lay(m,0.,road*(vA.x+wetTar),.5,.80,.9);
  lay(m,1.,road*(hard*(1.-.55*loose)+grav*track*.75),.5,.92,1.);
  lay(m,2.,road*(hard*.55*loose+grav*(1.-track*.75))+edge*(1.-smoothstep(.2,1.5,ad-hw))*(1.-cold)*(hard+grav+vB.x*.4)*.8,.5,.93,1.15);
  lay(m,3.,road*vB.x,.5,.62,1.35);
  {
    Mix k;
    k.c=vec3(0.);
    k.h=0.;
    k.n=vec2(0.);
    k.w=0.;
    k.r=0.;
    // driven snow is packed: darker and bluer than what lies beside it, most of all in the tracks
    lay(k,4.,road*vB.y,.5,.66,1.2); m.c+=k.c*mix(vec3(.33,.375,.44),vec3(.19,.235,.31),sat(track*1.1-.1*n1)); m.h+=k.h; m.n+=k.n; m.w+=k.w; m.r+=k.r;
  }
  {
    float field=road*sat(1.-dot(vA,vec4(1.))-dot(vB.xyz,vec3(1.)));
    lay(m,6.,field*.7,.40,.95,1.);
    lay(m,7.,field*.3,.45,.95,1.);
  } // a road of grass
  lay(m,5.,road*vB.z,.30,.16,.6); float dry=smoothstep(.42,.66,n3+.18*(n1-.5));
  float verge=edge*smoothstep(-.2,1.2,ad-hw+(n1-.5));
  lay(m,6.,verge*(1.-dry)*.999+edge*.02,.40,.95,1.);
  lay(m,7.,verge*dry,.45,.95,1.); m.c/=m.w; m.h/=m.w; m.n/=m.w; m.r/=m.w; vec3 c=m.c; float r=m.r;
  float big=.80+.40*n3+.14*(n2-.5); c*=mix(1.,big,.9);
  c*=mix(vec3(1.),mix(vec3(.86,.83,.80),vec3(1.10,1.07,1.0),loose),road*(hard+grav)*.65);
  // snow lies on the land, thinner on steep and high grass
  float lie=edge*cold*smoothstep(.10,.55,m.h*.25+.62+(n1-.5)*.30+(n2-.5)*.4-(1.-N.y)*1.2);
  if(lie>.01) {
    vec4 sn=textureGrad(uGA,vec3(vP.xz*.35,4.),gx*.35,gy*.35);
    vec2 sb=textureGrad(uGB,vec3(vP.xz*.35,4.),gx*.35,gy*.35).rg*2.-1.; c=mix(c,sn.rgb*sn.rgb*.74,lie);
    m.n=mix(m.n,sb*1.4,lie); r=mix(r,.8,lie);
  }
  c*=clamp(1.+fine*5.,.55,1.18); // hollows are darker
  float white=max(lie,road*(vB.y));
  // water: darkens what drinks it, then stands in the low places and in the tracks
  float wet=max(uWet*(1.-white)*(1.-road*vB.z),max(wetTar*road,vB.x*road*.45));
  float pool=smoothstep(.62,.40,m.h*.7+(n2-.5)*.95-track*.36*road+fine*7.+.06)*wet*road*smoothstep(.25,.75,wet);
  c*=mix(1.,mix(.50,.27,road),wet*(1.-.5*vB.z)); r=mix(r,r*.42,wet*(.4+.6*road)); r=mix(r,.03,pool);
  vec2 b=m.n*(1.-pool*.96)*mix(1.,.8,wet);
  if(uRain>0.&&pool>.02) {
    for(int i=0;i<2;i++) {
      vec2 g=vP.xz*(5.+float(i)*2.7)+float(i)*4.; vec2 id=floor(g),q=fract(g)-.5;
      float t=fract(uTime*1.1+hash2(id+float(i)*7.)); float e=length(q-(vec2(hash2(id+3.),hash2(id+8.))-.5)*.4);
      float w=sin((e-t*.5)*48.)*smoothstep(.08,.0,abs(e-t*.5))*(1.-t); b+=normalize(q+1e-4)*w*.35*uRain*pool;
    }
  }
  float fade=1.-smoothstep(60.,170.,vZ); N=normalize(N+vec3(b.x,0.,b.y)*(.55+.75*fade));
  float open=mix(.62+.38*smoothstep(.0,.55,m.h),1.,pool);
  // the dark under the car
  vec3 q=vP-uCar; vec2 k=vec2(dot(q,uF),dot(q,uR));
  float under=smoothstep(2.35,1.25,abs(k.x+.03))*smoothstep(1.15,.45,abs(k.y));
  open*=1.-.88*under*smoothstep(1.6,.4,abs(dot(q,uUp))); float sh=shadowAt(vP+normalize(vN)*.04);
  vec3 f0=vec3(mix(.03,.02,wet));
  if(vB.z*road>.3) f0=vec3(.03);
  vec3 o=lit(vP,N,V,c,r,f0,open,sh,white*.12);
  if(white>.3) {
    float sp=hash2(floor(vP.xz*140.));
    o+=uSunC*sh*step(.9965,sp)*pow(sat(hash2(floor(vP.xz*140.)+5.)+dot(reflect(-V,N),uSun)*.5),24.)*.35*smoothstep(30.,4.,vZ)*white;
  }
  gl_FragColor=vec4(air(o,vP),1.);
}
`;

  // ---------------------------------------------------------------- The car
  G.CAR_V = `
attribute vec2 aK;
varying vec3 vO, vOn;
varying float vPart, vOpen;
void main() {
  vec4 w=modelMatrix*vec4(position,1.);
  vP=w.xyz;
  vN=mat3(modelMatrix)*normal;
  vO=position;
  vOn=normal;
  vPart=aK.x;
  vOpen=aK.y; vec4 e=viewMatrix*w;
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.CAR_F = `
varying vec3 vO, vOn;
varying float vPart, vOpen;
uniform sampler2D uLivery;
uniform vec3 uRimC, uDirt;
uniform float uMud, uWheel;
vec3 ox,oy;
vec3 skin(vec3 p,vec3 n) {
  vec2 u,a,b; vec2 S=480./vec2(2048.,3072.);
  if(n.y>.60||(p.y>1.36&&n.y>.3)){ u=vec2(p.x+2.05,2.9+p.z+.95); a=ox.xz; b=oy.xz; }
  else if(abs(n.x)>abs(n.z)*1.25) {
    float k=n.x>0.?-1.:1.;
    u=vec2((k<0.?0.:1.9)+k*p.z+.95,4.8+1.55-p.y); a=vec2(k*ox.z,-ox.y); b=vec2(k*oy.z,-oy.y);
  }
  else {
    float k=n.z>0.?1.:-1.;
    u=vec2(k*p.x+(k>0.?2.05:2.15),(k>0.?0.:1.45)+1.55-p.y); a=vec2(k*ox.x,-ox.y); b=vec2(k*oy.x,-oy.y);
  }
  vec3 c=textureGrad(uLivery,u*S,a*S,b*S).rgb;
  return c*c;
}
void main() {
  ox=dFdx(vO);
  oy=dFdy(vO); float k=floor(vPart+.5); vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
  if(!gl_FrontFacing) N=-N;
  vec3 n=normalize(vOn); vec3 c=vec3(.02); float r=.5,m=0.,dirt=1.; vec3 f0=vec3(.04),glow=vec3(0.); float coat=0.;
  if(k<.5){ c=skin(vO,n); r=.34; coat=1.; }
  else if(k<2.5){ c=vec3(.018); r=.55; }
  else if(k<3.5||k>13.5) {
    float f=length(fract(vO.zy*vec2(k>13.5?22.:34.,k>13.5?22.:16.))-.5); c=vec3(.42)*(.55+.45*f); f0=vec3(.45);
    r=.12; coat=1.; dirt=.35; glow=vec3(1.,.90,.72)*uLamps*(k>13.5?9.:7.)*(.35+.65*smoothstep(.62,.2,f));
  }
  else if(k<4.5) {
    float y=vO.y; c=y>.765?vec3(.50,.20,.02):vec3(.42,.012,.010); c*=.85+.2*step(.5,fract(vO.z*40.)); r=.10;
    coat=1.; dirt=.6; glow=(y>.765?vec3(0.):vec3(1.,.035,.012)*(uLamps*.9+uBrake*9.));
  }
  else if(k<5.5){ c=vec3(.022); r=.88; dirt=1.6; }
  else if(k<6.5){ c=uRimC; r=.32; m=.25; dirt=1.1; }
  else if(k<7.5){ c=vec3(.46); f0=vec3(.5); r=.35; m=.8; }
  else if(k<8.5){ c=vec3(.03); r=.8; dirt=0.; }
  else if(k<9.5){ c=vec3(.03); r=.7; dirt=1.8; }
  else if(k<10.5){ c=vec3(.006); r=.6; dirt=.4; }
  else if(k<11.5){ c=vec3(.42,.02,.015); r=.3; coat=.6; dirt=.3; }
  else if(k<12.5){ c=vec3(.012); r=.5; }
  else { c=vec3(.035,.05,.12); r=.85; dirt=0.; }
  // mud: thrown up from below and behind the wheels
  float y=uWheel>.5?.18:vO.y; float g=fbm(vO.xz*vec2(3.1,5.)+vO.yy*vec2(4.7,2.3)),g2=vnoise(vO.xy*38.+vO.zz*31.);
  float fan=0.;
  if(uWheel<.5) fan=smoothstep(.75,.0,length((vO.xy-vec2(-1.75,.42))*vec2(.9,1.1)))*.65+smoothstep(.85,.0,length((vO.xy-vec2(.62,.38))*vec2(.8,1.2)))*.55+smoothstep(-1.55,-1.98,vO.x)*.45;
  float M=sat((smoothstep(.98,.18,y)*.72+fan+(g-.5)*.85+(g2-.5)*.38-.42)*1.7)*uMud*dirt;
  M=max(M,uMud*dirt*.16*smoothstep(.35,.8,g));
  M=min(M,.93); c=mix(c,uDirt*(.75+.5*g2),M); r=mix(r,.9,M); coat*=1.-M; f0=mix(f0,vec3(.03),M); m*=1.-M;
  glow*=1.-M*.6;
  if(uWet>0.) {
    float bead=smoothstep(.62,.9,vnoise(vO.xz*90.+vO.y*70.)); c*=mix(1.,.72,uWet*(1.-coat)); r=mix(r,r*.55,uWet);
  }
  float open=vOpen*(uWheel>.5?.62:1.); float sh=shadowAt(vP+N*.02); vec3 a=c*(1.-m); vec3 F=mix(f0,c,m);
  vec3 o=lit(vP,N,V,a,r,F,open,sh,0.);
  if(coat>.01) { // the lacquer: a sharp mirror over the paint, with the wood beside the road in it
    vec3 R=reflect(-V,N); float nv=max(dot(N,V),0.); float fr=.04+.96*p5(1.-nv); float a2=atan(R.z,R.x);
    float woods=.10+.16*vnoise(vec2(a2*9.+vP.x*.05,1.))+.05*vnoise(vec2(a2*40.,7.));
    vec3 e=pano(normalize(vec3(R.x,abs(R.y)+.01,R.z)),2.2);
    e=mix(uGroundC*.9,e,smoothstep(-.03,.03,R.y));
    e=mix(uGroundC*vec3(.32,.36,.28),e,smoothstep(woods-.03,woods+.03,R.y)+step(R.y,-.02));
    vec3 H=normalize(uSun+V); float nh=max(dot(N,H),0.);
    o=o*(1.-fr*coat)+coat*(e*fr*mix(.25,1.,open)+uSunC*sh*.6*fr*pow(nh,900.)*60.*step(0.,dot(N,uSun)));
  }
  gl_FragColor=vec4(air(o+glow,vP),0.);
}
`;

  // ---------------------------------------------------------------- Its windows
  G.GLASS_F = `
varying vec3 vO, vOn;
varying float vPart, vOpen;
uniform float uMud;
uniform vec3 uDirt;
uniform float uRain;
void main() {
  vec3 N=normalize(vN),V=normalize(cameraPosition-vP);
  if(dot(N,V)<0.) N=-N;
  vec3 R=reflect(-V,N); float fr=.05+.95*p5(1.-max(dot(N,V),0.)); float a2=atan(R.z,R.x);
  float woods=.12+.20*vnoise(vec2(a2*7.+vP.x*.05,1.))+.06*vnoise(vec2(a2*30.,7.));
  vec3 e=pano(normalize(vec3(R.x,abs(R.y)+.01,R.z)),1.5);
  e=mix(uGroundC*vec3(.3,.34,.27),e,smoothstep(woods-.03,woods+.03,R.y)); vec3 H=normalize(uSun+V);
  float sh=shadowAt(vP+N*.03); vec3 o=e*fr+uSunC*sh*fr*pow(max(dot(N,H),0.),900.)*50.; float g=fbm(vO.yz*6.+vO.x);
  float wipe=vO.x>.0?smoothstep(.50,.56,length((vO.zy-vec2(-.18,.84))*vec2(.85,1.25)))*smoothstep(.40,.46,length((vO.zy-vec2(.36,.84))*vec2(.85,1.25))):1.;
  float M=sat((smoothstep(1.35,.85,vO.y)*.35+(g-.42)*1.1+(vO.x<-1.3?.38:0.))*.75)*uMud*wipe;
  vec3 L=uDirt*(skyFrom(N)+uSunC*sh*max(dot(N,uSun),0.)/PI); float a=mix(.42,1.,fr);
  o=mix(o,L,M*.75); a=mix(a,1.,M*.75);
  gl_FragColor=vec4(air(o,vP),a);
}
`;

  // ---------------------------------------------------------------- Trees: flat pictures that turn to the eye, lit by their slopes
  G.TREE_V = `
attribute vec4 aT;
attribute vec4 aW;
varying vec2 vUv;
varying vec4 vW;
varying vec3 vRt;
varying vec3 vRoot;
uniform vec3 uEyeR;
uniform float uDark;
void main() {
  vec3 rt=normalize(vec3(uEyeR.x,0.,uEyeR.z));
  vRt=rt;
  vW=aW;
  vRoot=aT.xyz; float s=aT.w/12.; float bend=sq(position.y)*.12*sin(uTime*1.3+aW.y*40.)*s;
  vec3 p=aT.xyz+rt*((position.x)*6.2*s*(aW.z>.5?1.:-1.)+bend)+vec3(0.,position.y*12.4*s,0.);
  vP=p;
  vN=vec3(0.,1.,0.);
  vUv=vec2((aW.x+position.x+.5)/5.,1.-position.y); vec4 e=viewMatrix*vec4(p,1.);
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.TREE_F = `
varying vec2 vUv;
varying vec4 vW;
varying vec3 vRt, vRoot;
uniform sampler2D uTreeC, uTreeS;
uniform float uDark;
void main() {
  vec4 t=texture2D(uTreeC,vUv);
  float lod=max(0.,log2(max(length(dFdx(vUv*vec2(2560.,1024.))),length(dFdy(vUv*vec2(2560.,1024.))))));
  float cut=mix(.42,.20,sat(lod/4.));
  if(uDark>.5){ if(t.a<cut) discard; gl_FragColor=vec4(1.); return; }
  float al=sat((t.a-cut)/max(fwidth(t.a),.06)+.5);
  if(al<.05) discard;
  vec3 s=texture2D(uTreeS,vUv).rgb; vec2 q=(s.rg*2.-1.);
  if(vW.z<.5) q.x=-q.x;
  vec3 to=normalize(vec3(cameraPosition.x-vRoot.x,0.,cameraPosition.z-vRoot.z));
  vec3 N=normalize(vRt*q.x+vec3(0.,1.,0.)*q.y+to*sqrt(max(.05,1.-dot(q,q)))); vec3 V=normalize(cameraPosition-vP);
  vec3 c=t.rgb*t.rgb*(.72+.56*vW.y);
  if(vW.x>3.5) c=mix(vec3(lum(c)),c,.78)*.80;
  c*=mix(vec3(1.),vec3(1.12,.98,.70),step(.7,fract(vW.y*7.3))*.6);
  float open=mix(.26,1.,s.b*s.b)*(.55+.45*smoothstep(0.,.35,1.-vUv.y));
  float sn=vW.w*smoothstep(.34,.72,q.y*.80+(fbm(vUv*vec2(900.,420.)+vW.y*30.)-.5)*.50+(s.b-.5)*.70+.06)*(.45+.55*fract(vW.y*3.1));
  c=mix(c,vec3(.80,.84,.89),sn*.85); float sh=shadowAt(vP+uSun*2.6+to*.6);
  sh*=mix(1.,smoothstep(-.35,.45,dot(N,uSun)),.6)*mix(.25,1.,s.b);
  vec3 o=lit(vP,N,V,c,.85,vec3(.025),open,sh,(1.-sn)*.55*smoothstep(.2,.8,s.b));
  gl_FragColor=vec4(air(o,vP),al);
}
`;

  // ---------------------------------------------------------------- Grass and scrub
  G.BRUSH_V = `
attribute vec4 aT, aW;
varying vec2 vUv;
varying vec4 vW;
uniform vec3 uEyeR;
void main() {
  vec3 rt=normalize(vec3(uEyeR.x,0.,uEyeR.z)); float a=aW.y*6.28;
  rt=normalize(rt+.55*vec3(cos(a),0.,sin(a))); float far=length(aT.xyz-cameraPosition);
  float s=aT.w*(1.-smoothstep(62.,95.,far)); float bend=position.y*position.y*.06*sin(uTime*2.1+aT.x*.7+aT.z*.5);
  vec3 p=aT.xyz+rt*(position.x*s*1.15+bend)+vec3(0.,position.y*s,0.);
  vP=p;
  vN=vec3(0.,1.,0.);
  vW=aW;
  vUv=vec2((aW.x+(aW.z>.5?position.x:-position.x)*.98+.5)/4.,1.-position.y); vec4 e=viewMatrix*vec4(p,1.);
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.BRUSH_F = `
varying vec2 vUv;
varying vec4 vW;
uniform sampler2D uBrushC, uBrushS;
void main() {
  vec4 t=texture2D(uBrushC,vUv);
  float lod=max(0.,log2(max(length(dFdx(vUv*vec2(2048.,512.))),length(dFdy(vUv*vec2(2048.,512.))))));
  float al=sat((t.a-mix(.32,.60,sat(lod/4.)))/max(fwidth(t.a),.08)+.5);
  if(al<.05) discard;
  vec3 s=texture2D(uBrushS,vUv).rgb; float up=1.-vUv.y; vec3 c=t.rgb*t.rgb*(.50+.36*vW.y);
  c=mix(vec3(lum(c)),c,vW.x>.5&&vW.x<1.5?.70:.88); c*=mix(vec3(1.),vec3(1.10,.96,.82),step(.6,fract(vW.y*9.1)));
  vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vec3(0.,1.,0.)+V*.35);
  float sn=vW.w*smoothstep(.25,.6,up+(vnoise(vUv*vec2(160.,40.))-.5)*.5)*.0+vW.w*.35*smoothstep(.3,0.,up);
  c=mix(c,vec3(.8,.85,.9),sn); float open=mix(.30,1.,smoothstep(0.,.45,up)); float sh=shadowAt(vP+vec3(0.,.12,0.));
  vec3 o=lit(vP,N,V,c,.85,vec3(.02),open,sh*mix(.40,1.,smoothstep(0.,.4,up)),.55*smoothstep(.1,.6,up));
  gl_FragColor=vec4(air(o,vP),al);
}
`;

  // ---------------------------------------------------------------- Stones and boulders
  G.STONE_V = `
attribute vec4 aT, aW;
varying vec4 vW;
void main() {
  float a=aW.y*6.28;
  mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a)); vec3 q=position*vec3(1.,.72,1.25);
  q.xz=r*q.xz; vec3 n=normal;
  n.xz=r*n.xz;
  vP=aT.xyz+q*aT.w;
  vN=n;
  vW=aW; vec4 e=viewMatrix*vec4(vP,1.);
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.STONE_F = `
varying vec4 vW;
void main() {
  vec3 N=normalize(vN),V=normalize(cameraPosition-vP); float n=fbm(vP.xz*14.+vP.y*11.);
  N=normalize(N+(vec3(vnoise(vP.xy*9.),vnoise(vP.yz*9.+4.),vnoise(vP.zx*9.+8.))-.5)*.9);
  vec3 c=mix(vec3(.17,.155,.14),vec3(.33,.29,.24),fract(vW.y*5.7))*(.6+.8*n);
  float moss=vW.x*smoothstep(.35,.75,N.y+(n-.5)*.9); c=mix(c,vec3(.07,.09,.03),moss*.75);
  c=mix(c,vec3(.84,.88,.92),vW.w*smoothstep(.25,.6,N.y+(n-.5)*.5)); c*=mix(1.,.5,uWet);
  vec3 o=lit(vP,N,V,c,mix(.9,.35,uWet),vec3(.03),.55+.45*N.y,shadowAt(vP+N*.03),0.);
  gl_FragColor=vec4(air(o,vP),1.);
}
`;

  // ---------------------------------------------------------------- Posts, cones and gates
  G.POST_V = `
uniform float uKind;
varying vec3 vO;
void main() {
  vec4 p=vec4(position,1.); vec3 n=normal;
  #ifdef USE_INSTANCING
  p=instanceMatrix*p;
  n=normalize(mat3(instanceMatrix)*n);
  #endif
  vec4 w=modelMatrix*p;
  vP=w.xyz;
  vN=normalize(mat3(modelMatrix)*n);
  vO=position; vec4 e=viewMatrix*w;
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.POST_F = `
uniform float uKind;
varying vec3 vO;
void main() {
  vec3 N=normalize(vN),V=normalize(cameraPosition-vP); vec3 c=vec3(.62,.60,.56);
  if(uKind<.5) c=vO.y>.78&&vO.y<.92?vec3(.45,.03,.02):vec3(.60,.59,.56);
  else if(uKind<1.5) c=vO.y>.72&&vO.y<.88?vec3(.65):vec3(.62,.13,.025);
  else if(uKind<2.5) c=vO.y>.34&&vO.y<.50?vec3(.65):vec3(.62,.13,.025);
  else if(uKind>4.5) c=vec3(.04,.15,.36);
  else if(uKind>3.5) c=vec3(.55,.09,.02); c*=.7+.4*fbm(vP.xz*9.+vP.y*4.);
  c=mix(c,vec3(.17,.125,.08),smoothstep(.45,.0,vO.y+fbm(vP.xy*7.)*.3)*.6*step(uKind,1.5));
  vec3 o=lit(vP,N,V,c,.55,vec3(.04),.9,shadowAt(vP+N*.04),0.);
  gl_FragColor=vec4(air(o,vP),1.);
}
`;

  // ---------------------------------------------------------------- Tyre tracks
  G.MARK_V = `
attribute vec4 aM;
attribute float aK;
varying vec4 vM;
varying float vK;
void main() {
  vM=aM;
  vK=aK;
  vP=position;
  vN=vec3(0.,1.,0.); vec4 e=viewMatrix*vec4(position,1.);
  e.xyz*=.9988;
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.MARK_F = `
varying vec4 vM;
varying float vK;
uniform vec3 uDirt;
void main() {
  float x=vM.x,s=vM.y,k=vM.z;
  bool snow=vK>4.5&&vK<5.5; float e=abs(x); float n=vnoise(vP.xz*21.),n2=vnoise(vP.xz*6.);
  float tread=smoothstep(.25,.6,abs(fract(s*13.+step(0.,x)*.5)-.5)*2.);
  float a=(1.-smoothstep(.62,.98,e+(n-.5)*.35))*k*(.55+.45*n2); vec3 c; float open=1.; float r=.9;
  if(vK<1.5){ c=vec3(.008); a*=.75; }
  else if(snow){ c=mix(vec3(.55,.60,.68),vec3(.40,.37,.34),n2*.5); c*=.80+.2*tread; open=.75; a*=.85; r=.5; }
  else if(vK>5.5&&vK<6.5){ c=vec3(.75,.82,.86); a*=.5; }
  else { c=uDirt*(.50+.18*tread); open=.7; a*=.62; }
  c*=mix(1.,.6,uWet*(snow?0.:1.)); r=mix(r,.25,uWet); vec3 V=normalize(cameraPosition-vP);
  vec3 N=normalize(vec3((n-.5)*.35,1.,(vnoise(vP.zx*21.+5.)-.5)*.35));
  vec3 o=lit(vP,N,V,c,r,vec3(.03),open,shadowAt(vP+vec3(0.,.05,0.)),0.);
  gl_FragColor=vec4(air(o,vP),a*(1.-smoothstep(60.,130.,vZ)));
}
`;

  // ---------------------------------------------------------------- Sixteen puffs on one sheet: slope and thickness
  G.SMOKE_F = `
float puff(vec2 p,float k) {
  float r=length(p); float n=fbm6(p*1.7+k*13.),m=fbm(p*4.3+k*7.+n*2.);
  return smoothstep(1.,.12,r+(n-.5)*.95+(m-.5)*.42)*smoothstep(1.,.80,r);
}
void main() {
  vec2 g=vUv*4.; float k=floor(g.x)+floor(g.y)*4.; vec2 p=fract(g)*2.-1.; float a=puff(p,k),e=.05;
  vec2 s=vec2(puff(p-vec2(e,0.),k)-puff(p+vec2(e,0.),k),puff(p-vec2(0.,e),k)-puff(p+vec2(0.,e),k));
  gl_FragColor=vec4(sat(.5+s.x*1.6),sat(.5+s.y*1.6),0.,a);
}
`;

  // ---------------------------------------------------------------- Dust, snow, spray, and what the wheels throw
  G.PUFF_V = `
attribute vec4 aP, aQ, aV;
varying vec4 vQ;
varying vec2 vC;
varying float vG;
varying mat2 vTurn;
void main() {
  vQ=aQ;
  vC=position.xy;
  vG=aV.w; vec4 e=viewMatrix*vec4(aP.xyz,1.); float a=aQ.z*6.283+(aQ.z-.5)*aQ.x*1.5;
  if(aQ.w>9.5) a=0.;
  vTurn=mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 q=vTurn*position.xy; vec2 v=(viewMatrix*vec4(aV.xyz,0.)).xy;
  if(aQ.w>10.5) {
    float l=length(v); vec2 d=l>.1?v/l:vec2(0.,1.);
    q=d*position.y*(1.+l*.35)+vec2(-d.y,d.x)*position.x;
  }
  e.xy+=q*aP.w; vec4 w=vec4(aP.xyz,1.);
  vP=(vec4(e.xyz-viewMatrix[3].xyz,0.)*viewMatrix).xyz;
  vN=vec3(0.,1.,0.);
  vZ=-e.z;
  gl_Position=projectionMatrix*e;
}
`;
  G.PUFF_F = `
varying vec4 vQ;
varying vec2 vC;
varying float vG;
varying mat2 vTurn;
uniform sampler2D uSmoke;
uniform vec3 uDust;
uniform vec3 uDirt;
uniform float uThick;
void main() {
  vec3 V=normalize(cameraPosition-vP); float near=smoothstep(2.2,8.5,vZ);
  if(vQ.w>9.5) {
    float r=length(vC); float a=1.-smoothstep(.6,1.,r);
    if(a<.02) discard;
    vec3 c=vQ.w>11.5?vec3(.5):vQ.w>10.5?vec3(.85):uDirt*1.1;
    vec3 o=lit(vP,normalize(vec3(vC.x*.4,.9,vC.y*.2)+V*.5),V,c,.7,vec3(.04),.9,shadowAt(vP),.3);
    gl_FragColor=vec4(air(o,vP),a*(vQ.w>11.5?.45:.9)*smoothstep(1.,3.,vZ));
    return;
  }
  float k=floor(vQ.z*15.99); vec2 u=(vec2(mod(k,4.),floor(k/4.))+vC*.49+.5)/4.; vec4 t=texture2D(uSmoke,u);
  float a=t.a;
  if(a<.01) discard;
  float age=vQ.x; vec2 s=vTurn*((t.rg-.5)*2.2);
  vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 N=normalize(cr*s.x+cu*s.y+V*.55+vec3(0.,.25,0.));
  vec3 c=vQ.w>1.5?vec3(.62,.65,.66):vQ.w>.5?vec3(.88,.92,.96):uDust; float sh=mix(shadowAt(vP),1.,.12);
  float wrap=sat(dot(N,uSun)*.5+.5); float thru=hg(dot(-V,uSun),.55)*3.4*exp(-a*1.1)+wrap*.62;
  vec3 o=c*(uSunC*sh*thru/PI+skyFrom(N)*.95+uGroundC*.25); vec3 g;
  o+=lampsAt(vP,normalize(uF*sign(dot(vP-uCar,uF))+N*.5),V,0.,g)*c*.34; float ground=smoothstep(.0,.38,vP.y-vG);
  a*=vQ.y*(1.-age)*(1.-age*.4)*smoothstep(0.,.07,age)*ground*mix(.10,1.,near)*uThick;
  gl_FragColor=vec4(air(o,vP),min(a,.96));
}
`;

  // ---------------------------------------------------------------- The sky on screen
  G.DOME_V = `
void main() {
  vP=position;
  vN=normal;
  vZ=1.;
  gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
}
`;
  G.DOME_F = `
void main() {
  vec3 d=normalize(vP); vec3 c=pano(normalize(vec3(d.x,max(d.y,.012),d.z)),0.);
  float s=smoothstep(.99990,.99996,dot(d,uSun)); c+=uSunC*s*8.*smoothstep(-.02,.02,uSun.y);
  gl_FragColor=vec4(min(c,vec3(60.)),.35);
}
`;

  // ---------------------------------------------------------------- Glow: smaller and smaller pictures, blurred
  G.DOWN_F = `
uniform sampler2D tIn;
uniform vec2 uPx;
uniform float uFirst;
void main() {
  vec3 c=vec3(0.);
  for(int i=0;i<4;i++) {
    vec2 o=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.)*uPx; vec3 q=min(textureLod(tIn,vUv+o,0.).rgb,vec3(24.));
    if(!(q.r+q.g+q.b>=0.)) q=vec3(0.);
    if(uFirst>.5){ q/=1.+lum(q)*.25; }
    c+=q;
  }
  gl_FragColor=vec4(c*.25,1.);
}
`;
  G.BLUR_F = `
uniform sampler2D tIn;
uniform vec2 uPx;
void main() {
  vec3 c=vec3(0.); float w=0.;
  for(int i=-5;i<=5;i++){ float k=exp(-float(i*i)/11.); c+=textureLod(tIn,vUv+uPx*float(i),0.).rgb*k; w+=k; }
  gl_FragColor=vec4(c/w,1.);
}
`;

  // ---------------------------------------------------------------- Beams of sun between the trees
  G.RAYS_F = `
uniform sampler2D tIn, tDepth;
uniform vec2 uSpot;
void main() {
  vec2 s=uSpot-vUv; vec3 c=vec3(0.); float k=1.; float j=hash2(gl_FragCoord.xy);
  for(int i=0;i<36;i++) {
    vec2 u=vUv+s*(float(i)+j)/36.*.92; float far=step(.99999,textureLod(tDepth,u,0.).r);
    vec3 q=textureLod(tIn,u,0.).rgb;
    c+=min(q,vec3(9.))*far*k*exp(-dot((u-uSpot)*vec2(uRes.x/uRes.y,1.),(u-uSpot)*vec2(uRes.x/uRes.y,1.))*9.);
    k*=.965;
  }
  gl_FragColor=vec4(c/20.,1.);
}
`;

  // ---------------------------------------------------------------- The lamps of the car in damp air
  G.BEAMS_F = `
uniform sampler2D tDepth;
uniform mat4 uInv;
uniform float uBeam;
void main() {
  vec4 q=uInv*vec4(vec3(vUv,texture2D(tDepth,vUv).r)*2.-1.,1.); vec3 P=q.xyz/q.w,d=P-cameraPosition;
  float l=length(d);
  d/=l; vec3 o=uCar+uF*1.95+uUp*.30; vec3 m=o+uF*15.; float b=dot(m-cameraPosition,d);
  float h=17.*17.-dot(m-cameraPosition,m-cameraPosition)+b*b;
  if(h<=0.||uBeam<=0.){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
  h=sqrt(h); float t0=max(b-h,0.),t1=min(b+h,l); vec3 c=vec3(0.); float ds=(t1-t0)/22.;
  if(ds>0.) for(int j=0;j<22;j++) {
    float i=float(j); vec3 p=cameraPosition+d*(t0+(i+hash2(gl_FragCoord.xy+i))*ds); vec3 v=p-o; float r2=dot(v,v);
    v/=sqrt(r2); float f=dot(v,uF);
    if(f<=0.) continue;
    float a=atan(dot(v,uR),f),e=asin(clamp(dot(v,uUp),-1.,1.)); float far=0.;
    for(int k=0;k<4;k++){ float z=(float(k)-1.5)*.10; far+=exp(-sq((a-z)/.06)-sq((e+.012)/.05)); }
    far=far*6.+exp(-sq(a/.5)-sq((e+.10)/.16))*1.2;
    c+=vec3(1.,.90,.72)*far/(r2+3.)*ds*(.45+1.1*vnoise(p.xz*1.3+p.y*1.7+uTime*.6));
  }
  gl_FragColor=vec4(c*uBeam*uLamps,1.);
}
`;

  // ---------------------------------------------------------------- The last step: movement, glow, lens and film. `lens` and `grade` come from the look, between these two
  G.FINAL = `
uniform sampler2D tIn, tDepth, tB0, tB1, tB2, tB3, tRays, tBeams;
uniform mat4 uInv, uWas;
uniform float uExposure, uBloom, uRays, uShutter, uRain;
float depthAt(vec2 u){ return textureLod(tDepth,u,0.).r; }
vec3 placeAt(vec2 u,float z){ vec4 p=uInv*vec4(vec3(u,z)*2.-1.,1.); return p.xyz/p.w; }
vec3 sat3(vec3 c){ return clamp(c,0.,1.); }
vec3 film(vec3 x){ x*=.62; return sat3((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14)); }
`;
  G.LAST = `
vec3 scene(vec2 u) {
  float z=depthAt(u); vec4 c0=texture2D(tIn,u); vec3 c=c0.rgb;
  if(uShutter>0.) {
    vec3 P=placeAt(u,z); vec4 q=uWas*vec4(P,1.); vec2 v=(u-(q.xy/q.w*.5+.5))*uShutter; float l=length(v);
    v*=min(1.,.045/max(l,1e-5));
    if(c0.a>.02&&l>.0006) {
      float j=hash2(gl_FragCoord.xy+fract(uTime)*61.)-.5; vec3 s=c; float w=1.;
      for(int i=0;i<9;i++) {
        vec4 t=textureLod(tIn,u+v*((float(i)+.5+j)/9.-.5)*c0.a,0.); float k=step(.02,t.a);
        s+=t.rgb*k;
        w+=k;
      }
      c=s/w;
    }
  }
  return c;
}
void main() {
  vec2 u=lens(vUv); vec3 c=scene(u);
  c+=(texture2D(tB0,u).rgb*.30+texture2D(tB1,u).rgb*.28+texture2D(tB2,u).rgb*.24+texture2D(tB3,u).rgb*.18)*uBloom;
  c+=texture2D(tRays,u).rgb*uRays+texture2D(tBeams,u).rgb; c*=uExposure; c=grade(c,vUv,u);
  gl_FragColor=vec4(pow(sat3(c),vec3(1./2.2)),1.);
}
`;
})();
