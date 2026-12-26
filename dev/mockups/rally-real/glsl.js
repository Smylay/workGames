// What every shader of the realistic looks shares: noise, the baked sky, shadows, light, lamps and air.
// All light is linear. The sun gives uSunC, the sky gives what was baked into uPano (and uSH, its average by direction).
(() => {
  const COMMON = `
  precision highp float; precision highp sampler2DArray;
  uniform float uTime; uniform vec3 uSun, uSunC, uCar, uF, uR, uUp; uniform vec2 uRes; uniform float uBrake, uSpeed, uLamps, uWet, uAir, uAirH, uAirG, uAirD, uSnowing;
  uniform sampler2D uShN, uShF, uPano; uniform mat4 uShNM, uShFM; uniform vec3 uSH[9]; uniform vec3 uGroundC;
  #define PI 3.14159265
  float sat(float x){ return clamp(x,0.,1.); }
  float hash1(float n){ return fract(sin(n*127.1)*43758.5453); }
  float hash2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); a*=.5; } return s/.9375; }
  float fbm6(vec2 p){ float a=.5,s=0.; for(int i=0;i<7;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+vec2(17.1,9.2); a*=.5; } return s; }
  float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
  float hg(float c,float g){ float k=1.+g*g-2.*g*c; return (1.-g*g)/(4.*PI*k*sqrt(k)); }
  vec2 panoUV(vec3 d){ return vec2(atan(d.z,d.x)/(2.*PI)+.5, acos(clamp(d.y,-1.,1.))/PI); }
  vec3 pano(vec3 d,float lod){ vec2 u=panoUV(d); u.y=clamp(u.y,exp2(lod)/1024.,1.-exp2(lod)/1024.); return textureLod(uPano,u,lod).rgb; }
  vec3 skyFrom(vec3 n){ return max(vec3(0.),uSH[0]+uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x+uSH[4]*n.x*n.y+uSH[5]*n.y*n.z+uSH[6]*(3.*n.z*n.z-1.)+uSH[7]*n.x*n.z+uSH[8]*(n.x*n.x-n.y*n.y)); }
  #ifdef FRAG
  float tap(sampler2D t,vec2 u,float z){ return step(z,texture2D(t,u).r); }
  float soft(sampler2D t,vec3 s,float r,float b){ float a=6.283*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))); float k=0.; for(int i=0;i<8;i++){ float q=sqrt((float(i)+.5)/8.)*r,e=a+float(i)*2.39996; k+=tap(t,s.xy+vec2(cos(e),sin(e))*q,s.z-b); } return k/8.; }
  float shadowAt(vec3 p){ vec3 n=(uShNM*vec4(p,1.)).xyz*.5+.5; float e=max(abs(n.x-.5),abs(n.y-.5)); vec3 f=(uShFM*vec4(p,1.)).xyz*.5+.5; float g=max(abs(f.x-.5),abs(f.y-.5));
    float far=g<.5?mix(soft(uShF,f,.0011,.0011),1.,smoothstep(.42,.5,g)):1.; if(e>.5) return far; return mix(min(soft(uShN,n,.0012,.0009),far),far,smoothstep(.44,.5,e)); }
  // the lamps of the car: four long beams and a wide low one ahead, red behind
  vec3 lampsAt(vec3 P,vec3 N,vec3 V,float gloss,out vec3 glint){ glint=vec3(0.); if(uLamps<=0.) return vec3(0.); vec3 o=uCar+uF*1.75+uUp*.30; vec3 l=o-P; float d=length(l); l/=d; float c=dot(-l,uF),r=dot(-l,uR),u=dot(-l,uUp);
    float a=atan(r,c),e=asin(clamp(u,-1.,1.)); float far=0.; for(int i=0;i<4;i++){ float q=(float(i)-1.5)*.10; far+=exp(-pow((a-q)/.085,2.)-pow((e+.012)/.040,2.)); }
    float wide=exp(-pow(a/.62,2.))*smoothstep(.02,-.07,e)*smoothstep(-.60,-.10,e); vec3 k=(vec3(1.,.93,.80)*far*2300.+vec3(1.,.90,.74)*wide*330.)*step(0.,c)/(d*d+14.);
    vec3 s=uCar-uF*1.9+uUp*.25; vec3 m=s-P; float t=length(m); m/=t; vec3 red=vec3(1.,.028,.012)*(.5+uBrake*3.2)*smoothstep(-.15,.7,dot(m,uF))/(t*t+.6);
    vec3 h=normalize(l+V); glint=k*pow(max(dot(N,h),0.),mix(18.,160.,gloss))*mix(.25,3.2,gloss)+red*pow(max(dot(N,normalize(m+V)),0.),40.)*3.*gloss; return (k*max(dot(N,l),0.)+red*(.25+.75*max(dot(N,m),0.)))*uLamps; }
  // what a surface mirrors: the sky, and below it the dark wood on both sides of the road
  vec3 around(vec3 R,float rough){ float s=abs(dot(normalize(R.xz+1e-4),uR.xz)); float a=atan(R.z,R.x); float h=.05+.42*smoothstep(.06,.75,s)+(.05+.10*s)*(vnoise(vec2(a*26.,2.))-.4)+.04*vnoise(vec2(a*90.,5.)); float w=.015+rough*.40; return mix(uGroundC*vec3(.34,.38,.32)+skyFrom(vec3(0.,1.,0.))*.035,pano(R,1.+rough*6.5),smoothstep(h-w,h+w,R.y)); }
  // light on something. rough 0 to 1, f0 how much it mirrors head on, open 0 to 1 how much sky it sees, thin: light through it
  vec3 lit(vec3 P,vec3 N,vec3 V,vec3 alb,float rough,vec3 f0,float open,float sh,float thin){
    float nl=max(dot(N,uSun),0.),nv=max(dot(N,V),.02); vec3 H=normalize(uSun+V); float nh=max(dot(N,H),0.),vh=max(dot(V,H),0.); float a=max(rough*rough,.004),a2=a*a; float k=nh*nh*(a2-1.)+1.; float D=a2/(PI*k*k); float G=.5/mix(2.*nl*nv,nl+nv,a); vec3 F=f0+(1.-f0)*pow(1.-vh,5.);
    vec3 sun=uSunC*sh; vec3 c=sun*(alb*nl/PI*(1.-F)+D*G*F*nl); c+=sun*alb*thin*(max(dot(-N,uSun),0.)*.55+hg(dot(-V,uSun),.62)*1.6)/PI*vec3(1.05,1.12,.55);
    vec3 E=skyFrom(N)*open+uGroundC*max(0.,.5-.5*N.y)*open; c+=alb*E*(1.-f0);
    vec3 R=reflect(-V,N); R.y=abs(R.y)+.02; vec3 Fr=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-nv,5.); c+=around(normalize(R),rough)*Fr*mix(open*open,open,rough)*(1.-rough*.55);
    vec3 g; vec3 L=lampsAt(P,N,V,1.-rough,g); return c+L*alb/PI+g*(f0+.02); }
  // air between the eye and P: thicker low down, and the colour of the sky behind it
  vec3 air(vec3 c,vec3 P){ vec3 d=P-cameraPosition; float l=length(d); d/=l; float h=max(uAirH,1e-3); float y0=cameraPosition.y-uAirG,y1=P.y-uAirG; float m=abs(y1-y0)<.05?exp(-y0/h):h*(exp(-y0/h)-exp(-y1/h))/(y1-y0); float t=exp(-uAir*max(l-uAirD,0.)*clamp(m,0.,3.)); 
    vec3 s=pano(normalize(vec3(d.x,max(d.y,0.)*.6+.035,d.z)),4.5); s+=uSunC*hg(dot(d,uSun),.78)*.055; return mix(s,c,t); }
  #endif
  `;
  const VARY = `varying vec3 vP; varying vec3 vN; varying float vZ;`;
  window.GLSL2 = { COMMON, VARY };
})();
