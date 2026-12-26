// The five looks. Each is an hour, a sky, a lens, a film and a car; what they stand on is the same (engine.js).
(() => {
  const L = (window.LOOKS2 = window.LOOKS2 || {});
  const at = (azimuth, height) => { const a = (azimuth * Math.PI) / 180, h = (height * Math.PI) / 180; return [Math.cos(h) * Math.cos(a), Math.sin(h), Math.cos(h) * Math.sin(a)]; };
  // grain that is finest in the middle greys, and the darker corners of a real lens
  const TOOLS = `
    float speck(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    vec3 grain(vec3 c,vec2 v,float k){ vec2 p=v*uRes*1100./uRes.y; float t=mod(floor(uTime*24.),64.); float a=speck(floor(p)+t*7.),b=speck(floor(p*.5)+t*3.+31.); float l=lum(c); return c*(1.+((a-.5)*.7+(b-.5)*.5)*k*(1.-.75*l)); }
    float corners(vec2 v,float k){ vec2 q=(v-.5)*vec2(1.,.82); return 1.-k*smoothstep(.10,.62,dot(q,q)*1.9); }
    vec3 vivid(vec3 c,float s){ return max(vec3(0.),mix(vec3(lum(c)),c,s)); }
  `;
  const HAZE_SKY = (low, mid, high, glow, tight) => `vec3 airlight(vec3 d){ vec3 s=normalize(uSun); float y=max(d.y,0.); float c=max(dot(d,s),0.); vec3 k=mix(vec3(${low}),vec3(${mid}),smoothstep(.0,.16,y)); k=mix(k,vec3(${high}),smoothstep(.08,.75,y)); float side=dot(normalize(d.xz+1e-4),normalize(s.xz+1e-4))*.5+.5; k*=mix(.62,1.12,side); return k+vec3(${glow})*(pow(c,5.)*.35+pow(c,${tight})*1.6); }`;

  // The last hour of the day, always.
  L.sun = {
    name: 'Low Sun', sun: at(84, 7.5), sunC: [15.5, 8.6, 3.9],
    sky: HAZE_SKY('1.05,.68,.42', '.62,.60,.62', '.17,.27,.46', '1.25,.68,.27', '60.'),
    cloud: [0.46, 0.34, 0.42, 1.3], cloudC: [1.5, 0.98, 0.66], cloudD: [0.34, 0.31, 0.36], haze: [1.10, 0.74, 0.47], ridge: 1, ridgeAir: 0.5, floorC: [0.20, 0.155, 0.10],
    air: [0.0040, 24], exposure: 1.02, onSnow: 0.80, bloom: 0.14, rays: 0.36, shutter: 0.32, rim: [0.62, 0.63, 0.65], mud: 0.85, dust: [0.60, 0.47, 0.33],
    livery: { plan: 'sweep', base: '#e9e7e1', a: '#0f3d63', b: '#e2571c', ink: '#0d1b28', ink2: '#f2efe6', ink3: '#0d1b28', ink4: '#f2efe6', number: '14' },
    grade: `${TOOLS} vec3 grade(vec3 c,vec2 v,vec2 u){ c*=corners(v,.42); c*=vec3(1.03,1.,.95); c=film(c); c=mix(c,c*c*(3.-2.*c),.20); float l=lum(c); c+=vec3(.004,.008,.022)*(1.-smoothstep(0.,.35,l)); c=vivid(c,1.12); return grain(c,v,.05); }`,
  };

  // The same place as a photographer in the eighties brought it home, on slide film, with the captions of the evening broadcast.
  L.film = {
    name: 'Slide Film', sun: at(-48, 31), sunC: [10.8, 9.5, 7.7],
    sky: HAZE_SKY('.80,.90,.98', '.42,.62,.86', '.10,.25,.56', '.7,.62,.5', '40.'),
    cloud: [0.50, 0.20, 0.50, 7.1], cloudC: [2.0, 1.93, 1.82], cloudD: [0.50, 0.58, 0.70], haze: [0.60, 0.72, 0.84], ridge: 1, ridgeAir: 0.75, floorC: [0.30, 0.255, 0.19],
    air: [0.0026, 40], exposure: 0.84, onSnow: 0.62, bloom: 0.12, rays: 0, shutter: 0.3, rim: [0.74, 0.74, 0.72], mud: 0.75, dust: [0.60, 0.49, 0.36],
    livery: { plan: 'works', base: '#f1eee4', a: '#c3160f', b: '#e9a90c', ink: '#f6f2e6', ink2: '#f6f2e6', ink3: '#b3130d', ink4: '#f6f2e6', number: '7' },
    lens: 'vec2 lens(vec2 u){ vec2 q=u-.5; return .5+q*(1.-.030*(.5-dot(q,q)*2.)); }',
    grade: `${TOOLS} vec3 grade(vec3 c,vec2 v,vec2 u){ vec2 q=u-.5; float k=dot(q,q); vec3 h=(texture2D(tB1,u).rgb+texture2D(tB2,u).rgb)*uExposure; c+=vec3(1.,.20,.05)*max(lum(h)-.75,0.)*.22; c*=corners(v,.72);
      c=pow(max(c,0.),vec3(1.06,1.02,1.))*vec3(1.05,1.,.93); c=film(c*1.04); vec3 s=c*c*(3.-2.*c); c=mix(c,s,.72); c=vivid(c,1.27);
      float l=lum(c); c=mix(c,c*vec3(.72,1.02,1.14)+vec3(.0,.007,.014),(1.-smoothstep(.0,.30,l))*.85); c=mix(c,c*vec3(1.05,1.01,.90),smoothstep(.45,.95,l)); return grain(c,v,.20); }`,
  };

  // Rain. The country goes grey and the car does not.
  L.slate = {
    name: 'Slate', sun: at(20, 48), sunC: [1.15, 1.2, 1.28],
    sky: `vec3 airlight(vec3 d){ float y=max(d.y,0.); return mix(vec3(.60,.645,.69),vec3(.36,.40,.45),smoothstep(0.,.6,y))*1.5; }`,
    cloud: [0.78, 0.55, 0.62, 3.3], cloudC: [0.92, 0.98, 1.06], cloudD: [0.30, 0.335, 0.38], haze: [0.72, 0.78, 0.83], ridge: 1.15, ridgeAir: 1.15, floorC: [0.12, 0.125, 0.13],
    air: [0.0085, 60], exposure: 1.12, bloom: 0.20, rays: 0, shutter: 0.35, lamps: 0.6, beam: 0.35, wet: 0.95, rain: 1, rim: [0.045, 0.045, 0.05], mud: 0.62, dust: [0.5, 0.52, 0.53], dirt: [0.115, 0.095, 0.075], thick: 0.8,
    livery: { plan: 'plain', base: '#f3b50a', a: '#17191c', b: '#f4f4f0', ink: '#f3b50a', ink2: '#17191c', ink3: '#17191c', ink4: '#17191c', number: '31' },
    // drops that sit on the glass and bend what is behind them, and a few that run
    lens: `float drop(vec2 p,float i){ vec2 id=floor(p); float r=hash2(id+i*11.); if(r<.87) return 0.; float t=uTime*.22+r*37.; float life=fract(t); vec2 at=.3+.4*vec2(hash2(id+floor(t)*1.7+3.),hash2(id+floor(t)*2.3+8.)); vec2 q=fract(p)-at; q+=(vec2(vnoise(p*5.+i),vnoise(p*5.+9.))-.5)*.10; q.y*=q.y>0.?.75:1.; float R=(.06+.12*hash2(id+5.))*smoothstep(1.,.5,life)*smoothstep(0.,.04,life); return smoothstep(R,0.,length(q)); }
      vec2 lens(vec2 u){ if(uPhoto>.5) return u; vec2 a=vec2(uRes.x/uRes.y,1.); vec2 o=vec2(0.); for(int i=0;i<2;i++){ float s=9.+float(i)*8.; vec2 p=u*a*s+float(i)*3.7; float e=.02; float h=drop(p,float(i)); o+=vec2(drop(p+vec2(e,0.),float(i))-h,drop(p+vec2(0.,e),float(i))-h)/e/s*.035; } return clamp(u+o,.002,.998); }`,
    grade: `${TOOLS} float streaks(vec2 v){ vec2 a=vec2(uRes.x/uRes.y,1.); float o=0.; for(int i=0;i<3;i++){ float s=26.+float(i)*19.; vec2 p=v*a; p.x+=p.y*(.05+.02*float(i))+float(i)*.37; p*=vec2(s,s*.085); p.y+=uTime*(3.6+float(i)*.7)+hash1(floor(p.x)+float(i)*9.)*7.; vec2 id=floor(p); vec2 f=fract(p); float r=hash2(id+float(i)*5.); o+=step(.74,r)*smoothstep(.5,.0,abs(f.x-.5)*(5.+float(i)))*smoothstep(0.,.3,f.y)*smoothstep(1.,.55,f.y)*(.50-.12*float(i)); } return o; }
      vec3 grade(vec3 c,vec2 v,vec2 u){ float r=streaks(v); c=mix(c,vec3(.80,.86,.92)*(.55+.45*lum(texture2D(tB2,u).rgb*uExposure)),r*.20); c*=corners(v,.40); c=film(c*vec3(.98,1.,1.03)); 
        float hot=max(c.r-c.b,0.); float own=smoothstep(.38,.64,hot/max(c.r,.001))*smoothstep(.02,.14,hot); vec3 g=vec3(lum(c))*vec3(.94,1.,1.07); c=mix(mix(g,c,.26),vivid(c,1.12),own); c=mix(c,c*c*(3.-2.*c),.42); return grain(c,v,.07); }`,
  };

  // After sunset. The sky still has light, the wood has none, and the car brings its own.
  L.blue = {
    name: 'Blue Hour', sun: at(60, 74), sunC: [0.42, 0.60, 1.02],
    sky: `vec3 airlight(vec3 d){ float y=max(d.y,0.); vec2 w=vec2(cos(1.45),sin(1.45)); float side=dot(normalize(d.xz+1e-4),w)*.5+.5; vec3 k=mix(vec3(.085,.17,.38),vec3(.020,.050,.155),smoothstep(.03,.75,y)); k=mix(k,vec3(.92,.42,.22),exp(-y*17.)*pow(side,3.)*.80); k=mix(k,vec3(.50,.33,.42),exp(-y*7.)*pow(side,2.)*.42); vec2 q=floor(d.xz/(d.y+.4)*210.); k+=step(.9982,hash2(q))*smoothstep(.25,.7,y)*vec3(.35,.4,.5)*hash2(q+4.); return k; }`,
    cloud: [0.42, 0.30, 0.46, 5.2], cloudC: [0.16, 0.15, 0.24], cloudD: [0.050, 0.070, 0.15], haze: [0.20, 0.22, 0.36], ridge: 1, ridgeAir: 0.8, floorC: [0.022, 0.030, 0.050],
    air: [0.0042, 30], exposure: 2.2, onSnow: 0.72, bloom: 0.18, rays: 0, shutter: 0.32, lamps: 1, beam: 0.55, rim: [0.70, 0.52, 0.18], mud: 0.8, dust: [0.60, 0.50, 0.40],
    livery: { plan: 'steps', base: '#ee6a22', a: '#f1e6cf', b: '#15264d', ink: '#f1e6cf', ink3: '#f1e6cf', number: '22' },
    grade: `${TOOLS} vec3 grade(vec3 c,vec2 v,vec2 u){ c*=corners(v,.45); c=film(c); c=mix(c,c*c*(3.-2.*c),.22); float l=lum(c); c+=vec3(.004,.010,.030)*(1.-smoothstep(0.,.3,l)); c=vivid(c,1.12); return grain(c,v,.09); }`,
  };

  // Just after sunrise, with the fog still on the ground.
  L.mist = {
    name: 'Morning Mist', sun: at(26, 15), sunC: [8.6, 7.0, 5.2],
    sky: HAZE_SKY('1.32,1.06,.86', '.84,.96,1.10', '.30,.50,.80', '1.1,.72,.38', '22.'),
    cloud: [0.30, 0.5, 0.34, 9.4], cloudC: [1.35, 1.22, 1.10], cloudD: [0.74, 0.76, 0.80], haze: [1.02, 0.96, 0.94], ridge: 1.25, ridgeAir: 0.22, floorC: [0.24, 0.24, 0.20],
    air: [0.050, 5, 0.4], clear: 11, exposure: 0.94, onSnow: 0.88, bloom: 0.16, rays: 0.34, shutter: 0.3, rim: [0.70, 0.70, 0.68], mud: 0.7, dust: [0.66, 0.58, 0.48],
    livery: { plan: 'sweep', base: '#0f4b3a', a: '#efe6cf', b: '#d9803a', ink: '#efe6cf', ink2: '#0f3b2e', ink3: '#efe6cf', ink4: '#0f3b2e', number: '9' },
    grade: `${TOOLS} vec3 grade(vec3 c,vec2 v,vec2 u){ c*=corners(v,.22); c=film(c); c=mix(c,c*c*(3.-2.*c),.12); c=c*.95+vec3(.022,.026,.030); c=vivid(c,1.30); return grain(c,v,.045); }`,
  };
})();
