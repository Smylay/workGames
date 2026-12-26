// Scratchboard: a night stage. Black, and whatever the headlights scratch out of it.
window.LOOKS.scratch = {
  sun: [0.5, 0.42, -0.72], moon: [0.08, 0.3, 0.99], photoSun: [-0.75, 0.5, 0.42], // a spectator's flash
 
  billboard: false, treeWide: 1,
  plate(g) { g.fillStyle = '#0b0a0a'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#f4ecd8'; g.lineWidth = 9; g.strokeRect(12, 12, 232, 232); g.fillStyle = '#f4ecd8'; g.font = '200px "Scratch", Impact'; g.textAlign = 'center'; g.fillText('27', 128, 200); },
  treeShape(THREE) {
    const q = []; // ragged tiers of a spruce
    for (let i = 0; i < 6; i++) { const y = 0.13 + i * 0.135, r = 0.235 * (1 - i / 6.6); q.push([r * 0.28, y + 0.03], [r, y], [r * 0.97, y + 0.012]); }
    q.push([0, 0.985]);
    return new THREE.LatheGeometry([[0, 0], [0.022, 0], [0.02, 0.15], ...q].map(([x, y]) => new THREE.Vector2(x, y)), 11);
  },
  common: `
  const vec3 BLACK=vec3(.038,.035,.040), IVORY=vec3(.965,.935,.86), AMBER=vec3(1.,.80,.42), REDL=vec3(1.,.16,.08);
  // strokes at an even spacing on the screen whatever the distance: t is how much of the black is scratched away
  float hatch(float x,float along,float t,float gap){ float px=max(fwidth(x),1e-6); float want=uRes.x/1600.*gap; float L=log2(1./(px*want)); float f=floor(L),b=L-f; float k=exp2(f); float S=1./(k*px); 
    float u=x*k; float i1=floor(u+.5),i2=floor(u); float d1=abs(u-i1)*S,d2=abs(u-i2-.5)*S; float j1=vnoise(vec2(along,i1*7.13+f*3.)),j2=vnoise(vec2(along+9.,i2*5.71+f*3.)); float c=uRes.x/1600.;
    float h1=(t*want*.62-(1.-smoothstep(.0,.55,j1+t*.75-.22))*want)*1.,h2=(t*want*.62-(1.-smoothstep(.0,.55,j2+t*.75-.22))*want)*b; 
    h1=min(h1,S*(.5-.25*b)*.86); h2=min(h2,S*.25*b*.86);
    return max(smoothstep(-.6*c,.6*c,h1-d1)*step(.02,t),smoothstep(-.6*c,.6*c,h2-d2)*step(.02,t)*step(.05,b)); }
  float beam(vec3 p,vec3 n){ vec3 v=p-(uCar+uF*2.2+vec3(0.,.25,0.)); float D=length(v); vec3 q=v/D; float ca=dot(q,normalize(uF+vec3(0.,-.03,0.))); float nl=pow(max(dot(n,-q),0.)+.05,.42);
    return (smoothstep(.80,.975,ca)*1.35/(1.+D*D*.00055)+smoothstep(.15,.9,ca)*.5/(1.+D*D*.012))*nl; }
  float tailGlow(vec3 p){ vec3 v=p-(uCar-uF*2.2+vec3(0.,.2,0.)); float D=length(v); return (.45+.75*uBrake)*smoothstep(-.35,.5,dot(v/D,-uF))/(1.+D*D*.22); }
  vec3 scratchy(float s,float bm,float red){ vec3 c=mix(IVORY,AMBER,sat(bm*.55)); c=mix(c,REDL,sat(red*1.9-bm)); return mix(BLACK,c,s); }`,
  ground: `
  vec3 ground(vec3 p,vec3 n,float sh){
    float d=vRoad.x,s=vRoad.y,hw=vRoad.z,a=abs(d),cold=vB.w,x=a-hw+(vnoise(p.xz*1.7)-.5)*.35;
    float bm=beam(p,n),red=tailGlow(p); float moon=(max(dot(normalize(vec3(n.x*2.,n.y,n.z*2.)),uSun),0.)*.60*mix(.45,1.,sh)+.05); float fog=1.-smoothstep(90.,320.,vZ);
    float T=moon*mix(.55,1.25,cold)*mix(.55,1.,fog)+bm+red*.8; 
    // grass: short upright nicks
    vec2 g=p.xz*vec2(3.,3.); float grass=hatch(p.x*.8+p.z*.6+(fbm(p.xz*.5)-.5)*2.4,(p.z*.8-p.x*.6)*1.7,sat(T*.50),6.5);
    // snow: long soft strokes that follow the ground, most of the black gone
    float sn=hatch(p.y*2.2+(fbm(p.xz*.12)-.5)*5.+p.x*.12,(p.x+p.z)*.35,sat(T*1.25),7.);
    float land=mix(grass,sn,step(.5,cold+(vnoise(p.xz*.7)-.5)*.5));
    // the road
    float base=sat(T*.9);
    float tar=hatch(d*1.,s*.18,sat(T*.55),6.); float wet=hatch(s*.5,d*.6,sat(T*.35)+pow(bm,2.)*.4,9.);
    float hard=hatch(d+(vnoise(vec2(s*.4,d))-.5)*.3,s*.55,sat(T*.72),6.);
    float gr; { float z=0.; for(int k=0;k<2;k++){ float sc=k==0?3.2:5.6; vec2 e=vec2(s,d)*sc+float(k)*4.7; vec2 i=floor(e); vec2 o=hash22(i)-.5; vec2 f=fract(e)-.5-o*.5; float an=hash2(i+8.)*3.14; f=vec2(f.x*cos(an)+f.y*sin(an),-f.x*sin(an)+f.y*cos(an)); float w=fwidth(e.x)+fwidth(e.y); float l=1.-smoothstep(.09,.09+w*.7,length(vec2(max(abs(f.x)-.20,0.),f.y+f.x*f.x*1.2))); z=max(z,l*step(hash2(i+2.),T*1.4)*(1.-smoothstep(.5,1.3,w))); } gr=max(z,hatch(d+(vnoise(vec2(s*.8,d*2.))-.5)*.5,s*.9,sat(T*.42),7.)); }
    float md=hatch(d*1.2+(fbm(vec2(s,d)*.9)-.5)*4.,s*.4,sat(T*.6),7.);
    float sw=hatch(s*.8+(fbm(vec2(s,d)*.35)-.5)*3.,d*.5,sat(T*1.30),7.);
    float ic=hatch(d*.7,s*.05,sat(T*.35+bm*.6),8.);
    float r=tar*vA.x+wet*vA.y+hard*vA.z+gr*vA.w+md*vB.x+sw*vB.y+ic*vB.z;
    float o=mix(r,land,step(0.,x)); float e=1.-smoothstep(.0,fwidth(a)*1.2+.05,abs(x)-.03); o=max(o*(1.-e),e*sat(T*1.6-.15)*step(.3,vnoise(vec2(s*1.5,sign(d)*4.))));
    return scratchy(o,bm*1.4,red); }`,
  thing: `
  vec3 thing(vec3 p,vec3 n,float k,vec3 o,float sh){
    if(k>2.5&&k<3.5) return vec3(1.,.95,.80); if(k>3.5&&k<4.5) return mix(vec3(.62,.05,.03),vec3(1.,.20,.10),uBrake);
    float l=max(dot(n,uSun),0.)*sh; vec3 V=normalize(cameraPosition-p); float rim=pow(1.-max(dot(n,V),0.),2.); float red=k<9.5?0.:tailGlow(p); float bm=k<9.5?0.:beam(p,n)*2.5; float T=.10+l*.95+rim*.20+bm;
    float white=k<.5?(o.x*.55+o.y>.62&&o.y<1.33?.30:1.):k<1.5?.10:k<2.5?.06:k<5.5?.16:k<6.5?1.1:k<8.5?.42:k<9.5?.8:1.2; if(k>6.5&&k<7.5) return texture2D(uPlate,vUv).rgb*(.35+.65*sat(T*1.4));
    float x=abs(n.y)>.6?o.x*1.+o.z*.15:(abs(n.x)>.6?o.y*1.2+o.z*.2:o.y*1.+o.x*.25); float al=abs(n.y)>.6?o.z:(abs(n.x)>.6?o.z:o.x); if(k>9.5){ x=p.y*2.; al=p.x+p.z; } if(k>4.5&&k<5.5){ x=length(o.xy)*2.; al=atan(o.y,o.x); }
    float s=hatch(x,al*2.,sat(T*white+.03),5.); float crease=smoothstep(.25,.55,length(fwidth(n))); if(k<9.5) s=max(s*(1.-crease),crease*(.55+.45*sat(T))); 
    if(k>1.5&&k<2.5&&false) s=0.; return scratchy(s,bm,red); }`,
  tree: `
  vec4 tree(vec3 p,vec3 n,vec3 o,vec2 uv,float seed,float cold,float sh){
    float bm=beam(p,normalize(n+vec3(0.,.3,0.)))*1.5,red=tailGlow(p); float l=max(dot(n,uSun),0.); vec3 V=normalize(cameraPosition-p); float T=l*.60+.035+bm+red*.6; float an=atan(o.z,o.x); float fog=1.-smoothstep(100.,320.,vZ)*.6;
    float up=n.y>.1?1.:.35; float s=hatch(an*1.9+o.y*3.+(vnoise(vec2(an*5.,o.y*30.))-.5)*.5,o.y*26.,sat(T*mix(.62,.95,cold)*up*fog),6.); return vec4(scratchy(s,bm,red),1.); }`,
  sky: `
  vec3 sky(vec3 d){ vec3 M=normalize(vec3(uMoon.x,.27,uMoon.z)); vec3 X=normalize(cross(vec3(0.,1.,0.),M)),Y=cross(M,X); vec2 q=vec2(dot(d,X),dot(d,Y))/max(.05,1.+dot(d,M))*2.; float r=length(q),a=atan(q.y,q.x); float px=fwidth(r);
    float s=0.; float R=.062; float disc=1.-smoothstep(R-px,R+px,r); float ray=hatch(a*4.,r*7.,sat(.52*exp(-(r-R)*2.6))*step(R*1.18,r),8.); 
    float crat=smoothstep(.52,.60,fbm(q*27.+3.)); s=max(ray,disc*(1.-crat*.75*step(.5,fract((q.x+q.y)*110.))));
    vec2 g=vec2(atan(d.z,d.x)*26.,d.y*30.); vec2 i=floor(g); vec2 f=fract(g)-.5-(hash22(i)-.5)*.6; float h=hash2(i+1.7); float sz=.05+.16*fract(h*37.); float w=fwidth(g.y)*.9; float st=max((1.-smoothstep(w*.3,w,abs(f.x)))*step(abs(f.y),sz),(1.-smoothstep(w*.3,w,abs(f.y)))*step(abs(f.x),sz*.7)); s=max(s,st*step(.80,h)*step(.10,d.y)*step(.35,r));
    return mix(BLACK,IVORY,s); }`,
  mark: `
  vec4 mark(float x,float s,float k,float age,float kind,vec3 p){ // cut clean through, with a bright burr on each side
    float e=abs(x); float n=vnoise(vec2(s*4.,x)); float bm=beam(p,vec3(0.,1.,0.)),red=tailGlow(p); float burr=smoothstep(.62,.70,e)*(1.-smoothstep(.82,.92,e))*step(.28,n); vec3 c=mix(BLACK,mix(IVORY,REDL,sat(red*1.6)),burr*.95); return vec4(c,(1.-smoothstep(.9,1.,e))*smoothstep(.15,.5,k)*(1.-smoothstep(40.,110.,vZ))); }`,
  puff: `
  vec4 puff(vec2 q,float age,float k,float seed,float kind,vec3 p){
    float r=length(q); float red=tailGlow(p)*1.5; vec3 c=mix(IVORY,REDL,sat(red*1.7)); if(kind>9.5) return vec4(c,(1.-smoothstep(.4,.6,r))*smoothstep(3.,5.,vZ));
    float a=atan(q.y,q.x)+seed*6.28; float edge=.80+.12*sin(a*5.+seed*20.)+.08*sin(a*11.); float T=(1.-smoothstep(.1,1.,r/edge))*k*(1.-age)*1.05*(.45+.55*sat(q.y*.8+.4)+red*.5); float sp=r*2.6+a*.33+(vnoise(q*4.+seed*9.)-.5)*.6; float s=hatch(sp*.7,a*3.,sat(T*.72),6.); 
    float near=clearView(); float body=(1.-smoothstep(.55,.95,r/edge))*(1.-age)*k; return vec4(mix(BLACK,c,s),max(s*mix(.16,1.,near)*smoothstep(3.,5.,vZ),body*.55*near)); }`,
};
