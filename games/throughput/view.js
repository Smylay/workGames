// Throughput: draws the town as a golden-hour miniature. Plain script: adds
// WorkGames.throughput.createView(THREE, canvas). World x, y become three.js x, z; up is y.
//
// Road surfaces are not modelled: the ground shader reads a distance-to-kerb map, so kerbs and
// corners stay smooth at any zoom, and an edit only redraws the part of the map it touches.
//
// Slow computers: when the camera is still, the town is kept as two pictures (noon and midnight)
// that are blended for the time of day, and only the traffic is drawn afresh.
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { FULL, LW, along, ss, clamp, linkPos, laneLat, roadD, polyline } = TP;
  const K = 2; // the kerb map has one pixel for each 2 x 2 units
  const FAR = 24; // the kerb map stops counting this far out
  const FILLET = 22; // how round the corners of a junction are

  const PAL = [
    { g: ['#9bb866', '#76a257', '#bac87e'], leaf: ['#86bb4c', '#a6cd66', '#f4b3c6'], pine: '#467a55', crop: '#b9cf62', water: ['#3f8f96', '#7cc3bd'], flower: ['#f59ab5', '#fff0d8', '#f7c948'] },
    { g: ['#8fad54', '#6b944b', '#b0ba68'], leaf: ['#5a963c', '#78ad48', '#498542'], pine: '#386a48', crop: '#e6c455', water: ['#2f8791', '#72c4c0'], flower: ['#f2705a', '#ffd34e', '#f7ead0'] },
    { g: ['#b5a765', '#8d8a50', '#cbb67a'], leaf: ['#d9742c', '#e8a534', '#b4452d'], pine: '#48683f', crop: '#b7793a', water: ['#3f7f86', '#86b3a4'], flower: ['#d9622e', '#e6a536', '#a83f4a'] },
    { g: ['#eef2f8', '#d5dfed', '#fbfcff'], leaf: ['#c3c4d2', '#b4b2c6', '#d6d9e6'], pine: '#4a7264', crop: '#e6ebf3', water: ['#8db9cc', '#cfe4ec'], flower: ['#f4f6fb', '#e6ecf5', '#c94c4c'] },
  ];
  // Light at midday and at midnight. The sun stays put, so shadows only change when the town does.
  const SUN = { az: 205, el: 37 };
  const DAYLIGHT = { sun: ['#ffd39a', 3.3], sky: ['#a9c3e8', 0.86], ground: ['#cfa988', 0.36], haze: ['#f6cfa2', 1.35, 0.5], back: ['#f3cfa0', '#d9a57c'], night: 0.16, expo: 0.74 };
  const MOONLIGHT = { sun: ['#7d93d4', 0.95], sky: ['#5a70b8', 0.62], ground: ['#5a4a68', 0.24], haze: ['#5a5f94', 0.85, 0.45], back: ['#4c4f86', '#23254a'], night: 1, expo: 1.08 };

  const NOISE = `
    uniform sampler2D uNoise;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return texture(uNoise,(i+f+.5)/256.).r; }
    float fbm(vec2 p){ return .5*noise(p)+.25*noise(p*2.03+17.1)+.125*noise(p*4.12+51.8)+.06; }
  `;
  const OFFMAP = `bool offMap(vec2 p){ ivec2 i=ivec2(floor((p-uArea.xy)/uArea.zw)); return i.x<0||i.y<0||i.x>=uAreaN.x||i.y>=uAreaN.y||texelFetch(uAreas,i,0).r<.75; }`;
  const COMMON = `
    uniform float uTime, uSnow, uNight, uFlow; uniform vec3 uSun, uSunCol, uSky, uGround, uEye; uniform vec4 uBoard, uArea, uSpan; uniform ivec2 uAreaN; uniform sampler2D uAreas;
    uniform sampler2D uShadow, uRoad, uLand, uGlow, uSoft, uFields; uniform mat4 uShadowM; uniform vec4 uLandAt; uniform vec2 uShadowK;
    uniform vec3 uG[3], uLeaf[3], uPine, uCrop, uWater[2], uFlower[3];
    ${NOISE}
    vec2 bv(vec3 w){ return (w.xz-uBoard.xy)/uBoard.zw; }
    ${OFFMAP}
    vec2 land(vec2 p){ return texture(uLand,((p-uLandAt.xy)/uLandAt.z+.5)/vec2(textureSize(uLand,0))).rg; }
    float hash1(float n){ return fract(sin(n*91.345)*47453.5453); }
    float cloud(vec3 w){ return mix(.66,1.,smoothstep(.34,.56,fbm(w.xz*.0042+uTime*vec2(.011,.004)))); }
    float shadow(vec3 w, float bias, float soft){
      vec4 s=uShadowM*vec4(w,1.); vec3 c=s.xyz*.5+.5;
      if(c.x<0.||c.y<0.||c.x>1.||c.y>1.) return 1.;
      vec2 px=soft/vec2(textureSize(uShadow,0))*uShadowK.x; float a=hash(gl_FragCoord.xy*.73)*6.283; mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a));
      float t=0.;
      for(int i=0;i<TAPS;i++){ float f=float(i); vec2 o=r*vec2(cos(f*2.4),sin(f*2.4))*sqrt((f+.5)/float(TAPS)); t+=step(c.z-bias*uShadowK.y,texture(uShadow,c.xy+o*px).r); }
      return t/float(TAPS);
    }
    vec3 lit(vec3 base, vec3 n, float s, float wrap){
      float k=clamp((dot(n,uSun)+wrap)/(1.+wrap),0.,1.)*s;
      return base*(mix(uGround,uSky,n.y*.5+.5)+uSunCol*k);
    }
    vec3 lampLight(vec3 base, vec3 w){ vec3 g=texture(uGlow,bv(w)).rgb; g*=g; return base*g*uNight*exp(-max(0.,w.y-2.-land(w.xz).g)*.075)*9.5; }
  `;

  // Buildings, trees, cars, bridges. INST: per-copy state in iState. HOME: iState picks colours.
  const SOLID_V = `
    attribute vec4 aux; varying vec3 vW, vN, vC, vI; varying vec4 vA; varying float vB, vH;
    #ifdef INST
    attribute vec3 iState;
    #endif
    #ifdef CAR
    attribute vec2 iBrake; varying float vF;
    #endif
    uniform float uTime; uniform vec3 uWalls[8], uRoofs[8], uDoors[5];
    void main(){
      vec3 n=normal; vA=aux; vI=vec3(0.); vB=0.; vC=color; vec4 w=vec4(position,1.); vH=position.y;
      #ifdef INST
        vI=iState;
      #endif
      #ifdef CAR
        vB=iBrake.x; vF=iBrake.y;
      #endif
      #ifdef USE_INSTANCING
        w=instanceMatrix*w; n=mat3(instanceMatrix)*n;
        #ifdef PLANT
          float sw=sin(uTime*1.3+instanceMatrix[3].x*.05+instanceMatrix[3].z*.04)*.35*aux.w*position.y*.12; w.x+=sw; w.z+=sw*.5;
        #endif
      #endif
      #ifdef HOME
        int k=int(aux.x+.5);
        if(k==21) vC*=uWalls[int(iState.x+.5)]; else if(k==22) vC*=uRoofs[int(iState.y+.5)]; else if(k==23) vC*=uDoors[int(iState.z*4.99)];
        if(k==1) vA.y=fract(aux.y+iState.z*7.31);
      #endif
      w=modelMatrix*w; vN=normalize(mat3(modelMatrix)*n); vW=w.xyz;
      gl_Position=projectionMatrix*viewMatrix*w;
    }`;
  const SOLID_F =
    COMMON +
    `
    varying vec3 vW, vN, vC, vI; varying vec4 vA; varying float vB, vH;
    #ifdef CAR
    varying float vF;
    #endif
    void main(){
      #ifdef CAR
        if(offMap(vW.xz)||hash(gl_FragCoord.xy*.37)>=vF) discard;
      #endif
      vec3 n=normalize(vN), base=vC, em=vec3(0.); int k=int(vA.x+.5); float snow=vA.z*uSnow, wrap=0.;
      vec3 v=normalize(uEye-vW);
      if(k==20){ base*=1.+.12*(noise(vW.xz*1.7)-.5); }
      else if(k==1){ // glass: lit from inside more often after dark
        float id=floor(vA.y*991.+.5)/991.; float on=vA.y>1.5?0.:step(hash1(id*7.7),.12+.7*uNight);
        vec3 r=reflect(-v,n); float sk=smoothstep(-.1,.7,r.y);
        base=vA.y>1.5?mix(vec3(.03,.045,.06),uSky*.6,sk*.6):mix(vec3(.05,.075,.1),uSky*.75,sk*.65);
        em=mix(vec3(1.,.5,.16),vec3(1.,.72,.36),hash1(id*3.1))*on*(.35+3.4*uNight);
      }
      #ifdef PLANTS
      else if(k==2||k==3||k==10){
        float seed=fract(vI.x+vA.y*.13);
        if(k==2) base=vI.y<.5?(vI.x>.8?uLeaf[2]:mix(uLeaf[0],uLeaf[1],smoothstep(.2,.8,seed))):mix(uLeaf[1],uLeaf[2],smoothstep(.1,.6,seed)*.8);
        else if(k==3) base=uPine*(.8+.4*seed);
        else base=vA.y<.4?uFlower[0]:vA.y<.7?uFlower[1]:uFlower[2];
        base*=mix(.48,1.12,vA.w); base*=.9+.2*noise(vW.xz*.9+vW.y); wrap=.42; snow*=k==3?1.25:.95;
      }
      #endif
      else if(k==4){ base=vI; }
      else if(k==5){ em=vec3(1.,.62,.26)*(uNight*9.+.25); }
      else if(k==6){ base=vec3(.5,.02,.015); em=vec3(1.,.06,.03)*mix(.15+uNight*1.4,2.2+uNight*5.,max(vB,0.))*step(-.5,vB); }
      else if(k==7){ em=vec3(1.,.83,.55)*mix(.05,.2+uNight*5.,step(-.5,vB)); }
      else if(k==9){ em=vC*(.4+uNight*5.)*(.75+.25*sin(uTime*3.+vW.x*2.)); }
      else if(k==11){ em=vI; base=vI*.1; }
      #ifdef CAR
        snow*=.28;
      #endif
      if(snow>0.&&k!=1&&k<5||k>=20||k==10){ float up=smoothstep(.3,.72,n.y+(noise(vW.xz*.8)-.5)*.35); base=mix(base,vec3(.88,.92,1.),clamp(up*snow,0.,1.)); }
      float s=shadow(vW+n*.35,.0011,3.2)*cloud(vW);
      float ao=k==0||k==4||k>20?mix(.72,1.,smoothstep(0.,7.,vH)):1.;
      vec3 c=lit(base,n,s,wrap)*ao;
      if(wrap>0.) c+=base*uSunCol*pow(max(0.,dot(-v,uSun)),3.)*.35*s;
      if(k==4){ vec3 h=normalize(v+uSun); c+=uSunCol*pow(max(0.,dot(n,h)),60.)*.35*s+uSky*pow(max(0.,1.-max(0.,dot(n,v))),4.)*.35; }
      c+=lampLight(base,vW)*(k==20?1.25:1.)+em;
      gl_FragColor=vec4(c,1.);
    }`;
  const GROUND_F =
    COMMON +
    `
    varying vec3 vW, vN;
    void main(){
      vec2 p=vW.xz, uv=bv(vW);
      vec2 rc=texture(uRoad,uv).rg; float r=rc.r; if(rc.g<0.) discard;
      vec2 ld=land(p); float w=ld.r; vec3 n=normalize(vN);
      vec3 soft=texture(uSoft,uv).rgb; float aa=max(fwidth(r),.12), aw=max(fwidth(w),.12);
      float n1=fbm(p*.017), n2=fbm(p*.11+4.), n3=noise(p*1.4);
      vec3 grass=mix(uG[1],uG[0],smoothstep(.34,.62,n1+.12*(n2-.5))); grass=mix(grass,uG[2],smoothstep(.55,.72,n2)*.45); grass*=.93+.14*n3;
      grass=mix(grass,mix(uG[1]*.82,vec3(.5,.45,.36),.35),smoothstep(9.,30.,ld.g)*(.35+.4*n2)); // rougher up the hills
      vec2 fd=texture(uFields,uv).rg; float crop=smoothstep(.45,.55,fd.r)*smoothstep(4.,6.,r)*(1.-smoothstep(.05,.2,soft.b));
      float ca=floor(fd.g*4.99)*.62; float row=sin(dot(p,vec2(cos(ca),sin(ca)))*1.7); grass=mix(grass,mix(uCrop*.74,uCrop,smoothstep(-.3,.5,row))*(.9+.2*step(.5,fract(fd.g*2.5))),crop);
      vec3 pave=mix(vec3(.62,.55,.45),vec3(.7,.63,.52),n3); vec2 tile=abs(fract(p/3.4)-.5); pave*=1.-.1*smoothstep(.44,.48,max(tile.x,tile.y));
      float town=smoothstep(.34,.5,soft.b+(n2-.5)*.18);
      vec3 base=mix(grass,pave,town); base=mix(base,uG[0]*(.97+.05*n2),town*.55*uSnow);
      float walk=smoothstep(4.6+aa,4.6-aa,r); vec3 wk=mix(pave*1.06,uG[0],.45*uSnow); base=mix(base,wk,walk*smoothstep(.02,.14,soft.b+.05));
      base=mix(base,vec3(.78,.72,.62),smoothstep(1.3+aa,1.3-aa,r));
      vec3 tar=vec3(.15,.142,.15)*(.9+.2*fbm(p*.6)); tar*=1.-.12*smoothstep(3.,0.,abs(r+3.5));
      tar=mix(tar,uG[1]*.82,uSnow*clamp(.28*smoothstep(-3.4,-.2,r)+.1*n2,0.,1.));
      float rd=smoothstep(aa,-aa,r); base=mix(base,tar,rd);
      vec3 sand=mix(vec3(.62,.5,.32),uG[1],uSnow); base=mix(base,sand,smoothstep(5.+aw,5.-aw,w+(n2-.5)*4.)*(1.-rd));
      if(w<0.) base=mix(sand,uWater[0]*.7,smoothstep(0.,-8.,w));
      float s=shadow(vW+vec3(0.,.3,0.),.0012,3.6)*cloud(vW);
      vec3 c=lit(base,n,s,0.);
      c*=mix(1.-.42*min(1.,soft.r*1.1+soft.g*.7),1.,rd*.6);
      c+=lampLight(base,vW)*(rd>.5?1.25:1.);
      gl_FragColor=vec4(c,1.);
    }`;
  const WATER_F =
    COMMON +
    `
    varying vec3 vW;
    void main(){
      vec2 uv=bv(vW), p=vW.xz;
      float w=land(p).r; if(w>5.) discard;
      float ice=uSnow, t=uTime*(1.-ice); vec2 q=p*.09; float a=fbm(q+vec2(0.,t*.12)), b=fbm(q*1.7-vec2(t*.1,0.)+a);
      vec3 c=mix(uWater[1],uWater[0],smoothstep(2.,-26.,w+(a-.5)*8.)); vec3 v=normalize(uEye-vW);
      vec3 n=normalize(vec3((a-.5)*.5,1.,(b-.5)*.5)); float fr=pow(max(0.,1.-max(0.,dot(n,v))),3.); vec3 h=normalize(v+uSun);
      c*=uSky*.75+uSunCol*.24*shadow(vW,.0012,4.); c+=mix(uSky,uSunCol*.3,.3)*fr*.7; 
      // Small glints when looking towards the sun, on finer ripples than the ones that tint the water.
      vec3 f=normalize(vec3((noise(p*.32+t)-.5)*1.5,1.,(noise(p*.32+31.-t)-.5)*1.5)); c+=uSunCol*(pow(max(0.,dot(f,h)),420.)*.2+pow(max(0.,dot(n,h)),24.)*.1)*(1.-ice);
      float fo=smoothstep(.0,.6,sin((w+t*1.2)*.9+a*7.))*smoothstep(-9.,-1.,w); c+=vec3(.5,.55,.55)*fo*.12*(1.-ice);
      float cr=smoothstep(.02,0.,abs(noise(p*.09)-.5))+smoothstep(.015,0.,abs(noise(p*.05+9.)-.5)); c+=cr*.16*ice; c=mix(c,vec3(.72,.8,.9)*(uSky+uSunCol*.2),smoothstep(-12.,2.,w)*.5*ice);
      vec3 g=texture(uGlow,uv+vec2((a-.5)*.012,0.)).rgb; c+=g*g*uNight*3.2;
      gl_FragColor=vec4(c,1.);
    }`;
  const FLAT_V = `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

  TP.createView = function (THREE, canvas, opts = {}) {
    const M = TP.models || (TP.models = TP.makeModels(THREE));
    const { KIND, Geo, lin, colours, SIDE, TOP } = M;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.autoClear = false;
    const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
    const trash = []; // everything to free when the game closes
    const keep = (o) => (trash.push(o), o);
    const half = THREE.DataUtils.toHalfFloat;
    const low = { on: !!opts.low };

    let city = null;
    const scene = new THREE.Scene();
    // Layer 0 is the town itself; layer 1 is everything that moves.
    const STILL = 0;
    const MOVES = 1;

    // ================================================================ textures and shared uniforms
    const noiseTex = (() => {
      const r = TP.mulberry32(9);
      const d = new Uint8Array(256 * 256);
      for (let i = 0; i < d.length; i++) d[i] = r() * 256;
      const t = keep(new THREE.DataTexture(d, 256, 256, THREE.RedFormat, THREE.UnsignedByteType));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    })();
    // These cover the whole map, which in an endless town is as big as the areas added so far.
    let board = { x0: 0, y0: 0, x1: 0, y1: 0 };
    let W = 0; // the kerb map's size in cells
    let H = 0;
    let roadF = null; // distance to the kerb, negative on the road
    let cutF = null; // the same for holes dug for tunnel ramps
    let airF = null; // the same for decks overhead: keeps trees clear
    let roadPix = null;
    let roadTex = null;
    const paintable = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const t = keep(new THREE.CanvasTexture(c));
      t.flipY = false;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      return { c, g: c.getContext('2d', { willReadFrequently: false }), t, w, h };
    };
    const glow = paintable(4, 4); // these are a pixel to 4 units
    const soft = paintable(4, 4);
    const fields = paintable(4, 4);
    /** Make everything that covers the map the right size, keeping what's already drawn. Returns true if it changed. */
    function setBoard(b, fresh) {
      if (!fresh && b.x0 === board.x0 && b.y0 === board.y0 && b.x1 === board.x1 && b.y1 === board.y1) return false;
      const was = { ...board, W, H, roadF, cutF, airF, roadPix };
      board = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
      W = (b.x1 - b.x0) / K;
      H = (b.y1 - b.y0) / K;
      const same = fresh && was.W === W && was.H === H;
      roadF = same ? roadF.fill(FAR) : new Float32Array(W * H).fill(FAR);
      cutF = same ? cutF.fill(FAR) : new Float32Array(W * H).fill(FAR);
      airF = same ? airF.fill(FAR) : new Float32Array(W * H).fill(FAR);
      roadPix = same ? roadPix.fill(half(FAR)) : new Uint16Array(W * H * 2).fill(half(FAR));
      if (!fresh && was.W) {
        const dx = (was.x0 - b.x0) / K;
        const dy = (was.y0 - b.y0) / K;
        for (let y = 0; y < was.H; y++) {
          const from = y * was.W;
          const to = (y + dy) * W + dx;
          roadF.set(was.roadF.subarray(from, from + was.W), to);
          cutF.set(was.cutF.subarray(from, from + was.W), to);
          airF.set(was.airF.subarray(from, from + was.W), to);
          roadPix.set(was.roadPix.subarray(from * 2, (from + was.W) * 2), to * 2);
        }
      }
      if (!same) {
        if (roadTex) roadTex.dispose();
        roadTex = new THREE.DataTexture(roadPix, W, H, THREE.RGFormat, THREE.HalfFloatType);
        roadTex.minFilter = roadTex.magFilter = THREE.LinearFilter;
        for (const P of [glow, soft, fields]) {
          P.t.dispose(); // a texture can't change size once it has been used
          P.c.width = P.w = (b.x1 - b.x0) / 4;
          P.c.height = P.h = (b.y1 - b.y0) / 4;
        }
      }
      roadTex.needsUpdate = true;
      patches.length = 0;
      U.uRoad.value = roadTex;
      U.uBoard.value.set(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      return true;
    }
    const areaTex = keep(new THREE.DataTexture(new Uint8Array(25), 5, 5, THREE.RedFormat, THREE.UnsignedByteType)); // which parts of the board are land
    const arr3 = (n) => Array.from({ length: n }, () => V3());
    const U = {
      uTime: { value: 0 }, uSnow: { value: 0 }, uNight: { value: 0 }, uSeason: { value: 0 }, uFlow: { value: 1 }, uView: { value: 0 },
      uSun: { value: V3() }, uSunCol: { value: V3() }, uSky: { value: V3() }, uGround: { value: V3() }, uEye: { value: V3() },
      uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowK: { value: new THREE.Vector2(1, 1) },
      uNoise: { value: noiseTex }, uRoad: { value: null }, uLand: { value: null }, uLandAt: { value: new THREE.Vector4() }, uGlow: { value: glow.t }, uSoft: { value: soft.t }, uFields: { value: fields.t },
      uBoard: { value: new THREE.Vector4() }, uSpan: { value: new THREE.Vector4(0, 0, 400, 275) }, uAir: { value: new THREE.Vector4(0, 0, 400, 275) },
      uArea: { value: new THREE.Vector4() }, uAreaN: { value: [1, 1] }, uAreas: { value: areaTex },
      uG: { value: arr3(3) }, uLeaf: { value: arr3(3) }, uPine: { value: V3() }, uCrop: { value: V3() }, uWater: { value: arr3(2) }, uFlower: { value: arr3(3) },
      uWalls: { value: M.WALLS.map((c) => V3(...c)) }, uRoofs: { value: M.ROOFS.map((c) => V3(...c)) }, uDoors: { value: M.AWN.map((c) => V3(...c)) },
    }; // prettier-ignore
    const mat = (vertexShader, fragmentShader, o = {}) => keep(new THREE.ShaderMaterial(Object.assign({ vertexShader, fragmentShader }, o, { uniforms: Object.assign({}, U, o.uniforms || {}), defines: Object.assign({ TAPS: low.on ? 6 : 12 }, o.defines || {}) })));
    const both = { side: THREE.DoubleSide, vertexColors: true };
    const solid = mat(SOLID_V, SOLID_F, { ...both, defines: { PLANTS: 1 } });
    const homeMat = mat(SOLID_V, SOLID_F, { ...both, defines: { INST: 1, HOME: 1, PLANTS: 1 } });
    const plant = mat(SOLID_V, SOLID_F, { ...both, defines: { INST: 1, PLANT: 1, PLANTS: 1 } });
    const lampMat = mat(SOLID_V, SOLID_F, { ...both });
    const carMat = mat(SOLID_V, SOLID_F, { ...both, defines: { INST: 1, CAR: 1 } });
    const bulbMat = mat(SOLID_V, SOLID_F, { ...both, defines: { INST: 1 } });
    const paintMat = mat(SOLID_V, SOLID_F, { ...both, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    const empty = () => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    const casters = new Set();
    function add(geo, m, { cast = true, layer = STILL, order = 0 } = {}) {
      const o = new THREE.Mesh(geo, m);
      o.frustumCulled = false;
      o.layers.set(layer);
      o.renderOrder = order;
      scene.add(o);
      if (cast) casters.add(o);
      return o;
    }
    const swap = (mesh, geo) => {
      mesh.geometry.dispose();
      mesh.geometry = geo;
    };

    // ================================================================ the land
    // The land is drawn an area at a time, so an endless town only draws the parts in view.
    const groundMat = mat(`varying vec3 vW, vN; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normal; gl_Position=projectionMatrix*viewMatrix*w; }`, GROUND_F);
    const waterMat = mat(FLAT_V, WATER_F);
    const sidesMat = mat(FLAT_V, COMMON + `varying vec3 vW; void main(){ float y=vW.y+noise(vW.xz*.08)*5.; vec3 a=vec3(.42,.27,.17), b=vec3(.56,.4,.26), d=vec3(.3,.2,.15); vec3 c=y>-6.?a:y>-14.?b:y>-21.?a*.8:d; c*=.9+.2*noise(vW.xz*.5+vW.y); gl_FragColor=vec4(c*(uSky*.8+uSunCol*.16),1.); }`, { side: THREE.DoubleSide });
    const table = add(new THREE.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2).translate(0, -30, 0), mat(FLAT_V, COMMON + `uniform vec3 uBack[2]; varying vec3 vW; void main(){ float e=1e5; vec2 p=vW.xz;
      for(int j=0;j<uAreaN.y;j++) for(int i=0;i<uAreaN.x;i++) if(texelFetch(uAreas,ivec2(i,j),0).r>.25){ vec2 a=uArea.xy+vec2(i,j)*uArea.zw; e=min(e,length(max(max(a-p,p-a-uArea.zw),0.))); }
      vec3 c=mix(uBack[0],uBack[1],smoothstep(0.,2400.,length(p-uSpan.xy)*.6)); c*=1.-.42*exp(-e*.022); gl_FragColor=vec4(c,1.); }`, { uniforms: { uBack: { value: [V3(), V3()] } } }), { cast: false });

    const sink = (w) => 11 * ss(5, -7, w);
    /** Height of the land people build on: hills, but not the river bed. */
    const hill = (x, y) => city.land.hill(x, y);
    const chunks = []; // { rect, ground, water, sides, trees: [three kinds], woods, lift }
    function clearChunks() {
      for (const c of chunks.splice(0)) {
        for (const m of [c.ground, c.water, c.sides, ...c.trees]) {
          scene.remove(m);
          casters.delete(m);
          m.geometry.dispose();
          if (m.isInstancedMesh) m.dispose();
        }
      }
    }
    /** rect: the land to draw. wild: where to plant (more than the land, if the map will grow). */
    function addChunk(rect, wild, seed, share) {
      const c = { rect, lift: 0, touched: true, trees: [], woods: [], crops: [], standing: [] };
      c.ground = add(empty(), groundMat);
      c.water = add(empty(), waterMat, { cast: false });
      c.sides = add(empty(), sidesMat, { cast: false });
      chunks.push(c);
      plantLand(c, wild, seed, share);
      shapeChunk(c);
      return c;
    }
    function shapeChunk(c) {
      const { x0, y0, x1, y1 } = c.rect;
      swap(c.ground, groundOf(c.rect));
      swap(c.water, new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, -2.6, (y0 + y1) / 2));
      swap(c.sides, sidesOf(c.rect));
      // Only what the camera can see gets drawn.
      const ball = new THREE.Sphere(V3((x0 + x1) / 2, 0, (y0 + y1) / 2), Math.hypot(x1 - x0, y1 - y0) / 2 + 60);
      for (const m of [c.ground, c.water, c.sides, ...c.trees]) {
        m.geometry.boundingSphere = ball;
        m.frustumCulled = true;
      }
    }
    /** Something changed near here, so the trees and shade of that part need another look. */
    function touch(x0, y0, x1, y1) {
      for (const c of chunks) if (x1 > c.rect.x0 - 40 && x0 < c.rect.x1 + 40 && y1 > c.rect.y0 - 40 && y0 < c.rect.y1 + 40) c.touched = true;
    }
    const touchAll = () => chunks.forEach((c) => (c.touched = true));
    /** Move a whole area up or down: new land rises out of the table. */
    function liftChunk(c, y) {
      c.lift = y;
      for (const m of [c.ground, c.water, c.sides, ...c.trees]) m.position.y = y;
    }
    function groundOf({ x0, y0, x1, y1 }) {
      const wide = (x1 - x0) / 2;
      const st = city.endless || wide > 1200 ? 10 : wide > 900 ? 8 : 5; // every size of map divides by these
      const nx = Math.round((x1 - x0) / st);
      const nz = Math.round((y1 - y0) / st);
      const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
      const nor = new Float32Array(pos.length);
      const idx = new Uint32Array(nx * nz * 6);
      const h = (x, y) => city.land.hill(x, y) - sink(city.land.water(x, y));
      const at = new Float32Array((nx + 3) * (nz + 3));
      for (let j = 0; j < nz + 3; j++) for (let i = 0; i < nx + 3; i++) at[j * (nx + 3) + i] = h(x0 + (i - 1) * st, y0 + (j - 1) * st);
      let k = 0;
      for (let j = 0; j <= nz; j++) {
        for (let i = 0; i <= nx; i++, k += 3) {
          const q = (j + 1) * (nx + 3) + i + 1;
          pos[k] = x0 + i * st;
          pos[k + 1] = at[q];
          pos[k + 2] = y0 + j * st;
          const dx = (at[q + 1] - at[q - 1]) / (2 * st);
          const dz = (at[q + nx + 3] - at[q - nx - 3]) / (2 * st);
          const l = Math.hypot(dx, 1, dz);
          nor[k] = -dx / l;
          nor[k + 1] = 1 / l;
          nor[k + 2] = -dz / l;
        }
      }
      k = 0;
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const a = j * (nx + 1) + i;
          idx[k++] = a;
          idx[k++] = a + nx + 1;
          idx[k++] = a + 1;
          idx[k++] = a + 1;
          idx[k++] = a + nx + 1;
          idx[k++] = a + nx + 2;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      return g;
    }
    /** The cut sides of the board: layers of soil, like a slice of cake. Only where there's no more land. */
    function sidesOf({ x0, y0, x1, y1 }) {
      const pos = [];
      const idx = [];
      const wall = (xa, ya, xb, yb, dx, dy) => {
        if (city.endless && city.inside((xa + xb) / 2 + dx, (ya + yb) / 2 + dy)) return;
        const n = Math.ceil(Math.hypot(xb - xa, yb - ya) / 5);
        for (let i = 0; i <= n; i++) {
          const x = xa + ((xb - xa) * i) / n;
          const y = ya + ((yb - ya) * i) / n;
          const k = pos.length / 3;
          pos.push(x, city.land.hill(x, y) - sink(city.land.water(x, y)), y, x, -30, y);
          if (i < n) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      };
      wall(x0, y0, x1, y0, 0, -9);
      wall(x0, y1, x1, y1, 0, 9);
      wall(x0, y0, x0, y1, -9, 0);
      wall(x1, y0, x1, y1, 9, 0);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      return g;
    }

    // ---------------------------------------------------------------- trees and farmland, fixed per map
    /** share: how much of a whole normal map this is. */
    function plantLand(c, wild, seed, share) {
      const { land } = city;
      const r = TP.mulberry32(seed ^ 0x3c6ef372);
      const cx = (wild.x0 + wild.x1) / 2;
      const cy = (wild.y0 + wild.y1) / 2;
      const hx = (wild.x1 - wild.x0) / 2;
      const hy = (wild.y1 - wild.y0) / 2;
      const { crops, woods } = c;
      const home = !city.endless || (cx === 0 && cy === 0); // the town starts here, so leave it open
      const thick = c.rect.kind === 'woods' ? 0.32 : 0;
      for (let i = 0; i < 900 * share && crops.length < 80 * share * (thick ? 0.3 : c.rect.kind === 'meadow' ? 1.8 : 1); i++) {
        const x = cx + (r() * 2 - 1) * (hx - 40);
        const y = cy + (r() * 2 - 1) * (hy - 40);
        const q = { x, y, a: Math.floor(r() * 5) * 0.62, w: 34 + r() * 44, h: 26 + r() * 30, k: r() };
        const R = Math.hypot(q.w, q.h) / 2;
        if ((home && Math.hypot(x, y * 1.3) < 260) || land.water(x, y) < R + 8 || land.hill(x, y) > 3 || crops.some((o) => Math.hypot(o.x - x, o.y - y) < (Math.hypot(o.w, o.h) / 2 + R) * 0.86)) continue;
        crops.push(q);
      }
      const inCrop = (x, y) =>
        crops.some((q) => {
          const dx = x - q.x;
          const dy = y - q.y;
          return Math.abs(dx * Math.cos(q.a) + dy * Math.sin(q.a)) < q.w / 2 + 4 && Math.abs(-dx * Math.sin(q.a) + dy * Math.cos(q.a)) < q.h / 2 + 4;
        });
      const cell = new Map();
      const near = (x, y) => {
        const i = Math.floor(x / 8);
        const j = Math.floor(y / 8);
        for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const t of cell.get((i + a) * 1000 + j + b) || []) if (Math.hypot(t.x - x, t.y - y) < 6.4) return true;
        return false;
      };
      const n = land.noise;
      const most = (low.on ? 4200 : 7000) * share * (thick ? 1.5 : 1);
      for (let i = 0; i < 90000 * share && woods.length < most; i++) {
        const x = cx + (r() * 2 - 1) * (hx - 5);
        const y = cy + (r() * 2 - 1) * (hy - 5);
        const clump = n.fbm(x / 105 + 30, y / 105 + 4) + ss(4, 26, land.hill(x, y)) * 0.35 + (city.endless ? thick : ss(800, 1700, Math.hypot(x, y * 1.4)) * 0.12);
        if (clump < 0.2 && r() > 0.035) continue;
        if (land.water(x, y) < 8 || inCrop(x, y) || near(x, y)) continue;
        const k = n.fbm(x / 140 + 70, y / 140 + 20) + land.hill(x, y) / 130;
        const t = { x, y, z: land.hill(x, y), kind: k > 0.1 ? 1 : k < -0.24 ? 2 : 0, s: 0.7 + r() * 0.75, q: r(), yaw: r() * 6.3 };
        woods.push(t);
        const key = Math.floor(x / 8) * 1000 + Math.floor(y / 8);
        if (!cell.has(key)) cell.set(key, []);
        cell.get(key).push(t);
      }
      c.trees = M.trees.map((geo, kind) => {
        const max = woods.filter((t) => t.kind === kind).length + (kind ? 0 : 400);
        const g = geo.clone();
        g.setAttribute('iState', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
        const m = new THREE.InstancedMesh(g, plant, max);
        m.count = 0;
        scene.add(m);
        casters.add(m);
        return m;
      });
    }
    function paintFields() {
      const { g } = fields;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      g.fillRect(0, 0, fields.w, fields.h);
      for (const c of chunks) {
        for (const q of c.crops) {
          g.save();
          g.translate((q.x - board.x0) / 4, (q.y - board.y0) / 4);
          g.rotate(q.a);
          g.fillStyle = `rgb(255,${Math.floor((q.a / 0.62 + 0.2 + 0.6 * q.k) * 51)},0)`;
          g.fillRect(-q.w / 8, -q.h / 8, q.w / 4, q.h / 4);
          g.restore();
        }
      }
      fields.t.needsUpdate = true;
    }
    const m4 = new THREE.Matrix4();
    const taken = new Set(); // squares of ground with a building on them
    const SQ = 6;
    const square = (x, y) => Math.floor(x / SQ) * 10000 + Math.floor(y / SQ);
    function placeTrees() {
      taken.clear();
      const cover = (x, y, r, round) => {
        for (let a = x - r; a <= x + r + SQ - 1; a += SQ) for (let b = y - r; b <= y + r + SQ - 1; b += SQ) if (!round || Math.hypot(a - x, b - y) < r + 3) taken.add(square(a, b));
      };
      for (const p of city.places) cover(p.x, p.y, TP.PLACES[p.type].r + 1, true);
      for (const h of city.homes) cover(h.x, h.y, 15);
      for (const [k, m] of signs) if (k.endsWith(':face')) cover(m.position.x, m.position.z, 7, true);
      for (const c of chunks) {
        if (!c.touched) continue;
        c.standing = [];
        const n = [0, 0, 0];
        const put = (t) => {
          const m = c.trees[t.kind];
          const i = n[t.kind];
          if (i >= m.instanceMatrix.count) return;
          n[t.kind]++;
          const co = Math.cos(t.yaw) * t.s;
          const si = Math.sin(t.yaw) * t.s;
          m4.set(co, 0, -si, t.x, 0, t.s, 0, t.z - 0.3, si, 0, co, t.y, 0, 0, 0, 1);
          m.setMatrixAt(i, m4);
          m.geometry.attributes.iState.setXYZ(i, t.q, t.kind, 0);
          c.standing.push(t);
        };
        const { x0, y0, x1, y1 } = c.rect;
        for (const t of c.woods) {
          if (t.x < x0 + 4 || t.x > x1 - 4 || t.y < y0 + 4 || t.y > y1 - 4) continue;
          const r = 3 * t.s;
          if (kerbAt(t.x, t.y) < r + 3 || overAt(t.x, t.y) < r + 4 || taken.has(square(t.x, t.y))) continue;
          put(t);
        }
        for (const t of avenue) if (t.x >= x0 && t.x < x1 && t.y >= y0 && t.y < y1) put(t);
        c.trees.forEach((m, k) => {
          m.count = n[k];
          m.instanceMatrix.needsUpdate = true;
          m.geometry.attributes.iState.needsUpdate = true;
        });
      }
    }
    const cellOf = (x, y) => clamp(Math.floor((y - board.y0) / K), 0, H - 1) * W + clamp(Math.floor((x - board.x0) / K), 0, W - 1);
    const kerbAt = (x, y) => roadF[cellOf(x, y)];
    const cutAt = (x, y) => cutF[cellOf(x, y)];
    const overAt = (x, y) => airF[cellOf(x, y)];

    // ================================================================ the kerb map
    const tmp = { size: 0 };
    /** Redraw the kerb map inside a box, from every road that reaches into it. */
    function drawKerbs(x0, y0, x1, y1) {
      x0 = clamp(Math.floor((x0 - board.x0) / K), 0, W - 1);
      x1 = clamp(Math.ceil((x1 - board.x0) / K), 0, W - 1);
      y0 = clamp(Math.floor((y0 - board.y0) / K), 0, H - 1);
      y1 = clamp(Math.ceil((y1 - board.y0) / K), 0, H - 1);
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      if (w < 1 || h < 1) return;
      const N = w * h;
      if (tmp.size < N) for (const k of ['hard', 'round', 'one', 'hole', 'cut', 'air', 'mix', 'near', 'gx', 'gy', 'ox', 'oy']) tmp[k] = new Float32Array((tmp.size = N));
      const { hard, round, one, hole, cut, air, mix, near, gx, gy, ox, oy } = tmp;
      hard.fill(FAR, 0, N);
      round.fill(FAR, 0, N);
      cut.fill(FAR, 0, N);
      air.fill(FAR, 0, N);
      mix.fill(0, 0, N);
      /** Join another edge at pixel k, d away with its outward direction x, y. Corners get a fillet; an edge that simply carries on does not. */
      const join = (k, d, x, y) => {
        const was = round[k];
        if (was >= FAR) {
          round[k] = d;
          gx[k] = x;
          gy[k] = y;
          return;
        }
        const R = FILLET * Math.min(1, 1.03 - gx[k] * x - gy[k] * y);
        const o = Math.max(R - Math.abs(was - d), 0) / R;
        if (d < was) {
          gx[k] = x;
          gy[k] = y;
        }
        round[k] = Math.min(was, d) - o * o * R * 0.25;
      };
      const net = city.sim.net;
      for (const R of net.roads.values()) {
        const pts = R.pl.pts;
        const reach = R.half + LW + FAR;
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity; // prettier-ignore
        for (const p of pts) {
          bx0 = Math.min(bx0, p.x);
          bx1 = Math.max(bx1, p.x);
          by0 = Math.min(by0, p.y);
          by1 = Math.max(by1, p.y);
        }
        const X0 = Math.max(x0, Math.floor((bx0 - reach - board.x0) / K));
        const X1 = Math.min(x1, Math.ceil((bx1 + reach - board.x0) / K));
        const Y0 = Math.max(y0, Math.floor((by0 - reach - board.y0) / K));
        const Y1 = Math.min(y1, Math.ceil((by1 + reach - board.y0) / K));
        if (X0 > X1 || Y0 > Y1) continue;
        for (let y = Y0; y <= Y1; y++) {
          const k = (y - y0) * w - x0;
          near.fill(1e9, k + X0, k + X1 + 1);
          one.fill(FAR, k + X0, k + X1 + 1);
          hole.fill(FAR, k + X0, k + X1 + 1);
        }
        const pf = R.fwd && R.fwd.pocket ? R.len - R.trimB - R.fwd.pocket : Infinity;
        const pb = R.back && R.back.pocket ? R.trimA + R.back.pocket : -Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const l2 = dx * dx + dy * dy || 1;
          const sx0 = Math.max(X0, Math.floor((Math.min(a.x, b.x) - reach - board.x0) / K));
          const sx1 = Math.min(X1, Math.ceil((Math.max(a.x, b.x) + reach - board.x0) / K));
          const sy0 = Math.max(Y0, Math.floor((Math.min(a.y, b.y) - reach - board.y0) / K));
          const sy1 = Math.min(Y1, Math.ceil((Math.max(a.y, b.y) + reach - board.y0) / K));
          for (let y = sy0; y <= sy1; y++) {
            const wy = (y + 0.5) * K + board.y0 - a.y;
            const k0 = (y - y0) * w - x0;
            for (let x = sx0; x <= sx1; x++) {
              const wx = (x + 0.5) * K + board.x0 - a.x;
              let t = (wx * dx + wy * dy) / l2;
              t = t < 0 ? 0 : t > 1 ? 1 : t;
              const ex = wx - dx * t;
              const ey = wy - dy * t;
              const d2 = ex * ex + ey * ey;
              const k = k0 + x;
              if (d2 >= near[k]) continue;
              near[k] = d2;
              const l = Math.sqrt(d2) || 1;
              ox[k] = ex / l;
              oy[k] = ey / l;
              const u = R.pl.cum[i] + (R.pl.cum[i + 1] - R.pl.cum[i]) * t;
              let hw = R.half;
              const right = dx * ey - dy * ex > 0;
              if (!right && u > pf - 16) hw += LW * ss(pf - 16, pf, u) * ss(R.len - R.trimB * 0.3, R.len - R.trimB * 0.9, u);
              if (right && u < pb + 16) hw += LW * ss(pb + 16, pb, u) * ss(R.trimA * 0.3, R.trimA * 0.9, u);
              const d = l - hw;
              if (!R.flat) {
                const z = R.z(u);
                if (z > 0.3) air[k] = Math.min(air[k], d);
                hole[k] = FAR; // only the nearest part of the road counts
                if (z < 0) {
                  if (z < -0.25 && z > -13.2) hole[k] = d - 1.5;
                  else if (z < -13 && z > -16) {
                    // The hole ends at the portal, however gently the road goes down.
                    const steep = Math.max(0.01, Math.abs(R.z(Math.min(R.len, u + 3)) - R.z(Math.max(0, u - 3))) / 6);
                    hole[k] = Math.max(d - 1.5, (-13.2 - z) / steep);
                  }
                }
                // Ramps keep a kerb round them while they are near the ground.
                one[k] = z < BANK && z > -13.2 ? Math.min(FAR, d) : FAR;
              } else one[k] = Math.min(FAR, d);
            }
          }
        }
        for (let y = Y0; y <= Y1; y++) {
          const k0 = (y - y0) * w - x0;
          for (let x = X0; x <= X1; x++) {
            const k = k0 + x;
            if (hole[k] < cut[k]) cut[k] = hole[k];
            const d = one[k];
            if (d >= FAR) continue;
            if (d < hard[k]) hard[k] = d;
            join(k, d, ox[k], oy[k]);
          }
        }
      }
      const disc = (N0, R, fn) => {
        const cx = (N0.x - board.x0) / K;
        const cy = (N0.y - board.y0) / K;
        R /= K;
        for (let y = Math.max(y0, Math.floor(cy - R)); y <= Math.min(y1, cy + R); y++)
          for (let x = Math.max(x0, Math.floor(cx - R)); x <= Math.min(x1, cx + R); x++) fn((y - y0) * w + x - x0, (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) || 1e-3) * K, (x + 0.5 - cx) * K, (y + 0.5 - cy) * K);
      };
      for (const J of net.nodes.values()) {
        if (J.z > 0.3 && J.arms.length > 2) {
          // Keep trees out from under a raised junction's deck.
          const r = J.type === 'round' ? TP.RB[J.ringLanes].outer : J.R;
          disc(J, r + FAR, (k, d) => {
            air[k] = Math.min(air[k], d - r);
          });
        }
        if (J.lv || !J.arms.length) continue;
        const flat = J.arms[0].half;
        if (J.type === 'end' || J.type === 'door') {
          const r = J.type === 'end' ? flat + 4.6 : 10;
          disc(J, r + FAR, (k, d, x, y) => {
            hard[k] = Math.min(hard[k], d - r);
            join(k, d - r, x / d, y / d);
          });
        }
        if (J.type === 'round') {
          const g = TP.RB[J.ringLanes];
          disc(J, g.outer + FAR, (k, d, x, y) => {
            join(k, d - g.outer, x / d, y / d);
            hard[k] = round[k] = Math.max(round[k], g.island - d);
          });
        }
        const R = J.R + (J.type === 'round' ? 14 : 30);
        disc(J, R + 24, (k, d) => {
          mix[k] = Math.max(mix[k], 1 - ss(R - 8, R + 22, d));
        });
      }
      const pix = new Uint16Array(N * 2);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const k = y * w + x;
          const g = (y + y0) * W + x + x0;
          const r = hard[k] + (round[k] - hard[k]) * mix[k];
          roadF[g] = r;
          cutF[g] = cut[k];
          airF[g] = Math.min(air[k], cut[k]);
          pix[k * 2] = roadPix[g * 2] = half(clamp(r, -40, FAR));
          pix[k * 2 + 1] = roadPix[g * 2 + 1] = half(clamp(cut[k], -40, FAR));
        }
      }
      if (N > W * H * 0.4) roadTex.needsUpdate = true;
      else patches.push({ x: x0, y: y0, w, h, pix });
    }
    const patches = [];
    function upload() {
      for (const p of patches) {
        const t = new THREE.DataTexture(p.pix, p.w, p.h, THREE.RGFormat, THREE.HalfFloatType);
        renderer.copyTextureToTexture(new THREE.Vector2(p.x, p.y), t, roadTex);
        t.dispose();
      }
      patches.length = 0;
    }

    // ================================================================ paint, bridges, cuttings, signs, lamps
    const marks = add(empty(), paintMat, { cast: false, order: 1 });
    const built = add(empty(), solid);
    const aloft = add(empty(), solid); // bridges, and their paint, on their own so they can be hidden
    const aloftMarks = add(empty(), paintMat, { cast: false, order: 1 });
    const flowGeo = { links: [] };
    const flow = add(
      empty(),
      mat(
        `attribute vec4 q; attribute float slow; varying vec4 vQ; varying float vSlow; void main(){ vQ=q; vSlow=slow; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
        COMMON + `uniform float uView; varying vec4 vQ; varying float vSlow; void main(){
          if(uView>.5){ // the traffic view: green where it flows, red where it stands
            vec3 c=mix(vec3(.16,.5,.1),vec3(.95,.62,.05),smoothstep(.08,.4,vSlow)); c=mix(c,vec3(1.,.2,.03),smoothstep(.4,.66,vSlow)); c=mix(c,vec3(.72,.015,.02),smoothstep(.66,.95,vSlow));
            float a=smoothstep(1.,.86,abs(vQ.z)); gl_FragColor=vec4(c*1.25*a,a); return; }
          float j=vQ.x; if(j<.02) discard; float e=smoothstep(1.,.35,abs(vQ.z))*smoothstep(0.,6.,vQ.y)*smoothstep(0.,2.,vQ.w-vQ.y); vec3 c=mix(vec3(1.,.42,.08),vec3(1.,.07,.04),smoothstep(.12,.55,j)); float a=smoothstep(.04,.62,j)*e*(.86+.14*sin(uTime*3.-vQ.y*.12))*uFlow; gl_FragColor=vec4(c*a*1.9*(1.-uNight*.25),a*.85); }`,
        { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 },
      ),
      { cast: false, layer: MOVES, order: 2 },
    );
    let lampMesh = null;
    let bulbMesh = null;
    let signals = [];
    let lampsAt = [];
    let avenue = []; // street trees along the wide roads
    const BANK = 7; // a ramp lower than this is a bank with stone sides; higher up it stands on pillars
    const PAINT = lin('#f6efdd');
    const FLUSH = [KIND.road, 0, 1, 0]; // the top of a kerb: lit like the ground it runs on from
    const TAR = [0.15, 0.142, 0.15]; // as in the ground shader
    const KERB = lin('#ddd2be');
    const RIM = [0.78, 0.72, 0.62]; // the same stone as the kerbs in the ground shader
    const CONC = lin('#d3c7b4');
    const RED = lin('#cf3a2c');

    function buildRoads() {
      const net = city.sim.net;
      const ground = { P: new Geo(), S: new Geo() };
      const above = { P: new Geo(), S: new Geo() };
      let P = ground.P; // paint
      let S = ground.S; // structures
      const onto = (up) => ({ P, S } = up ? above : ground);
      const up = (R, d) => !R.flat && R.z(d) > 0.12;
      const q = {};
      signals = [];
      lampsAt = [];
      avenue = [];
      const rr = TP.mulberry32(4);
      // Roads in the air, with the box round each, for finding room for pillars.
      const high = [...net.roads.values()].filter((R) => !R.flat);
      for (const R of high) {
        const [xs, ys] = [R.pl.pts.map((p) => p.x), R.pl.pts.map((p) => p.y)];
        const m = R.half + 4;
        R.box = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
      }
      /** World point at distance d along a road, lat to the right, y above its surface. */
      const pt = (R, d, lat, y) => {
        along(R.pl, d, q);
        const x = q.x - Math.sin(q.ang) * lat;
        const z = q.y + Math.cos(q.ang) * lat;
        return [x, TP.surface(R, d, x, z) + y, z];
      };
      const dash = (R, d0, d1, lat, w, col = PAINT) => onto(up(R, (d0 + d1) / 2)).P.quad(pt(R, d0, lat + w / 2, 0.14), pt(R, d1, lat + w / 2, 0.14), pt(R, d1, lat - w / 2, 0.14), pt(R, d0, lat - w / 2, 0.14), col, SIDE);
      const hidden = (R, d) => !R.flat && R.z(d) < -14;
      // Roads that share a slip-road junction, so each knows where the other has joined it.
      const beside = new Map();
      for (const N of net.nodes.values()) {
        if (N.type !== 'slip') continue;
        for (const a of N.arms) for (const b of N.arms) if (a !== b && (a.slip || b.slip)) beside.set(a.road, (beside.get(a.road) || []).concat(b.road));
      }
      /** Is the edge on side s of a road, at distance d, open onto a road that has merged with it? */
      const mouth = (R, d, s) => {
        const list = beside.get(R);
        if (!list) return false;
        along(R.pl, d, q);
        const lat = (R.half + 0.7) * s;
        const x = q.x - Math.sin(q.ang) * lat;
        const y = q.y + Math.cos(q.ang) * lat;
        const z = R.z(d);
        return list.some((Q) => {
          const hit = TP.nearest(Q.pl, x, y);
          return hit.d < Q.half + 0.4 && hit.u > 0 && hit.u < Q.len && Math.abs(Q.z(hit.u) - z) < 5;
        });
      };

      for (const R of net.roads.values()) {
        const { S: road, half: hw } = R;
        onto(false);
        const armA = net.nodes.get(road.a).arms.find((o) => o.road === R && o.atA);
        const armB = net.nodes.get(road.b).arms.find((o) => o.road === R && !o.atA);
        // Paint runs straight on through a slip-road junction, and stops short of any other.
        const runs = (arm) => (arm.node.type === 'slip' && !arm.slip) || arm.node.type === 'split' || (arm.node.type === 'joint' && arm.node.arms.every((o) => o.road.S.mw && TP.medianOf(o.road.S) === TP.medianOf(road)));
        const a = runs(armA) ? 0 : R.trimA + (armA.slip ? 0 : 4);
        const b = R.len - (runs(armB) ? 0 : R.trimB + (armB.slip ? 0 : 4));
        const gap = TP.medianOf(road);
        const mid = -hw + road.f * LW; // the line between the two directions
        const laneAt = (k) => -hw + k * LW + (k >= road.f ? gap : 0); // left edge of lane k across the road
        if (road.mw) motorway(R, a, b, mid, gap);
        if (!R.drive) {
          for (let d = a; d < b - 2; d += 9) {
            if (hidden(R, d)) continue;
            const e = Math.min(b, d + 9);
            if (road.f && road.r && !gap) {
              if (road.f + road.r > 2) for (const o of [-0.6, 0.6]) dash(R, d, e, mid + o, 0.45);
              else dash(R, d, Math.min(b, d + 4.6), mid, 0.55);
            }
            for (let k = 1; k < road.f + road.r; k++) if (k !== road.f || !road.r) dash(R, d, Math.min(b, d + (road.mw ? 5 : 4)), laneAt(k), 0.5);
          }
          // One-way arrows.
          if (!road.f || !road.r) {
            const dir = road.f ? 1 : -1;
            for (let d = a + 16; d < b - 8; d += road.mw ? 80 : 46) if (!hidden(R, d)) for (let k = 0; k < road.f + road.r; k++) arrow(R, d, -hw + (k + 0.5) * LW, dir, 'S', 1.15);
          }
        }
        for (const L of [R.fwd, R.back]) {
          if (!L) continue;
          const N = L.to;
          const end = roadD(L, L.L - 0.9);
          const side = L.dir; // lateral positions flip with the direction of travel
          const m = L.n + (L.pocket ? 1 : 0);
          if ((N.type === 'cross' && !N.flow) || N.type === 'round') {
            const inner = laneLat(L, 0) + LW / 2;
            const outer = laneLat(L, m - 1) - LW / 2;
            const sign = N.type === 'round' ? 'yield' : N.ctl.type === 'lights' ? 'lights' : N.ctl.signs[R.id];
            if (hidden(R, end)) continue;
            if (sign === 'lights') dash(R, end - 0.7, end + 0.7, ((inner + outer) / 2) * side, inner - outer - 1);
            else if (sign === 'stop') dash(R, end - 1.1, end + 1.1, ((inner + outer) / 2) * side, inner - outer - 1);
            else if (sign === 'yield') for (let o = outer + 1.3; o < inner; o += 2.3) dash(R, end - 0.7, end + 0.7, o * side, 1.3);
            if (L.pocket) for (let s = L.L - L.pocket; s < L.L - 3; s += 5) dash(R, roadD(L, s), roadD(L, s + 3), (laneLat(L, m - 1) + LW / 2) * side, 0.5);
            if (L.arrows && (m > 1 || sign === 'lights') && L.L > 34) {
              for (let k = 0; k < m; k++) arrow(R, roadD(L, L.L - 14), laneLat(L, k) * side, L.dir, L.arrows[k], 1);
              if (L.L > 90 && m > 1) for (let k = 0; k < L.n; k++) arrow(R, roadD(L, L.L - 62), laneLat(L, k) * side, L.dir, L.arrows[k], 1);
            }
            // Poles stand by the kerb on the driver's side.
            const e = linkPos(L, L.L - 1.5, outer - 2.1, {});
            const y = TP.surface(R, end, e.x, e.y);
            onto(up(R, end));
            if (sign === 'lights') {
              const F = S.at(e.x, y, e.y, e.ang + Math.PI);
              F.cyl(0, 0, 0, 0.42, 0.35, 9, 6, colours.IRON, SIDE);
              F.box(0, 8.2, 0, 1.9, 5.6, 2.3, colours.DARK, [0, 0, 0.5, 0], 0.4);
              signals.push({ N, L, yaw: e.ang + Math.PI, at: [2, 1, 0].map((k) => F.P([1, 9.1 + k * 1.65, 0])) });
            } else if (sign === 'stop') {
              const F = S.at(e.x, y, e.y, e.ang + Math.PI);
              F.cyl(0, 0, 0, 0.3, 0.3, 7, 5, colours.IRON, SIDE);
              for (const [r, x, c] of [[2.3, 0.35, colours.WHITE], [1.95, 0.45, RED]]) for (let i = 0; i < 8; i++) F.tri([x, 8, 0], [x, 8 + Math.sin((i + 0.5) * 0.7854) * r, Math.cos((i + 0.5) * 0.7854) * r], [x, 8 + Math.sin((i + 1.5) * 0.7854) * r, Math.cos((i + 1.5) * 0.7854) * r], c, SIDE);
              F.quad([0.55, 7.7, -1.2], [0.55, 7.7, 1.2], [0.55, 8.3, 1.2], [0.55, 8.3, -1.2], colours.WHITE, SIDE);
            }
          }
        }
        if (!R.flat) offGround(R);
        else if (road.mw) rivers(R);
        else if (!R.drive) {
          rivers(R);
          // Lamps, and trees along anything wider than two lanes.
          for (let d = R.trimA + 14, k = 0; d < R.len - R.trimB - 12; d += 26, k++) {
            const s2 = k % 2 ? 1 : -1;
            along(R.pl, d, q);
            const lat = (hw + 3.7) * s2;
            const x = q.x - Math.sin(q.ang) * lat;
            const y = q.y + Math.cos(q.ang) * lat;
            if (kerbAt(x, y) < 2.4 || city.land.water(x, y) < 8 || overAt(x, y) < 4) continue;
            if (Math.floor(k / 2) % 2 || road.f + road.r <= 2) {
              if (k % 4 < 2) lampsAt.push({ x, y, ang: q.ang - (s2 * Math.PI) / 2 });
            } else avenue.push({ x: x - Math.sin(q.ang) * s2 * 2, y: y + Math.cos(q.ang) * s2 * 2, z: hill(x, y), kind: 0, s: 0.62 + rr() * 0.14, q: rr() * 0.75, yaw: rr() * 6 });
          }
        }
      }
      /** What only motorways have: solid edge lines, and a central reservation with planting or a barrier. */
      function motorway(R, a, b, mid, gap) {
        for (let d = a; d < b - 1; d += 6) {
          if (hidden(R, d)) continue;
          const e = Math.min(b, d + 6);
          for (const s of [-1, 1]) {
            const open = mouth(R, (d + e) / 2, s);
            if (open && R.S.f + R.S.r > 1) dash(R, d, d + 2.6, (R.half - 0.2) * s, 0.5);
            else if (!open) dash(R, d, e, (R.half - 1.1) * s, 0.42);
          }
          if (gap) for (const s of [-1, 1]) dash(R, d, e, mid + gap / 2 + (gap / 2 + 0.7) * s, 0.42);
        }
        if (!gap) return;
        const c = mid + gap / 2;
        const w = gap / 2 - 0.5;
        const grass = lin('#8fae4c');
        for (let d = a, k = 0; d < b - 0.5; d += 6, k++) {
          if (hidden(R, d)) continue;
          onto(up(R, d));
          const e = Math.min(b, d + 6);
          along(R.pl, d, q);
          const bare = Math.abs(R.z(d)) > 0.6 || city.land.water(q.x, q.y) < 9;
          const y = bare ? 1.9 : 0.75;
          const h = bare ? 0.7 : w;
          for (const s of [-1, 1]) {
            const [g, i] = s > 0 ? [e, d] : [d, e];
            S.quad(pt(R, g, c + h * s, 0), pt(R, i, c + h * s, 0), pt(R, i, c + h * s, y), pt(R, g, c + h * s, y), bare ? CONC : KERB, SIDE);
            if (!bare) S.quad(pt(R, g, c + h * s, y), pt(R, i, c + h * s, y), pt(R, i, c + (h - 0.8) * s, y), pt(R, g, c + (h - 0.8) * s, y), KERB, TOP);
          }
          const t = bare ? h : h - 0.8;
          S.quad(pt(R, d, c + t, y), pt(R, e, c + t, y), pt(R, e, c - t, y), pt(R, d, c - t, y), bare ? KERB : grass, TOP);
          if (bare) continue;
          // Low shrubs in drifts, with a tree every so often.
          const p = pt(R, d + 3, c + (rr() - 0.5) * 2.4, 0.9);
          const F = S.at(p[0], p[1], p[2]);
          if (k % 9 === 4 && b - d > 24 && d - a > 18) avenue.push({ x: p[0], y: p[2], z: p[1], kind: 0, s: 0.5 + rr() * 0.12, q: rr() * 0.75, yaw: rr() * 6 });
          else if (Math.sin(k * 0.42 + R.len) > -0.35) F.blob(0, 0.4, 0, 1.5 + rr() * 0.7, 0.75, Math.sin(k * 0.21) > 0 ? KIND.blossom : KIND.leaf, 0, rr());
        }
      }
      function arrow(R, d, lat, dir, turns, k) {
        onto(up(R, d));
        // Drawn pointing along the road; f(along, across) keeps left and right right.
        const f = (u, v) => pt(R, d + u * dir * k, lat + v * dir * k, 0.15);
        const tri = (p0, p1, p2) => P.tri(f(...p0), f(...p1), f(...p2), PAINT, SIDE);
        const bar = (u0, v0, u1, v1, w) => {
          const l = Math.hypot(u1 - u0, v1 - v0);
          const nx = (-(v1 - v0) / l) * w;
          const ny = ((u1 - u0) / l) * w;
          P.quad(f(u0 + nx, v0 + ny), f(u1 + nx, v1 + ny), f(u1 - nx, v1 - ny), f(u0 - nx, v0 - ny), PAINT, SIDE);
        };
        bar(-4, 0, turns.includes('S') ? 2 : 0.6, 0, 0.32);
        if (turns.includes('S')) tri([4.8, 0], [1.8, -1.15], [1.8, 1.15]);
        for (const [c, s] of [['L', -1], ['R', 1]]) {
          if (!turns.includes(c)) continue;
          bar(0.4, 0, 1.6, 1.5 * s, 0.3);
          tri([2.1, 3 * s], [0.3, 1.5 * s], [2.9, 0.9 * s]);
        }
      }
      const onLand = (N, n) => (i, r, y) => {
        const x = N.x + Math.cos((i / n) * Math.PI * 2) * r;
        const z = N.y + Math.sin((i / n) * Math.PI * 2) * r;
        return [x, TP.floorOf(N, x, z) + y, z];
      };
      /** A round plate that lies on the land: top at height y, with sides going down to y0. */
      function dish(N, R, y0, y, col, aux) {
        const n = 36;
        const at = onLand(N, n);
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < 3; k++) S.quad(at(i + 1, (R * k) / 3, y), at(i + 1, (R * (k + 1)) / 3, y), at(i, (R * (k + 1)) / 3, y), at(i, (R * k) / 3, y), col, aux);
          if (y0 != null) S.quad(at(i, R, y), at(i + 1, R, y), at(i + 1, R, y0), at(i, R, y0), col, SIDE);
        }
      }
      /** Half the width of a road on side s (-1 left, 1 right) at distance d, turn lanes included. */
      function edge(R, d, s) {
        const L = s < 0 ? R.fwd : R.back;
        if (!L || !L.pocket) return R.half;
        const left = L.L - (s < 0 ? d - R.trimA : R.len - R.trimB - d); // road still to go
        return R.half + LW * ss(L.pocket + 16, L.pocket, left);
      }
      /**
       * Outline of a raised junction: for each gap between two arms, the edge from the right side of one
       * to the left side of the next. Corners are rounded, and roads flare out into a roundabout.
       */
      function outline(N) {
        const ends = N.arms.map((a) => {
          const R = a.road;
          const d = a.atA ? R.trimA : R.len - R.trimB;
          along(R.pl, d, q);
          const ang = q.ang + (a.atA ? 0 : Math.PI);
          const [c, s] = [Math.cos(ang), Math.sin(ang)];
          const side = (k) => (edge(R, d, a.atA ? k : -k) + 0.6) * k;
          return { c, s, right: { x: q.x - s * side(1), y: q.y + c * side(1) }, left: { x: q.x - s * side(-1), y: q.y + c * side(-1) } };
        });
        const O = N.type === 'round' ? TP.RB[N.ringLanes].outer + 0.6 : 0;
        const toward = (p, e, t) => ({ x: p.x - e.c * t, y: p.y - e.s * t });
        const bend = (out, a, c, b, n = 8) => {
          for (let i = 0; i <= n; i++) {
            const t = i / n;
            const u = 1 - t;
            out.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
          }
        };
        /** How far in from an arm's edge its line meets the roundabout. */
        const hit = (p, e) => {
          const [x, y] = [p.x - N.x, p.y - N.y];
          const b = x * e.c + y * e.s;
          return b - Math.sqrt(Math.max(0, b * b - (x * x + y * y - O * O)));
        };
        return ends.map((e, i) => {
          const f = ends[(i + 1) % ends.length];
          const [P, Q] = [e.right, f.left];
          const out = [P];
          if (O) {
            const [tp, tq] = [hit(P, e), hit(Q, f)];
            const [p, w] = [toward(P, e, tp), toward(Q, f, tq)];
            const a0 = Math.atan2(p.y - N.y, p.x - N.x);
            const span = TP.wrapPos(Math.atan2(w.y - N.y, w.x - N.x) - a0);
            const at = (a) => ({ x: N.x + Math.cos(a) * O, y: N.y + Math.sin(a) * O });
            const g = Math.min(13, (span * O) / 2, tp, tq);
            bend(out, toward(P, e, tp - g), p, at(a0 + g / O));
            const n = Math.ceil((span * O - 2 * g) / 5);
            for (let k = 1; k < n; k++) out.push(at(a0 + g / O + ((span - (2 * g) / O) * k) / n));
            bend(out, at(a0 + span - g / O), w, toward(Q, f, tq - g));
          } else {
            // Where the two edges would meet.
            const den = e.c * f.s - e.s * f.c;
            const tp = ((P.x - Q.x) * f.s - (P.y - Q.y) * f.c) / den;
            const tq = ((P.x - Q.x) * e.s - (P.y - Q.y) * e.c) / den;
            if (Math.abs(den) > 0.12 && tp > 0.5 && tq > 0.5 && tp < 90 && tq < 90) {
              const g = Math.min(tp, tq, 20);
              bend(out, toward(P, e, tp - g), toward(P, e, tp), toward(Q, f, tq - g));
            }
          }
          out.push(Q);
          return out.filter((p, k) => !k || Math.hypot(p.x - out[k - 1].x, p.y - out[k - 1].y) > 0.05);
        });
      }
      /** The deck of a raised junction, with a parapet along every edge that isn't a way in, and pillars. */
      function plate(N) {
        const v = (p, y, o = 0) => [p.x + (p.nx || 0) * o, TP.floorOf(N, p.x, p.y) + y, p.y + (p.ny || 0) * o];
        const sides = outline(N);
        const mid = { x: N.x, y: N.y };
        const under = N.z < BANK ? -N.z - 1.2 : -2.2; // near the ground it's a solid bank
        const fan = (a, b) => {
          S.tri(v(mid, 0.05), v(b, 0.05), v(a, 0.05), TAR, [KIND.road, 0, 0.12, 0]);
          if (under === -2.2) S.tri(v(mid, -2.2), v(a, -2.2), v(b, -2.2), CONC, SIDE);
        };
        sides.forEach((line, i) => {
          line.forEach((p, k) => {
            const a = line[Math.max(0, k - 1)];
            const b = line[Math.min(line.length - 1, k + 1)];
            const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            p.nx = (b.y - a.y) / l;
            p.ny = -(b.x - a.x) / l;
          });
          for (let k = 0; k < line.length - 1; k++) {
            const [a, b] = [line[k], line[k + 1]];
            fan(a, b);
            S.quad(v(b, 0), v(b, 2.2), v(a, 2.2), v(a, 0), CONC, SIDE);
            S.quad(v(b, 2.2), v(b, 2.2, 1.2), v(a, 2.2, 1.2), v(a, 2.2), RIM, FLUSH);
            S.quad(v(a, 2.2, 1.2), v(b, 2.2, 1.2), v(b, under, 1.2), v(a, under, 1.2), CONC, SIDE);
            if (under === -2.2) S.quad(v(a, -2.2, 1.2), v(b, -2.2, 1.2), v(b, -2.2), v(a, -2.2), CONC, SIDE);
          }
          const next = sides[(i + 1) % sides.length][0];
          fan(line[line.length - 1], next); // across the end of the next road
          const m = line[line.length >> 1];
          const k = 1 - 7 / Math.max(14, Math.hypot(m.x - N.x, m.y - N.y));
          pillar(N.x + (m.x - N.x) * k, N.y + (m.y - N.y) * k, N.y0);
        });
        if (N.type !== 'round') pillar(N.x, N.y, N.y0);
      }
      /** A column up to a deck at height `top`, where there is room for one. Returns whether there was. */
      function pillar(x, y, top) {
        const g = hill(x, y);
        if (top - g < 9 || kerbAt(x, y) < 3.4 || cutAt(x, y) < 4 || city.land.water(x, y) < -30) return false;
        // Not through another road on the way down.
        for (const R of high) {
          if (x < R.box[0] || x > R.box[2] || y < R.box[1] || y > R.box[3]) continue;
          const hit = TP.nearest(R.pl, x, y);
          if (hit.d < R.half + 3.6 && R.z(hit.u) > 0 && R.y(hit.u) < top - 5) return false;
        }
        for (const N of net.nodes.values()) if (N.z > 1 && N.y0 < top - 5 && N.arms.length > 2 && Math.hypot(N.x - x, N.y - y) < (N.type === 'round' ? TP.RB[N.ringLanes].outer : N.R) + 4) return false;
        S.at(x, g - 6, y).cyl(0, 0, 0, 2.1, 2.1, top - g + 4, 10, CONC, SIDE);
        return true;
      }
      function deck(R, d0, d1, thick) {
        const p = (d, lat, y) => pt(R, d, lat, y);
        // The wall grows out of the kerb as the ramp leaves the ground.
        const grow = (d) => ss(0.2, 4, R.z(d));
        const w = (d, s) => (edge(R, d, s) + 0.6 * grow(d)) * s;
        S.quad(p(d0, w(d0, 1), 0.05), p(d1, w(d1, 1), 0.05), p(d1, w(d1, -1), 0.05), p(d0, w(d0, -1), 0.05), TAR, [KIND.road, 0, 0.12, 0]);
        for (const s of [-1, 1]) {
          const open = mouth(R, (d0 + d1) / 2, s);
          const o = (d) => w(d, s);
          const e = (d) => o(d) + (open ? 0 : 1.2 * s);
          const top = (d) => 0.2 + 2 * grow(d);
          const at = (y, d) => (typeof y === 'function' ? y(d) : y);
          const [a, b] = s > 0 ? [d1, d0] : [d0, d1]; // so that every face points outwards
          const wall = (l0, y0, l1, y1, col, aux = SIDE) => S.quad(p(a, l0(a), at(y0, a)), p(b, l0(b), at(y0, b)), p(b, l1(b), at(y1, b)), p(a, l1(a), at(y1, a)), col, aux);
          if (!open) wall(o, 0, o, top, CONC);
          if (!open) wall(o, top, e, top, RIM, FLUSH);
          if (!open) wall(e, top, e, -thick, CONC);
          wall(e, -thick, () => 0, -thick, CONC);
        }
      }
      /** Everything a road needs where it isn't on the ground: decks above it, cuttings and portals below. */
      function offGround(R) {
        const step = 1;
        const side = (d) => (R.z(d) > 0.12 ? 1 : R.z(d) < -0.1 ? -1 : 0);
        let from = 0;
        let now = side(0);
        for (let d = step; ; d += step) {
          const e = Math.min(d, R.len);
          const next = e < R.len ? side(e) : 2;
          if (next !== now) {
            if (now > 0) flyover(R, from, e);
            if (now < 0) sunken(R, from, e);
            from = e;
            now = next;
          }
          if (e >= R.len) break;
        }
      }
      function flyover(R, d0, d1) {
        onto(true);
        const N = [R.S.a, R.S.b].map((id) => net.nodes.get(id));
        const own = N.map((n) => n.z > 0.12 && n.arms.length > 1 && n.type !== 'slip' && n.type !== 'split'); // has a deck of its own
        if (own[0]) d0 = Math.max(d0, R.trimA);
        if (own[1]) d1 = Math.min(d1, R.len - R.trimB);
        if (d1 <= d0) return;
        let up = d0;
        let down = d1;
        while (up < d1 && R.z(up) < BANK) up += 0.5;
        while (down > up && R.z(down) < BANK) down -= 0.5;
        const stretch = (from, to, thick) => {
          const n = Math.max(1, Math.ceil((to - from) / 6));
          for (let i = 0; i < n; i++) {
            const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
            along(R.pl, (a + b) / 2, q);
            const t = thick || Math.max(R.z(a), R.z(b)) + (city.land.water(q.x, q.y) < 6 ? 9 : 1.2);
            deck(R, a, b, t);
          }
        };
        if (up > d0) stretch(d0, Math.min(up, d1));
        if (down > up) stretch(up, down, 2.2);
        if (d1 > down && down >= up) stretch(down, d1);
        for (const [d, s, at] of [[up, 1, d0], [down, -1, d1]]) {
          if (Math.abs(d - at) < 1 || up >= down) continue;
          const f = (R.half + 1.8) * s;
          S.quad(pt(R, d, f, -2.1), pt(R, d, -f, -2.1), pt(R, d, -f, -BANK - 2), pt(R, d, f, -BANK - 2), CONC, SIDE); // the abutment
        }
        const n = Math.round((down - up) / 46);
        for (let i = own[0] || up > d0 ? 0 : 1; i < n; i++) {
          // Move a little along if something is in the way.
          for (const off of [0, 6, -6, 12, -12, 18, -18]) {
            const d = up + ((down - up) * (i + 0.5)) / n + off;
            if (d < up || d > down) continue;
            along(R.pl, d, q);
            const [x, y, ang] = [q.x, q.y, q.ang];
            const top = R.y(d);
            if (!pillar(x, y, top)) continue;
            S.at(x, top - 4.6, y, ang).box(0, 0.01, 0, 3.2, 2.6, R.half * 1.7, CONC, SIDE, 0.6);
            break;
          }
        }
        // Where a road has been left unfinished in the air, close it off.
        N.forEach((n, i) => {
          if (n.z < 0.5 || n.type !== 'end') return;
          const f = R.half + 1.8;
          along(R.pl, i ? R.len : 0, q);
          S.at(q.x, R.y(i ? R.len : 0), q.y, q.ang).box(i ? -0.6 : 0.6, -2.2, 0, 1.2, 5, f * 2, RED, SIDE, 0.2);
        });
      }
      /** Below ground: an open cutting as far as the roof, and a stone portal there. */
      function sunken(R, d0, d1) {
        onto(false);
        const p = (d, lat, y) => pt(R, d, lat, y);
        /** Ground level beside the road. */
        const rim = (d, lat, y) => {
          along(R.pl, d, q);
          const x = q.x - Math.sin(q.ang) * lat;
          const z = q.y + Math.cos(q.ang) * lat;
          return [x, hill(x, z) + y, z];
        };
        const w = R.half + 1.5;
        const sunk = (d) => ss(-0.1, -3, R.z(d)); // the cutting opens out from the width of the road
        const wide = (d) => R.half + 1.5 * sunk(d);
        const dark = lin('#231d22');
        const st = lin('#cdbfa8');
        for (let a = d0; a < d1 - 0.01; a += 4) {
          const b = Math.min(d1, a + 4);
          if (Math.max(R.z(a), R.z(b)) < -16) continue;
          const shade = Math.max(R.z(a), R.z(b)) < -14.5;
          const [f, j] = [wide(a), wide(b)];
          S.quad(p(a, f, 0.03), p(b, j, 0.03), p(b, -j, 0.03), p(a, -f, 0.03), shade ? dark : TAR, shade ? SIDE : [KIND.road, 0, 0.1, 0]);
          const y = (u) => (shade ? -3 : 0.08 + 0.42 * sunk(u));
          const out = (u) => R.half + 1.6 + 1.3 * sunk(u);
          for (const s of [-1, 1]) {
            if (mouth(R, (a + b) / 2, s)) continue;
            const [e, g] = s > 0 ? [b, a] : [a, b]; // so that every face points outwards
            S.quad(p(e, wide(e) * s, 0), p(g, wide(g) * s, 0), rim(g, wide(g) * s, y(g)), rim(e, wide(e) * s, y(e)), shade ? dark : st, SIDE);
            if (!shade) S.quad(rim(e, wide(e) * s, y(e)), rim(g, wide(g) * s, y(g)), rim(g, out(g) * s, y(g)), rim(e, out(e) * s, y(e)), RIM, FLUSH);
          }
        }
        for (let d = d0 + 0.5; d < d1; d += 0.5) {
          const [was, now] = [R.z(d - 0.5) > -13.2, R.z(d) > -13.2];
          if (was !== now) portal(R, d, was ? 1 : -1, w, st, dark);
        }
        // Left unfinished in the open: a wall across the end.
        [R.S.a, R.S.b].forEach((id, i) => {
          const n = net.nodes.get(id);
          const d = i ? R.len : 0;
          if (n.type !== 'end' || R.z(d) > -1 || R.z(d) < -13.2 || (i ? d1 < R.len : d0 > 0)) return;
          along(R.pl, d, q);
          const F = S.at(q.x, R.y(d), q.y, q.ang);
          F.box(0, 0, 0, 1.6, -R.z(d) + 0.5, w * 2, st, SIDE, 0.1);
          F.box(i ? -2 : 2, 0, 0, 1, 2.2, R.half * 1.6, RED, SIDE, 0.2);
        });
      }
      /** A stone arch where a cutting goes underground at distance d. dir is 1 if the road goes down with d. */
      function portal(R, d, dir, w, st, dark) {
        along(R.pl, d, q);
        const F = S.at(q.x, hill(q.x, q.y), q.y, q.ang + (dir > 0 ? Math.PI : 0));
        const z = R.z(d);
        const n = 12;
        const arch = (i) => [-Math.cos((i / n) * Math.PI) * w, z + 4.6 + Math.sin((i / n) * Math.PI) * 5.6];
        for (let i = 0; i < n; i++) {
          const a = arch(i);
          const b = arch(i + 1);
          F.quad([0, a[1], a[0]], [0, 1.4, a[0]], [0, 1.4, b[0]], [0, b[1], b[0]], st, SIDE);
          F.quad([0.3, a[1], a[0]], [0.3, a[1] + 1.2, a[0] * 1.02], [0.3, b[1] + 1.2, b[0] * 1.02], [0.3, b[1], b[0]], KERB, SIDE);
        }
        F.box(-0.6, 0.6, 0, 2.6, 1.6, w * 2 + 4, KERB, TOP, 0.3);
        F.quad([-9, z, -w], [-9, -2, -w], [-9, -2, w], [-9, z, w], dark, SIDE);
      }
      /** A road over water stands on a low stone bridge. */
      function rivers(R) {
        let on = null;
        for (let d = 0; d <= R.len + 4; d += 4) {
          along(R.pl, Math.min(d, R.len), q);
          const wet = d <= R.len && city.land.water(q.x, q.y) < 8;
          if (wet && on === null) on = Math.max(0, d - 2);
          if (wet || on === null) continue;
          const d1 = Math.min(R.len, d);
          for (let s = on; s < d1 - 0.01; s += 6) {
            const e = Math.min(d1, s + 6);
            deck(R, s, e, 1.8, s > R.trimA - 1 && e < R.len - R.trimB + 1);
          }
          for (let s = on + 12; s < d1 - 8; s += 24) {
            along(R.pl, s, q);
            if (city.land.water(q.x, q.y) < 0) S.at(q.x, 0, q.y, q.ang).box(0, -10.5, 0, 3.6, 9, R.half * 2, colours.STONE, SIDE, 0.8);
          }
          on = null;
        }
      }
      for (const N of net.nodes.values()) {
        onto(N.z > 0.12);
        // A junction out over the water needs something to stand on.
        if (!N.lv && N.arms.length > 1 && !N.flow && city.land.water(N.x, N.y) < N.R * 0.7) {
          const w = N.type === 'round' ? TP.RB[N.ringLanes].outer + 1 : N.R + 2;
          S.at(N.x, 0, N.y).cyl(0, -1.8, 0, w, w, 1.82, 32, TAR, [KIND.road, 0, 0.12, 0]);
          S.at(N.x, 0, N.y).cyl(0, -10, 0, w * 0.4, w * 0.5, 9, 16, colours.STONE, SIDE);
        }
        if (N.type === 'round' && N.z > -1) {
          const g = TP.RB[N.ringLanes];
          if (N.z > 0.12) plate(N);
          const grass = lin('#8fb14e');
          if (N.ringLanes > 1) {
            const line = (i, d) => onLand(N, 60)(i, g.ring + LW / 2 + d, 0.14);
            for (let i = 0; i < 60; i += 2.5) P.quad(line(i, 0.25), line(i + 1.1, 0.25), line(i + 1.1, -0.25), line(i, -0.25), PAINT, SIDE);
          }
          dish(N, g.island, -0.4, 0.7, KERB, TOP);
          dish(N, g.island - 1.1, 0.5, 0.78, grass, TOP);
          // Planted in uneven drifts, thickest in the middle.
          const ri = TP.mulberry32(Math.round(N.x * 7 + N.y * 13));
          const turn = ri() * 6;
          for (let i = 0; i < 26; i++) {
            const a = turn + i * 2.4;
            const d = Math.sqrt(i / 26) * (g.island - 4);
            if (Math.sin(a * 2 + turn) < -0.55 && d > 6) continue;
            const x = N.x + Math.cos(a) * d;
            const y = N.y + Math.sin(a) * d;
            S.at(x, TP.floorOf(N, x, y) + 1.1, y).blob(0, 0, 0, 1.3 + ri() * 0.9, 0.6 + ri() * 0.3, i % 4 === 1 ? KIND.blossom : KIND.leaf, 0, ri());
          }
          // Trees need soil under them, so only on the ground.
          for (let i = 0; !N.lv && i < 3; i++) {
            const a = turn + i * 2.1;
            const d = 3 + ri() * (g.island - 11);
            const x = N.x + Math.cos(a) * d;
            const y = N.y + Math.sin(a) * d;
            avenue.push({ x, y, z: hill(x, y) + 0.6, kind: 0, s: 0.6 + ri() * 0.25, q: ri() * 0.75, yaw: ri() * 6 });
          }
        } else if (N.z > 0.12 && N.arms.length > 1 && N.type !== 'slip' && N.type !== 'split') plate(N);
      }
      swap(marks, ground.P.done());
      swap(built, ground.S.done());
      swap(aloftMarks, above.P.done());
      swap(aloft, above.S.done());

      // Lamps and signal bulbs are copies of one shape.
      const copies = (old, geo, m, n, layer, cast) => {
        if (old) {
          scene.remove(old);
          casters.delete(old);
          old.geometry.dispose();
          old.dispose();
        }
        const g = geo.clone();
        if (layer) g.setAttribute('iState', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
        const o = new THREE.InstancedMesh(g, m, n);
        o.frustumCulled = false;
        o.layers.set(layer);
        scene.add(o);
        if (cast) casters.add(o);
        return o;
      };
      lampMesh = copies(lampMesh, M.lamp, lampMat, lampsAt.length, STILL, true);
      lampsAt.forEach((l, i) => {
        m4.makeRotationY(-l.ang);
        m4.setPosition(l.x, hill(l.x, l.y), l.y);
        lampMesh.setMatrixAt(i, m4);
      });
      bulbMesh = copies(bulbMesh, M.bulb, bulbMat, signals.length * 3, MOVES, false);
      signals.forEach((s, i) =>
        s.at.forEach((p, k) => {
          m4.makeRotationY(-s.yaw);
          m4.setPosition(...p);
          bulbMesh.setMatrixAt(i * 3 + k, m4);
        }),
      );

      // One ribbon per link, coloured by how much of it is standing still.
      const pos = [];
      const att = [];
      const idx = [];
      const before = new Map(flowGeo.links.filter((e) => !e.way).map((e) => [e.L.key, e]));
      flowGeo.links = [];
      for (const L of [...net.links].sort((p, o) => p.road.z(p.road.len / 2) - o.road.z(o.road.len / 2))) {
        const n = Math.max(2, Math.ceil(L.L / 7));
        const lat = laneLat(L, (L.n - 1) / 2);
        const hw = (L.n * LW) / 2 - 0.6;
        const base = pos.length / 3;
        for (let i = 0; i <= n; i++) {
          const s = (L.L * i) / n;
          linkPos(L, s, lat, q);
          for (const k of [-1, 1]) {
            const x = q.x - Math.sin(q.ang) * hw * k;
            const z = q.y + Math.cos(q.ang) * hw * k;
            pos.push(x, TP.surface(L.road, roadD(L, s), x, z) + 0.24, z);
            att.push(0, s, k, L.L);
          }
          const b = base + i * 2;
          if (i < n) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
        // Carry the colours over from before the roads changed.
        const was = before.get(L.key);
        const slow = new Float32Array(n + 1);
        if (was) for (let i = 0; i <= n; i++) slow[i] = was.slow[Math.round((i / n) * was.n)];
        flowGeo.links.push({ L, base, n, heat: new Float32Array(n + 1), slow });
      }
      // And across the junctions that traffic runs straight through.
      for (const N of net.nodes.values()) {
        if (!N.flow) continue;
        for (const a of N.arms) for (const way of a.inLink ? a.inLink.next : []) {
          const [p, o] = [way.moves[0], way.moves[way.moves.length - 1]];
          const line = polyline(p.pl.pts.map((e, i) => ({ x: (e.x + o.pl.pts[i].x) / 2, y: (e.y + o.pl.pts[i].y) / 2 })));
          const n = Math.max(1, Math.ceil(line.len / 7));
          const hw = (way.moves.length * LW) / 2 - 0.6;
          const base = pos.length / 3;
          for (let i = 0; i <= n; i++) {
            const s = (line.len * i) / n;
            along(line, s, q);
            for (const k of [-1, 1]) {
              const x = q.x - Math.sin(q.ang) * hw * k;
              const z = q.y + Math.cos(q.ang) * hw * k;
              pos.push(x, TP.passing(p, (s / line.len) * p.len, x, z) + 0.24, z);
              att.push(0, s + 8, k, line.len + 16);
            }
            const b = base + i * 2;
            if (i < n) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          }
          const from = flowGeo.links.find((e) => e.L === a.inLink);
          flowGeo.links.push({ way, from, L: a.inLink, base, n });
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('q', new THREE.Float32BufferAttribute(att, 4));
      g.setAttribute('slow', new THREE.Float32BufferAttribute(new Float32Array(att.length / 4), 1));
      g.setIndex(idx);
      swap(flow, g);
    }

    // ================================================================ homes and workplaces
    const homeMeshes = M.homes.map((geo) => {
      const g = geo.clone();
      const max = 600;
      g.setAttribute('iState', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
      const m = new THREE.InstancedMesh(g, homeMat, max);
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
      casters.add(m);
      return m;
    });
    const pop = (t) => (t >= 1 ? 1 : 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)); // springs up a little past full size
    function placeHomes(now) {
      const n = M.homes.map(() => 0);
      let busy = false;
      for (const h of city.homes) {
        const k = TP.homeStyle(h);
        const m = homeMeshes[k];
        const i = n[k];
        if (i >= m.instanceMatrix.count) continue;
        n[k]++;
        const age = now == null ? 1 : clamp((now - (h.shown || 0)) / 0.55, 0, 1);
        if (age < 1) busy = true;
        const s = Math.max(0.01, pop(age));
        const c = Math.cos(h.ang);
        const w = Math.sin(h.ang);
        const flip = TP.homeFlip(h);
        m4.set(c * s, 0, -w * s * flip, h.x, 0, s, 0, hill(h.x, h.y) - 0.2, w * s, 0, c * s * flip, h.y, 0, 0, 0, 1);
        m.setMatrixAt(i, m4);
        m.geometry.attributes.iState.setXYZ(i, h.seed % 8, (h.seed >> 4) % 8, ((h.seed * 7) % 101) / 101);
      }
      homeMeshes.forEach((m, k) => {
        m.count = n[k];
        m.instanceMatrix.needsUpdate = true;
        m.geometry.attributes.iState.needsUpdate = true;
      });
      return busy;
    }
    // Drives and car parks, laid over the land.
    const pads = add(empty(), paintMat, { cast: false, order: 1 });
    const GRAVEL = ['#c9b694', '#b9a98f', '#a79a8c', '#b98d73'].map(lin);
    const BAYLINE = lin('#efe6d2');
    function placePads() {
      const G = new M.Geo();
      const aux = [KIND.road, 0, 0.4, 0];
      const swept = [KIND.road, 0, 0.12, 0];
      /** A flat patch in the yard of `o`, from (x0, z0) to (x1, z1) in its own directions, following the land. */
      const patch = (o, x0, z0, x1, z1, col, up = 0.1, a = aux) => {
        const c = Math.cos(o.ang);
        const s = Math.sin(o.ang);
        const at = (x, z) => {
          const wx = o.x + c * x - s * z;
          const wy = o.y + s * x + c * z;
          return [wx, hill(wx, wy) + up, wy];
        };
        const nx = Math.max(1, Math.ceil((x1 - x0) / 5));
        const nz = Math.max(1, Math.ceil((z1 - z0) / 5));
        for (let i = 0; i < nx; i++) {
          for (let j = 0; j < nz; j++) {
            const [xa, xb] = [x0 + ((x1 - x0) * i) / nx, x0 + ((x1 - x0) * (i + 1)) / nx];
            const [za, zb] = [z0 + ((z1 - z0) * j) / nz, z0 + ((z1 - z0) * (j + 1)) / nz];
            G.quad(at(xa, za), at(xa, zb), at(xb, zb), at(xb, za), col, a);
          }
        }
      };
      for (const h of city.homes) {
        const col = GRAVEL[h.seed % GRAVEL.length];
        if (TP.homeStyle(h) === 4) patch(h, 6.2, -3, 13.4, 3, GRAVEL[2], 0.1);
        else {
          const z = TP.driveOf(h) * TP.homeFlip(h);
          patch(h, -8.6, z - 2.9, 13.4, z + 2.9, col, 0.1);
        }
      }
      for (const p of city.places) {
        const { bays } = TP.LOTS[p.type];
        const soft = p.type === 'farm' || p.type === 'lake' || p.type === 'green';
        const col = soft ? GRAVEL[0] : [0.15, 0.142, 0.15];
        const line = soft ? GRAVEL[2] : BAYLINE;
        const snow = soft ? aux : swept;
        for (const side of [-1, 1]) {
          const mine = bays.filter((b) => b[1] === side).map((b) => b[0]);
          if (!mine.length) continue;
          const [a, b] = [Math.min(...mine) - 2.5, Math.max(...mine) + 2.5];
          const z = (q) => [Math.min(side * q[0], side * q[1]), Math.max(side * q[0], side * q[1])];
          const [z0, z1] = z([2.5, 15]);
          patch(p, a, z0, b, z1, col, 0.1, snow);
          const [l0, l1] = z([5, 14.6]);
          for (let x = a; x <= b + 0.1; x += 5) patch(p, x - 0.16, l0, x + 0.16, l1, line, 0.16, snow);
        }
        // The way in, from the road's end to the door.
        const gate = TP.LOTS[p.type].gate;
        const far = TP.PLACES[p.type].r + 2;
        const near = gate ? gate[0] : Math.min(...bays.map((b) => b[0])) - 3;
        if (gate && gate[1]) patch(p, gate[0], gate[1] - 3.2, Math.min(...bays.map((b) => b[0])) + 1, 3.2, col, 0.08, snow);
        else patch(p, near, -3.2, far, 3.2, col, 0.08, snow);
      }
      swap(pads, G.done());
    }

    // Signposts with the name of the next town, where roads leave the map.
    const signs = new Map();
    const signFaces = new Map();
    function signFace(name) {
      if (signFaces.has(name)) return signFaces.get(name);
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 192;
      const g = c.getContext('2d');
      g.fillStyle = '#2f6b5c';
      g.fillRect(0, 0, 512, 192);
      g.strokeStyle = '#fbf5ea';
      g.lineWidth = 9;
      g.beginPath();
      g.roundRect(14, 14, 484, 164, 22);
      g.stroke();
      g.fillStyle = '#fbf5ea';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let px = 92;
      do g.font = `700 ${(px -= 4)}px "Trebuchet MS", "Segoe UI", sans-serif`;
      while (px > 30 && g.measureText(name).width > 430);
      g.fillText(name, 256, 102);
      const t = keep(new THREE.CanvasTexture(c));
      t.encoding = THREE.sRGBEncoding;
      t.anisotropy = 4;
      const m = mat(
        `varying vec2 vU; varying vec3 vW, vN; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vU=uv; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
        COMMON + `uniform sampler2D uFace; varying vec2 vU; varying vec3 vW, vN; void main(){ vec3 b=texture(uFace,vU).rgb; gl_FragColor=vec4(lit(b,vN,shadow(vW+vN*.4,.0011,3.),.3)+b*uNight*.9,1.); }`,
        { uniforms: { uFace: { value: t } } },
      );
      signFaces.set(name, m);
      return m;
    }
    function placeSigns() {
      const seen = new Set();
      for (const e of city.exits) {
        const key = e.id + e.node;
        const id = Object.keys(city.plan.s).find((k) => city.plan.s[k].a === e.node || city.plan.s[k].b === e.node);
        if (!id) continue;
        const S = city.plan.s[id];
        const pl = TP.curveOf(city.plan, S);
        const out = S.b === e.node; // the road runs towards the edge
        const p = along(pl, out ? Math.max(0, pl.len - 46) : Math.min(pl.len, 46), {});
        const ang = p.ang + (out ? 0 : Math.PI); // the way out of town
        const off = TP.halfOf(S) + 9.5;
        const x = p.x + Math.sin(ang) * off;
        const y = p.y - Math.cos(ang) * off;
        // Facing the drivers, but turned a little to the south, where the player usually looks from.
        const turn = -Math.cos(ang) * 0.95;
        const at = [key, key + ':face'];
        at.forEach((k) => seen.add(k));
        const old = signs.get(key);
        if (old && Math.hypot(old.position.x - x, old.position.z - y) < 0.1) continue;
        for (const k of at) if (signs.has(k)) scene.remove(signs.get(k));
        const post = add(M.signpost.clone(), solid);
        // The name on both sides.
        const one = new THREE.PlaneGeometry(13, 4.9).rotateY(Math.PI / 2).translate(0.32, 6.1, 0);
        const two = one.clone().rotateY(Math.PI);
        const both = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv']) both.setAttribute(k, new THREE.BufferAttribute(new Float32Array([...one.attributes[k].array, ...two.attributes[k].array]), one.attributes[k].itemSize));
        both.setIndex([...one.index.array, ...[...two.index.array].map((q) => q + 4)]);
        const face = add(both, signFace(e.name), { cast: false });
        for (const m of [post, face]) {
          m.position.set(x, hill(x, y), y);
          m.rotation.y = -(ang + Math.PI + turn);
        }
        signs.set(at[0], post);
        signs.set(at[1], face);
      }
      for (const [k, m] of signs) {
        if (seen.has(k)) continue;
        scene.remove(m);
        casters.delete(m);
        signs.delete(k);
      }
    }
    const placeMeshes = new Map();
    const fairMeshes = new Map();
    const wheelMeshes = new Map();
    function placePlaces() {
      const seen = new Set();
      for (const p of city.places) {
        const key = p.id + ':' + p.size;
        seen.add(key);
        if (!placeMeshes.has(key)) {
          const m = add(M.place(p.type, p.size), solid);
          m.position.set(p.x, hill(p.x, p.y), p.y);
          m.rotation.y = -p.ang;
          placeMeshes.set(key, m);
        }
        const fairOn = p.type === 'green' && city.event().id === 'fair' && city.event().on;
        if (fairOn && !fairMeshes.has(p.id)) {
          const m = add(M.fair, solid);
          m.position.set(p.x, hill(p.x, p.y), p.y);
          m.rotation.y = -p.ang;
          fairMeshes.set(p.id, m);
          const w = add(M.wheel, solid, { layer: MOVES, cast: false });
          w.position.set(p.x - Math.cos(p.ang) * 21, hill(p.x, p.y) + 21, p.y - Math.sin(p.ang) * 21);
          w.rotation.order = 'YXZ';
          w.rotation.y = -p.ang;
          wheelMeshes.set(p.id, w);
        } else if (!fairOn && fairMeshes.has(p.id)) {
          for (const list of [fairMeshes, wheelMeshes]) {
            scene.remove(list.get(p.id));
            casters.delete(list.get(p.id));
            list.delete(p.id);
          }
        }
        if (p.type === 'lake' && !placeMeshes.has(p.id + ':jetty')) {
          // Out from the bank, square to the shore.
          const w = city.land.water;
          const gx = w(p.x + 6, p.y) - w(p.x - 6, p.y);
          const gy = w(p.x, p.y + 6) - w(p.x, p.y - 6);
          const a = Math.atan2(-gy, -gx);
          let d = 0;
          while (d < 90 && w(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d) > 4) d += 2;
          const m = add(M.jetty, solid);
          m.position.set(p.x + Math.cos(a) * d, 0, p.y + Math.sin(a) * d);
          m.rotation.y = -a;
          placeMeshes.set(p.id + ':jetty', m);
        }
        seen.add(p.id + ':jetty');
      }
      for (const [key, m] of placeMeshes) {
        if (seen.has(key)) continue;
        scene.remove(m);
        casters.delete(m);
        placeMeshes.delete(key);
      }
    }

    // ---------------------------------------------------------------- pools of light and soft shade
    const sprite = (stops) => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      for (const [at, col] of stops) r.addColorStop(at, col);
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      return c;
    };
    const warm = (hex) => {
      const c = `${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`;
      return sprite([[0, `rgba(${c},.62)`], [0.35, `rgba(${c},.26)`], [0.7, `rgba(${c},.07)`], [1, `rgba(${c},0)`]]);
    };
    const POOL = { lamp: warm('#ffb45c'), home: warm('#ffb566'), fair: warm('#ff9d5c') };
    const puff = (c) => sprite([[0, `rgba(${c},1)`], [0.55, `rgba(${c},.6)`], [1, `rgba(${c},0)`]]);
    const SHADE = { r: puff('255,0,0'), g: puff('0,255,0'), b: puff('0,0,255') };
    function paintLight() {
      const todo = chunks.filter((c) => c.touched);
      if (!todo.length) return;
      const whole = !city.endless;
      const near = (x, y, r) => whole || todo.some(({ rect: q }) => x + r > q.x0 && x - r < q.x1 && y + r > q.y0 && y - r < q.y1);
      const dot = (P, s, x, y, r, a) => {
        if (!near(x, y, r)) return;
        P.g.globalAlpha = a;
        P.g.drawImage(s, (x - r - board.x0) / 4, (y - r - board.y0) / 4, r / 2, r / 2);
      };
      for (const P of [glow, soft]) {
        P.g.save();
        P.g.beginPath();
        if (whole) P.g.rect(0, 0, P.w, P.h);
        else for (const { rect: q } of todo) P.g.rect((q.x0 - board.x0) / 4, (q.y0 - board.y0) / 4, (q.x1 - q.x0) / 4, (q.y1 - q.y0) / 4);
        P.g.clip();
        P.g.globalCompositeOperation = 'source-over';
        P.g.globalAlpha = 1;
        P.g.fillStyle = '#000';
        P.g.fillRect(0, 0, P.w, P.h);
        P.g.globalCompositeOperation = 'lighter';
      }
      for (const l of lampsAt) dot(glow, POOL.lamp, l.x + Math.cos(l.ang) * 5, l.y + Math.sin(l.ang) * 5, 40, 0.9);
      for (const h of city.homes) {
        dot(glow, POOL.home, h.x + Math.cos(h.ang) * 9, h.y + Math.sin(h.ang) * 9, 24, 0.55);
        dot(soft, SHADE.r, h.x, h.y, 16, 0.75);
        dot(soft, SHADE.b, h.x, h.y, 30, h.big ? 0.5 : 0.22);
      }
      for (const p of city.places) {
        const r = TP.PLACES[p.type].r;
        const c = Math.cos(p.ang);
        const s = Math.sin(p.ang);
        const wild = p.type === 'green' || p.type === 'farm' || p.type === 'lake';
        dot(glow, p.type === 'green' && fairMeshes.has(p.id) ? POOL.fair : POOL.home, p.x + c * r * 0.4, p.y + s * r * 0.4, r * 1.7, p.type === 'green' ? 0.9 : 0.6);
        if (p.type !== 'green') dot(soft, SHADE.r, p.x - c * 5, p.y - s * 5, r * 1.15, 0.55);
        dot(soft, SHADE.b, p.x, p.y, r * 1.5, wild ? 0.2 : 0.95);
      }
      for (const { rect: q, standing } of chunks) if (whole || todo.some((c) => c.rect.x0 <= q.x1 && c.rect.x1 >= q.x0 && c.rect.y0 <= q.y1 && c.rect.y1 >= q.y0)) for (const t of standing) dot(soft, SHADE.g, t.x, t.y, 7.5 * t.s, 0.5);
      for (const P of [glow, soft]) {
        P.g.restore();
        P.t.needsUpdate = true;
      }
      for (const c of todo) c.touched = false;
    }

    // ================================================================ smoke, and things in the air
    const smoke = (() => {
      const g = new THREE.InstancedBufferGeometry();
      const p = new THREE.PlaneGeometry(1, 1);
      g.index = p.index;
      g.attributes.position = p.attributes.position;
      const max = 60 * 6;
      g.setAttribute('o', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4));
      g.setAttribute('k', new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
      g.instanceCount = 0;
      const m = add(g, mat(`attribute vec4 o; attribute float k; uniform float uTime; varying vec2 vP; varying float vA; void main(){ float a=fract(o.w+uTime*.05); vP=position.xy*2.; vA=smoothstep(0.,.12,a)*pow(max(0.,1.-a),1.5); vec3 c=o.xyz+vec3(a*a*16.*k+sin(a*9.+o.x)*1.2,a*17.*sqrt(k),a*5.*k); float s=(1.6+a*8.)*(.6+.55*k); vec4 v=viewMatrix*vec4(c,1.); v.xy+=position.xy*s; gl_Position=projectionMatrix*v; }`, COMMON + `varying vec2 vP; varying float vA; void main(){ float a=smoothstep(1.,.1,length(vP))*.42*vA; gl_FragColor=vec4(vec3(.95,.93,.92)*(uSky*.8+uSunCol*.3),a); }`, { transparent: true, depthWrite: false }), { cast: false, layer: MOVES, order: 8 });
      m.max = max / 6;
      return m;
    })();
    function placeSmoke() {
      const list = [];
      const at = (o, x, y, a, base) => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        list.push([x + o[0] * c - o[2] * s, base + o[1], y + o[0] * s + o[2] * c, o[3] || 1]);
      };
      for (const p of city.places) for (const o of M.place(p.type, p.size).extra.smoke || []) at(o, p.x, p.y, p.ang, hill(p.x, p.y));
      for (const h of city.homes) {
        const o = M.homes[TP.homeStyle(h)].extra.smoke;
        if (o && h.seed % 5 < 2 && list.length < smoke.max) at((h.seed >> 3) % 2 ? [o[0], o[1], -o[2]] : o, h.x, h.y, h.ang, hill(h.x, h.y));
      }
      const g = smoke.geometry;
      const n = Math.min(list.length, smoke.max);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < 6; j++) {
          g.attributes.o.setXYZW(i * 6 + j, list[i][0], list[i][1], list[i][2], (j + (i % 7) / 7) / 6);
          g.attributes.k.setX(i * 6 + j, list[i][3]);
        }
      }
      g.instanceCount = n * 6;
      g.attributes.o.needsUpdate = g.attributes.k.needsUpdate = true;
    }
    // Petals, fireflies, leaves or snow, by season.
    const air = (() => {
      const g = new THREE.BufferGeometry();
      const r = TP.mulberry32(5);
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 4500 }, r), 3));
      const o = new THREE.Points(
        g,
        mat(
          `uniform float uTime, uSeason, uPx; uniform vec4 uAir; varying float vK, vS; void main(){ vec3 p=position; float sp=uSeason>2.5?7.:uSeason>1.5?4.5:uSeason<.5?3.:.6; float y=mod(p.y*90.-uTime*sp*(.7+p.x*.6),90.); vec2 at=uAir.xy+(fract(p.xz-uAir.xy/(uAir.zw*2.))-.5)*uAir.zw*2.; vec3 w=vec3(at.x+sin(uTime*.6+p.z*40.)*5.+(90.-y)*.35,y,at.y+cos(uTime*.5+p.x*40.)*4.); vK=fract(p.x*71.3); vS=fract(p.z*37.7); if(uSeason<2.5&&vS>(uSeason>1.5?.5:uSeason<.5?.45:.28)) w.y=-500.; if(uSeason>.5&&uSeason<1.5) w.y=3.+mod(y*.2,14.); vec4 v=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*v; gl_PointSize=max(1.,uPx/-v.z*(uSeason>2.5?1.5:uSeason>1.5?2.2:1.7)*(.6+vS*.9)); }`,
          COMMON + `uniform float uSeason; varying float vK, vS; void main(){ vec2 p=gl_PointCoord*2.-1.; float a=uTime*(1.+vK*2.)+vK*30.; p=mat2(cos(a),sin(a),-sin(a),cos(a))*p; bool fly=uSeason>.5&&uSeason<1.5; if(uSeason<2.5&&!fly) p.y*=1.9; float d=length(p); if(d>1.) discard; vec3 c=uSeason>2.5?vec3(1.):uSeason>1.5?mix(uLeaf[0],uLeaf[1],vK):uFlower[0]*1.1; c*=uSky+uSunCol*.45; float al=uSeason>2.5?smoothstep(1.,.3,d)*.85:.9; if(fly){ float bl=pow(max(0.,sin(uTime*(1.+vK)+vK*50.)),2.); c=vec3(1.,.8,.3)*3.*uNight; al=smoothstep(1.,0.,d)*bl*uNight; } gl_FragColor=vec4(c,al); }`,
          { uniforms: { uPx: { value: 1 } }, transparent: true, depthWrite: false },
        ),
      );
      o.frustumCulled = false;
      o.renderOrder = 9;
      o.layers.set(MOVES);
      scene.add(o);
      return o;
    })();

    // ================================================================ traffic
    const PAINTS = ['#e8563f', '#f1b434', '#f4ead6', '#3f8f86', '#4f76ad', '#d98a9b', '#8d9f58', '#39424c', '#c8d3d0', '#b7472e', '#f4ead6', '#7fb0bd'].map(lin);
    const LORRY = ['#3f7f78', '#d2563c', '#4f6fa3', '#d99a2f'].map(lin);
    const cars = {};
    for (const k of ['car', 'van', 'hauler', 'freighter']) {
      const max = k === 'car' ? 2600 : 260;
      const g = M.vehicles[k].clone();
      g.setAttribute('iState', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
      g.setAttribute('iBrake', new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2));
      const m = new THREE.InstancedMesh(g, carMat, max);
      m.frustumCulled = false;
      m.layers.set(MOVES);
      scene.add(m);
      cars[k] = m;
    }
    const MAXV = 3000;
    const quad = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const spread = (geo, vs, fs, o, order) => {
      const m = new THREE.InstancedMesh(geo, mat(vs, fs, Object.assign({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }, o)), MAXV);
      m.frustumCulled = false;
      m.renderOrder = order;
      m.layers.set(MOVES);
      scene.add(m);
      return m;
    };
    const EDGE = `uniform vec4 uArea; uniform ivec2 uAreaN; uniform sampler2D uAreas; varying vec2 vU, vP; ${OFFMAP}\n`;
    const under = spread(quad(), `varying vec2 vU, vP; void main(){ vU=uv*2.-1.; vec4 w=instanceMatrix*vec4(position,1.); vP=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }`, EDGE + `void main(){ if(offMap(vP)) discard; float s=smoothstep(1.,.45,length(max(abs(vU)-.35,0.))/.65); gl_FragColor=vec4(vec3(.05,.04,.09),s*.52); }`, {}, 4);
    // The beam's far edge can be sampled just past 1, so its fade must not go negative: some graphics
    // cards then draw a black line across the road in front of every car.
    const beams = spread(quad().translate(0.5, 0, 0), `varying vec2 vU, vP; void main(){ vU=vec2(uv.x,uv.y*2.-1.); vec4 w=instanceMatrix*vec4(position,1.); vP=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }`, EDGE + `uniform float uNight; void main(){ if(offMap(vP)) discard; float a=smoothstep(1.,.0,abs(vU.y)/(.35+vU.x*.65))*pow(max(0.,1.-vU.x),1.6)*smoothstep(0.,.1,vU.x); gl_FragColor=vec4(vec3(1.,.8,.5)*a*uNight*uNight*.62,1.); }`, { blending: THREE.AdditiveBlending }, 5);
    const out = {};
    const KINDS = TP.VEHICLES;
    /** Give a car standing on the land its height and tilt. */
    const onGround = (o) => {
      const c = Math.cos(o.ang) * 3.6;
      const s = Math.sin(o.ang) * 3.6;
      const a = hill(o.x + c, o.y + s);
      const b = hill(o.x - c, o.y - s);
      return Object.assign(o, { h: (a + b) / 2, slope: (a - b) / 7.2, z: 0 });
    };
    function placeCars() {
      const n = { car: 0, van: 0, hauler: 0, freighter: 0 };
      let u = 0;
      let lit = 0;
      const sx0 = U.uSun.value.x * -0.8;
      const sz0 = U.uSun.value.z * -0.8;
      const { park } = city;
      /** o: where it is. brake: 1 lit, 0 not, -1 for a parked car with everything switched off. */
      const draw = (o, kind, len, wid, truck, paint, brake, fade) => {
        const m = cars[kind];
        const i = n[kind];
        if (i >= m.instanceMatrix.count) return;
        if (o.z < -16.5 || (layer === 'ground' && o.z > 3)) return; // deep in a tunnel, or on a hidden bridge
        const c = Math.cos(o.ang);
        const s = Math.sin(o.ang);
        const { x, y: z, slope: sl, h: y } = o;
        const ln = Math.hypot(1, sl);
        m4.set(c / ln, (-c * sl) / ln, -s, x, sl / ln, 1 / ln, 0, y + 0.12, s / ln, (-s * sl) / ln, c, z, 0, 0, 0, 1);
        m.setMatrixAt(i, m4);
        const p = truck ? LORRY[paint % 4] : PAINTS[paint % PAINTS.length];
        m.geometry.attributes.iState.setXYZ(i, p[0], p[1], p[2]);
        m.geometry.attributes.iBrake.setXY(i, brake, fade);
        n[kind]++;
        if (fade < 0.5) return;
        if (u < MAXV) {
          const a = len * 1.22;
          const b = wid * 1.45;
          m4.set(c * a, 0, -s * b, x + sx0, sl * a, 1, 0, y + 0.3, s * a, 0, c * b, z + sz0, 0, 0, 0, 1);
          under.setMatrixAt(u++, m4);
        }
        if (lit < MAXV && brake >= 0) {
          m4.set(c * 30, 0, -s * 17, x + c * len * 0.5, sl * 30, 1, 0, y + sl * len * 0.5 + 0.45, s * 30, 0, c * 17, z + s * len * 0.5, 0, 0, 0, 1);
          beams.setMatrixAt(lit++, m4);
        }
      };
      const wide = (kind) => KINDS[kind].wid;
      for (const v of city.sim.vehicles) {
        park.place(v, out);
        draw(out, v.kind, v.len, v.wid, v.truck, v.truck ? v.id : v.paint != null ? v.paint : v.id, v.v < 1.5 ? 1 : v.acc < -1.2 ? 0.8 : 0, out.fade);
      }
      for (const g of park.ghosts) {
        park.pose(g, city.sim.time - g.t0, out);
        draw(out, g.kind, g.len, g.wid, g.truck, g.truck ? g.id : g.paint != null ? g.paint : g.id, 0.5, out.fade);
      }
      park.eachParked((o, paint) => draw(o, 'car', KINDS.car.len, wide('car'), false, paint, -1, 1));
      // People waiting on a road out of town that doesn't lead anywhere yet.
      for (const e of city.exits)
        if (e.wait)
          city.waiting(e, (at, link, s, i) => {
            if (s > 8) draw(onGround(TP.linkPos(link, s - KINDS.car.len / 2, TP.laneLat(link, 0))), 'car', KINDS.car.len, wide('car'), false, e.id * 7 + i * 5, 1, 1);
          });
      for (const k in cars) {
        cars[k].count = n[k];
        cars[k].instanceMatrix.needsUpdate = true;
        cars[k].geometry.attributes.iState.needsUpdate = true;
        cars[k].geometry.attributes.iBrake.needsUpdate = true;
      }
      under.count = u;
      beams.count = lit;
      under.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = true;
    }
    const LIT = { red: [7, 0.55, 0.25], yellow: [6, 2.6, 0.3], green: [0.5, 5.2, 1.5], off: [0.02, 0.02, 0.02] };
    function lightBulbs() {
      if (!signals.length) return;
      const a = bulbMesh.geometry.attributes.iState;
      signals.forEach((s, i) => {
        let st = 'red';
        for (const way of s.L.next) for (const mv of way.moves) {
          const l = TP.lightState(s.N, mv);
          if (l === 'green') st = 'green';
          else if (l === 'yellow' && st === 'red') st = 'yellow';
        }
        ['red', 'yellow', 'green'].forEach((c, k) => a.setXYZ(i * 3 + k, ...(st === c ? LIT[c] : LIT.off)));
      });
      a.needsUpdate = true;
    }
    function heatQueues(dt) {
      const a = flow.geometry.attributes.q;
      if (!a) return;
      const sl = flow.geometry.attributes.slow;
      const ease = Math.min(1, dt * 1.6);
      const learn = Math.min(1, dt * 0.9);
      const forget = Math.exp(-dt / 25);
      for (const e of flowGeo.links) {
        const { L, base, n, heat, slow } = e;
        if (e.way) {
          // A junction shares the colour of the road leading into it.
          const { heat: hot, slow: was, n: m } = e.from;
          for (let i = 0; i <= n * 2 + 1; i++) {
            a.setX(base + i, hot[m]);
            sl.setX(base + i, was[m]);
          }
          continue;
        }
        // How slow traffic has been on each stretch lately, for the traffic view.
        const top = L.speed * city.sim.env.speed;
        for (let i = 0; i <= n; i++) slow[i] *= forget;
        for (const v of L.vehicles) {
          const w = clamp((0.85 - v.v / (top * v.p.vmul)) / 0.7, 0, 1);
          const i1 = Math.min(n, Math.ceil((v.s / L.L) * n));
          for (let i = Math.max(0, Math.floor(((v.s - v.len - 4) / L.L) * n)); i <= i1; i++) slow[i] += (w - slow[i]) * learn;
        }
        for (let i = 0; i <= n; i++) {
          sl.setX(base + i * 2, slow[i]);
          sl.setX(base + i * 2 + 1, slow[i]);
        }
        let still = 0;
        for (const v of L.vehicles) if (v.v < 3) still++;
        const k = Math.min(1, still / (2.5 * L.n));
        for (let i = 0; i <= n; i++) {
          let want = 0;
          if (still) {
            const s = (L.L * i) / n;
            for (const v of L.vehicles) if (v.v < 5) want = Math.max(want, (1 - v.v / 5) * Math.max(0, 1 - Math.abs(s - v.s + v.len / 2) / 17));
          }
          heat[i] += (want * k - heat[i]) * ease;
          a.setX(base + i * 2, heat[i]);
          a.setX(base + i * 2 + 1, heat[i]);
        }
      }
      a.needsUpdate = true;
      sl.needsUpdate = true;
    }

    // ================================================================ see-through ribbons for tools
    const TINT = { good: [0.04, 0.3, 0.62], bad: [0.75, 0.1, 0.06], hover: [0.95, 0.62, 0.2], tunnel: [0.32, 0.2, 0.62], bridge: [0.1, 0.45, 0.5], move: [0.1, 0.55, 0.2] };
    const strips = new Map();
    /** Show a ribbon along a polyline. o: { pl, half, z(d) above the ground or a fixed height y, tint, through } or null to hide it. */
    function strip(name, o) {
      let m = strips.get(name);
      if (!o) {
        if (m) m.visible = false;
        return;
      }
      if (!m) {
        m = add(
          empty(),
          mat(`attribute vec4 q; varying vec4 vQ; void main(){ vQ=q; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, COMMON + `uniform vec3 uTint; uniform float uSolid; varying vec4 vQ; void main(){ float e=abs(vQ.z); float edge=smoothstep(1.-vQ.x*1.2,1.-vQ.x*.9,e); float mid=smoothstep(.07,.04,e)*step(.45,fract(vQ.y/9.-uTime*.5)); vec3 c=mix(uTint,vec3(1.),max(edge,mid)); gl_FragColor=vec4(c*(1.2+uNight*.4),max(edge*.95,.62+mid*.3)*uSolid); }`, { uniforms: { uTint: { value: V3() }, uSolid: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }),
          { cast: false, layer: MOVES, order: 6 },
        );
        strips.set(name, m);
      }
      const { pl } = o;
      const n = Math.max(2, Math.ceil(pl.len / 6));
      const pos = new Float32Array((n + 1) * 6);
      const att = new Float32Array((n + 1) * 8);
      const idx = [];
      const p = {};
      for (let i = 0; i <= n; i++) {
        const d = (pl.len * i) / n;
        along(pl, d, p);
        const z = o.z ? o.z(d) : 0;
        [-1, 1].forEach((k, j) => {
          const x = p.x - Math.sin(p.ang) * o.half * k;
          const y = p.y + Math.cos(p.ang) * o.half * k;
          pos.set([x, (o.y != null ? o.y : hill(x, y) + z) + 0.5, y], (i * 2 + j) * 3);
          att.set([1.1 / o.half, d, k, 1], (i * 2 + j) * 4);
        });
        if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('q', new THREE.BufferAttribute(att, 4));
      g.setIndex(idx);
      swap(m, g);
      m.material.uniforms.uTint.value.set(...TINT[o.tint || 'good']);
      m.material.uniforms.uSolid.value = o.solid == null ? 1 : o.solid;
      m.material.depthTest = !o.through;
      m.visible = true;
    }
    const circle = (x, y, r) => polyline(Array.from({ length: 41 }, (_, i) => ({ x: x + Math.cos((i / 40) * 6.2832) * r, y: y + Math.sin((i / 40) * 6.2832) * r })));

    // ================================================================ shadows
    const SH = low.on ? 2048 : 4096;
    const shadowRT = keep(new THREE.WebGLRenderTarget(SH, SH, { depthTexture: new THREE.DepthTexture(SH, SH, THREE.UnsignedIntType) }));
    shadowRT.depthTexture.minFilter = shadowRT.depthTexture.magFilter = THREE.NearestFilter;
    U.uShadow.value = shadowRT.depthTexture;
    {
      const az = (SUN.az * Math.PI) / 180;
      const el = (SUN.el * Math.PI) / 180;
      U.uSun.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    }
    const sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 3000);
    const depthMat = keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }));
    // The ground lets the sun into the holes dug in it.
    const dugMat = mat(`varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`, COMMON + `varying vec3 vW; void main(){ if(texture(uRoad,bv(vW)).g<0.) discard; gl_FragColor=vec4(0.); }`, { side: THREE.DoubleSide, colorWrite: false });
    // An endless town can outgrow one shadow map, so there the map follows the camera about.
    const cast = { x: 0, y: 0, hx: 1, hy: 1, whole: true };
    function shadowWindow() {
      const b = city.box();
      const w = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, hx: (b.x1 - b.x0) / 2, hy: (b.y1 - b.y0) / 2, whole: true };
      const { x: HX, y: HY } = TP.FULL;
      if ((w.hx <= HX && w.hy <= HY) || eye.span > (cast.whole ? 1500 : 1800)) return w;
      const hx = Math.min(HX, w.hx);
      const hy = Math.min(HY, w.hy);
      return { x: clamp(eye.x, b.x0 + hx, b.x1 - hx), y: clamp(eye.y, b.y0 + hy, b.y1 - hy), hx, hy, whole: false };
    }
    /** Has the camera moved on from where the shadows were worked out? */
    function shadowLeft() {
      const w = shadowWindow();
      return w.whole !== cast.whole || Math.abs(w.x - cast.x) > 420 || Math.abs(w.y - cast.y) > 320;
    }
    function bakeShadow() {
      Object.assign(cast, shadowWindow());
      const far = Math.hypot(cast.hx, cast.hy) + 150;
      sunCam.position.copy(U.uSun.value).multiplyScalar(far);
      sunCam.position.x += cast.x;
      sunCam.position.z += cast.y;
      sunCam.near = 1;
      sunCam.far = far * 2;
      sunCam.lookAt(cast.x, 0, cast.y);
      sunCam.updateMatrixWorld();
      // Fit the board as tightly as it goes.
      let rx = 0;
      let ry = 0;
      for (const [x, y] of [[1, 1], [1, -1]]) {
        const v = V3(cast.x + x * cast.hx, 0, cast.y + y * cast.hy).applyMatrix4(sunCam.matrixWorldInverse);
        rx = Math.max(rx, Math.abs(v.x));
        ry = Math.max(ry, Math.abs(v.y));
      }
      Object.assign(sunCam, { left: -rx - 10, right: rx + 10, top: ry + 45, bottom: -ry - 25 });
      sunCam.updateProjectionMatrix();
      // The bias and the softness were tuned for a small board.
      U.uShadowK.value.set(clamp(((SH / (rx * 2)) * 960) / 4096, 0.42, 1.6), 2990 / (far * 2));
      U.uShadowM.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);
      const shown = scene.children.map((o) => o.visible);
      const land = new Set(chunks.map((c) => c.ground));
      const clears = renderer.autoClear;
      renderer.autoClear = false;
      U.uShadow.value = null;
      renderer.setRenderTarget(shadowRT);
      renderer.clear();
      for (const dug of [false, true]) {
        scene.children.forEach((o, i) => (o.visible = shown[i] && casters.has(o) && land.has(o) === dug));
        scene.overrideMaterial = dug ? dugMat : depthMat;
        renderer.render(scene, sunCam);
      }
      renderer.autoClear = clears;
      renderer.setRenderTarget(null);
      scene.overrideMaterial = null;
      scene.children.forEach((o, i) => (o.visible = shown[i]));
      U.uShadow.value = shadowRT.depthTexture;
    }

    // ================================================================ camera
    const cam = new THREE.PerspectiveCamera(24, 1, 100, 5000);
    const eye = { x: 0, y: 0, span: 620, yaw: -14, pitch: 40 };
    function aim() {
      const a = canvas.width / canvas.height;
      const pt = (eye.pitch * Math.PI) / 180;
      const yw = (eye.yaw * Math.PI) / 180;
      const D = eye.span / a / 2 / Math.tan((cam.fov * Math.PI) / 360);
      const base = city ? hill(eye.x, eye.y) : 0;
      cam.position.set(eye.x + Math.sin(yw) * Math.cos(pt) * D, base + Math.sin(pt) * D, eye.y + Math.cos(yw) * Math.cos(pt) * D);
      cam.lookAt(eye.x, base, eye.y);
      cam.aspect = a;
      cam.near = Math.max(20, D * 0.35);
      cam.far = D * 2.6 + 2200;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      U.uEye.value.copy(cam.position);
      eye.D = D;
    }
    const pv = V3();
    /** World point to CSS pixels. */
    function project(x, y, z = 0) {
      pv.set(x, hill(x, y) + z, y).project(cam);
      return { x: (pv.x * 0.5 + 0.5) * canvas.clientWidth, y: (-pv.y * 0.5 + 0.5) * canvas.clientHeight, ahead: pv.z < 1 };
    }
    const ray = new THREE.Raycaster();
    /** CSS pixels to a point on the land, or `lift` above it (a number, or a function of the point). */
    function pick(px, py, lift = 0) {
      const up = typeof lift === 'number' ? () => lift : lift;
      ray.setFromCamera(new THREE.Vector2((px / canvas.clientWidth) * 2 - 1, 1 - (py / canvas.clientHeight) * 2), cam);
      const o = ray.ray.origin;
      const d = ray.ray.direction;
      let h = up(eye.x, eye.y);
      let x = 0;
      let y = 0;
      for (let i = 0; i < 5; i++) {
        const k = (h - o.y) / Math.min(d.y, -1e-3);
        x = o.x + d.x * k;
        y = o.z + d.z * k;
        const [u, v] = [clamp(x, board.x0, board.x1), clamp(y, board.y0, board.y1)];
        h = up(u, v) + hill(u, v);
      }
      return { x, y };
    }

    // ================================================================ passes
    const fsq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    fsq.frustumCulled = false;
    const fsScene = new THREE.Scene();
    fsScene.add(fsq);
    const fsCam = new THREE.Camera();
    const pass = (m, rt) => {
      fsq.material = m;
      renderer.setRenderTarget(rt);
      renderer.render(fsScene, fsCam);
    };
    const fsV = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
    const ps = (u, f, o = {}) => keep(new THREE.ShaderMaterial(Object.assign({ uniforms: u, vertexShader: fsV, fragmentShader: f, depthTest: false, depthWrite: false }, o)));
    const tx = () => ({ value: null });
    const blend = ps({ a: tx(), b: tx(), d: tx(), k: { value: 0 } }, `varying vec2 vUv; uniform sampler2D a,b,d; uniform float k; void main(){ gl_FragColor=vec4(mix(texture(a,vUv).rgb,texture(b,vUv).rgb,k),1.); gl_FragDepth=texture(d,vUv).r; }`, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    const down = ps({ t: tx() }, `varying vec2 vUv; uniform sampler2D t; void main(){ vec2 p=1./vec2(textureSize(t,0)); vec3 c=texture(t,vUv).rgb*.25; for(int i=0;i<4;i++){ vec2 o=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.); c+=min(texture(t,vUv+o*p).rgb,vec3(14.))*.1875; } gl_FragColor=vec4(min(c,vec3(14.)),1.); }`);
    const up = ps({ t: tx(), s: tx(), k: { value: 0.6 } }, `varying vec2 vUv; uniform sampler2D t,s; uniform float k; void main(){ vec2 p=1./vec2(textureSize(t,0)); vec3 c=texture(t,vUv).rgb*.25; for(int i=0;i<4;i++){ vec2 o=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.); c+=texture(t,vUv+o*p).rgb*.1875; } gl_FragColor=vec4(mix(texture(s,vUv).rgb,c,k),1.); }`);
    const last = ps(
      { tS: tx(), tD: tx(), tB: tx(), t1: tx(), t2: tx(), inv: { value: new THREE.Matrix4() }, near: { value: 1 }, far: { value: 2 }, D: { value: 1 }, uTime: U.uTime, uNight: U.uNight, uNoise: U.uNoise, uSpan: U.uSpan, haze: { value: V3() }, hazeK: { value: 0.5 }, dof: { value: 1 }, expo: { value: 1 }, dim: { value: 0 }, grey: { value: 0 }, uView: U.uView },
      `varying vec2 vUv; uniform sampler2D tS,tD,tB,t1,t2; uniform mat4 inv; uniform float near,far,D,uTime,uNight,hazeK,dof,expo,dim,grey,uView; uniform vec3 haze; uniform vec4 uSpan;
      ${NOISE}
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){
        vec2 uv=vUv; vec4 cs=texture(tS,uv); vec3 c=cs.rgb; float d=texture(tD,uv).r; float z=near*far/(far-d*(far-near));
        vec4 wp=inv*vec4(uv*2.-1.,d*2.-1.,1.); wp/=wp.w;
        if(dof>0.){ float b=abs(vUv.y-.47); float k=smoothstep(.16,.52,b)*dof; c=mix(c,texture(t1,uv).rgb,smoothstep(0.,.4,k)); c=mix(c,texture(t2,uv).rgb,smoothstep(.4,1.,k)*.8); }
        float drift=fbm(wp.xz*.006+uTime*vec2(.02,.008));
        float away=smoothstep(.9,1.6,z/D), lowly=exp(-max(wp.y,0.)*.05), edge=smoothstep(.72,1.12,length((wp.xz-uSpan.xy)/uSpan.zw));
        float h=clamp(hazeK*(away*(.5+.55*drift)+lowly*smoothstep(.42,.75,drift)*.24+edge*.18),0.,.8);
        c=mix(c,haze,h);
        float r=smoothstep(1.25,.0,distance(vUv*vec2(1.25,1.),vec2(.0,1.16))); c+=haze*r*r*.3*(1.-uNight*.8);
        vec3 b=texture(tB,uv).rgb; c=mix(c,b,.2); c+=b*.2*(.35+.55*uNight);
        c=aces(c*expo*.92); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.08-grey); c=mix(c,vec3(1.,.95,.88)*(.2+l*.62),uView*.94*smoothstep(.1,.9,cs.a)); c=pow(max(c,0.),vec3(1./2.2))*(1.-dim);
        c*=1.-.36*smoothstep(.46,.9,length((vUv-.5)*vec2(1.,.85)));
        c+=(hash(vUv*vec2(1920.,1080.)+fract(uTime))-.5)*.012;
        gl_FragColor=vec4(c,1.);
      }`,
    );
    let rt = null;
    let noon = null;
    let midnight = null;
    let chainD = [];
    let chainU = [];
    const HF = { type: THREE.HalfFloatType };
    const size = { w: 0, h: 0, k: 1 };
    function drop() {
      for (const t of [rt, noon, midnight, ...chainD, ...chainU]) {
        if (!t) continue;
        if (t.depthTexture) t.depthTexture.dispose();
        t.dispose();
      }
      rt = noon = midnight = null;
    }
    const target = (w, h, samples) => new THREE.WebGLRenderTarget(w, h, { ...HF, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    /** k: resolution relative to CSS pixels. */
    function resize(k = size.k) {
      const w = Math.max(16, Math.round(canvas.clientWidth * k));
      const h = Math.max(16, Math.round(canvas.clientHeight * k));
      if (w === size.w && h === size.h && rt) return;
      drop();
      Object.assign(size, { w, h, k });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      rt = target(w, h, low.on ? 0 : 4);
      chainD = [];
      chainU = [];
      for (let i = 1; i <= (low.on ? 5 : 6); i++) {
        const o = { ...HF, depthBuffer: false };
        chainD.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), o));
        chainU.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), o));
      }
      stale = true;
    }

    // ================================================================ season and time of day
    const colour = (v, hex, k = 1) => {
      const c = lin(hex);
      return v.set(c[0] * k, c[1] * k, c[2] * k);
    };
    const t3 = V3();
    const lerp = (v, a, b, t, ka = 1, kb = 1) => colour(v, a, ka).lerp(colour(t3, b, kb), t);
    const mood = { night: 0, key: '' };
    function light(night) {
      const A = DAYLIGHT;
      const B = MOONLIGHT;
      const w = 1 - 0.2 * U.uSnow.value;
      const n = night;
      lerp(U.uSunCol.value, A.sun[0], B.sun[0], n, A.sun[1] * w, B.sun[1] * w);
      lerp(U.uSky.value, A.sky[0], B.sky[0], n, A.sky[1] * w, B.sky[1] * w);
      lerp(U.uGround.value, A.ground[0], B.ground[0], n, A.ground[1], B.ground[1]);
      U.uNight.value = A.night + (B.night - A.night) * n;
      const f = last.uniforms;
      lerp(f.haze.value, A.haze[0], B.haze[0], n, A.haze[1], B.haze[1]);
      f.hazeK.value = A.haze[2] + (B.haze[2] - A.haze[2]) * n;
      f.expo.value = A.expo + (B.expo - A.expo) * n;
      for (const i of [0, 1]) lerp(table.material.uniforms.uBack.value[i], A.back[i], B.back[i], n);
    }
    /** How dark it is at this point of the day (0 noon to 1 night). */
    const darkness = (ph) => clamp(1 - ss(0.0, 0.13, ph) + ss(0.8, 0.97, ph), 0, 1);
    function setSeason() {
      const c = city.clock();
      // The first tenth of a season fades over from the one before.
      const t = city.time < TP.DAY ? 1 : Math.round(ss(0, 0.12, c.phase) * 8) / 8;
      const snow = Math.round((city.snow || 0) * 8) / 8;
      const key = `${c.season},${t},${snow}`;
      if (key === mood.key) return;
      mood.key = key;
      const B = PAL[c.season];
      const A = PAL[(c.season + 3) % 4];
      const into = (list, k) => list.forEach((v, i) => lerp(v, A[k][i], B[k][i], t));
      into(U.uG.value, 'g');
      into(U.uLeaf.value, 'leaf');
      into(U.uWater.value, 'water');
      into(U.uFlower.value, 'flower');
      lerp(U.uPine.value, A.pine, B.pine, t);
      lerp(U.uCrop.value, A.crop, B.crop, t);
      U.uSnow.value = snow;
      U.uSeason.value = c.season;
      stale = true;
    }

    // ================================================================ keeping up with the town
    const dirty = { roads: true, homes: true, places: true, shade: true, all: true };
    let layer = 'all'; // 'all', 'ground' (bridges hidden) or 'below' (tunnels show through)
    let stale = true; // the kept pictures no longer match
    let lastFix = -9;
    let growing = null; // the board stretching, or a new area coming up
    function setCity(c) {
      city = c;
      setLand();
      for (const list of [placeMeshes, fairMeshes, wheelMeshes, signs]) {
        for (const m of list.values()) {
          scene.remove(m);
          casters.delete(m);
        }
        list.clear();
      }
      for (const h of c.homes) h.shown = -9;
      strips.forEach((m) => (m.visible = false));
      clearChunks();
      growing = null;
      const all = { x0: -FULL.x, y0: -FULL.y, x1: FULL.x, y1: FULL.y };
      setBoard(c.endless ? c.land.box : all, true);
      if (c.endless) c.land.areas.forEach(addArea);
      else addChunk(c.areas()[0], all, c.seed, 1);
      paintFields();
      setSpan();
      seenRoads = new Map();
      seenNodes = new Map();
      seenHomes = new Map();
      mood.key = '';
      Object.assign(dirty, { roads: true, homes: true, places: true, shade: true, trees: true });
      stale = true;
      lastFix = -9;
    }
    function setLand() {
      const L = city.land;
      const d = new Uint16Array(L.gw * L.gh * 2);
      for (let i = 0; i < L.wat.length; i++) {
        d[i * 2] = half(L.wat[i]);
        d[i * 2 + 1] = half(L.hil[i]);
      }
      if (U.uLand.value) U.uLand.value.dispose();
      const t = new THREE.DataTexture(d, L.gw, L.gh, THREE.RGFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      U.uLand.value = t;
      U.uLandAt.value.set(L.ox, L.oy, L.C, 0);
    }
    /** An endless town's areas each get their own land and trees. */
    const addArea = (a) => addChunk(a, a, (city.seed + a.i * 7919 + a.j * 104729) | 0, (TP.AREA.x * TP.AREA.y) / (FULL.x * FULL.y * 4));
    /** Tell the shaders where there's land and where there isn't. */
    function setSpan() {
      const list = chunks.map((c) => c.rect);
      const x0 = Math.min(...list.map((q) => q.x0));
      const y0 = Math.min(...list.map((q) => q.y0));
      const x1 = Math.max(...list.map((q) => q.x1));
      const y1 = Math.max(...list.map((q) => q.y1));
      const w = list[0].x1 - list[0].x0;
      const h = list[0].y1 - list[0].y0;
      U.uArea.value.set(x0, y0, w, h);
      U.uAreaN.value = [Math.round((x1 - x0) / w), Math.round((y1 - y0) / h)];
      areaTex.image.data.fill(0);
      for (const c of chunks) areaTex.image.data[Math.round((c.rect.y0 - y0) / h) * 5 + Math.round((c.rect.x0 - x0) / w)] = c.lift ? 128 : 255;
      areaTex.needsUpdate = true;
      U.uSpan.value.set((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2);
    }
    /** Draw the board as big as the town now is, a little at a time. Returns whether it's still changing. */
    function keepGrowing(dt) {
      if (city.endless) {
        if (city.land.areas.length > chunks.length) {
          setLand();
          setBoard(city.land.box);
          for (const a of city.land.areas.slice(chunks.length)) {
            liftChunk(addArea(a), pictures ? 0 : -95);
            drawKerbs(a.x0 - 40, a.y0 - 40, a.x1 + 40, a.y1 + 40);
          }
          paintFields();
          setSpan();
          growing = { t: pictures ? 1 : 0 };
        }
        if (!growing) return false;
        growing.t = Math.min(1, growing.t + dt / 2.4);
        const y = growing.t < 1 ? -95 * Math.pow(1 - growing.t, 2.2) - 0.01 : 0;
        for (const c of chunks) if (c.lift) liftChunk(c, y);
        stale = true;
        if (growing.t < 1) return true;
        growing = null;
        setSpan();
        chunks.forEach((c) => {
          swap(c.sides, sidesOf(c.rect)); // no more walls where there's now land
          c.sides.geometry.boundingSphere = c.ground.geometry.boundingSphere;
        });
        touchAll();
        dirty.roads = dirty.shade = dirty.trees = true;
        return false;
      }
      const c = chunks[0];
      const { x, y } = city.bounds;
      if (c.rect.x1 === x && c.rect.y1 === y && !growing) return false;
      if (!growing) growing = { from: { x: c.rect.x1, y: c.rect.y1 }, t: 0 };
      growing.t = Math.min(1, growing.t + dt / 2.2);
      const k = ss(0, 1, growing.t);
      const at = growing.t < 1 ? { x: Math.round((growing.from.x + (x - growing.from.x) * k) / 5) * 5, y: Math.round((growing.from.y + (y - growing.from.y) * k) / 5) * 5 } : { x, y };
      if (growing.t >= 1) growing = null;
      c.rect = { x0: -at.x, y0: -at.y, x1: at.x, y1: at.y };
      shapeChunk(c);
      setSpan();
      touchAll();
      dirty.shade = dirty.trees = stale = true;
      return !!growing;
    }
    let seenHomes = new Map();
    /** Only the parts where a home or a workplace has come or gone need new trees and shade. */
    function touchBuildings() {
      const now = new Map();
      for (const h of city.homes) now.set('h' + h.id + ':' + Math.round(h.x) + ':' + Math.round(h.y), h);
      for (const p of city.places) now.set('p' + p.id + ':' + p.size + ':' + fairMeshes.has(p.id), p);
      for (const [k, q] of now) if (!seenHomes.has(k)) touch(q.x - 60, q.y - 60, q.x + 60, q.y + 60);
      for (const [k, q] of seenHomes) if (!now.has(k)) touch(q.x - 60, q.y - 60, q.x + 60, q.y + 60);
      seenHomes = now;
    }
    let seenRoads = new Map();
    let seenNodes = new Map();
    /** Work out which part of the map a road change touched, and redraw only that. */
    function kerbsForChange() {
      let box = null;
      const grow = (x, y, r) => {
        if (!box) box = [x - r, y - r, x + r, y + r];
        else box = [Math.min(box[0], x - r), Math.min(box[1], y - r), Math.max(box[2], x + r), Math.max(box[3], y + r)];
      };
      const boxRoad = (e) => e.pts.forEach((p) => grow(p.x, p.y, e.reach));
      const roads = new Map();
      for (const R of city.sim.net.roads.values()) {
        const S = R.S;
        const key = [S.c1.x, S.c1.y, S.c2.x, S.c2.y, R.pl.pts[0].x, R.pl.pts[0].y, R.len, S.f, S.r, S.lv, R.la, R.lb, ...(R.flat ? [] : [0.2, 0.4, 0.6, 0.8].map((t) => R.z(R.len * t).toFixed(1))), S.pa || 0, S.pb || 0, S.mw || 0, S.ha || 0, S.hb || 0, R.trimA.toFixed(1), R.trimB.toFixed(1)].join();
        roads.set(R.id, { key, pts: R.pl.pts, reach: R.half + LW + FAR });
      }
      const nodes = new Map();
      for (const N of city.sim.net.nodes.values()) nodes.set(N.id, { key: [N.x, N.y, N.type, N.ringLanes, N.lv, N.R.toFixed(1)].join(), pts: [N], reach: 80 });
      for (const [was, now] of [[seenRoads, roads], [seenNodes, nodes]]) {
        for (const [id, e] of was) if (!now.has(id) || now.get(id).key !== e.key) boxRoad(e);
        for (const [id, e] of now) if (!was.has(id) || was.get(id).key !== e.key) boxRoad(e);
      }
      seenRoads = roads;
      seenNodes = nodes;
      if (box) {
        drawKerbs(...box);
        touch(...box);
      }
    }
    /** An inn's jetty goes away if a road is built across it. */
    function clearJetties() {
      for (const [key, m] of placeMeshes) {
        if (!key.endsWith(':jetty')) continue;
        const a = -m.rotation.y;
        let ok = true;
        for (let d = -4; d < 46 && ok; d += 5) {
          const x = m.position.x + Math.cos(a) * d;
          const y = m.position.z + Math.sin(a) * d;
          ok = kerbAt(x, y) > 5 && overAt(x, y) > 3;
        }
        m.visible = ok;
      }
    }
    function catchUp(now, still, rising) {
      const jetties = dirty.roads || dirty.places;
      if (dirty.roads && !(rising && city.endless)) {
        dirty.roads = false;
        kerbsForChange();
        buildRoads();
        placeSigns();
        dirty.trees = dirty.shade = stale = true;
      }
      if (dirty.places) {
        dirty.places = false;
        placePlaces();
        dirty.trees = dirty.shade = stale = true;
      }
      if (jetties) clearJetties();
      if (dirty.homes) {
        // While homes are springing up, keep moving them; in picture mode they just appear.
        dirty.homes = placeHomes(still ? null : now);
        dirty.trees = dirty.shade = stale = true;
      }
      if (dirty.shade && now - lastFix > (still ? 1.1 : 0.35)) {
        dirty.shade = false;
        lastFix = now;
        if (dirty.trees) {
          touchBuildings();
          placeTrees();
          placePads();
        }
        dirty.trees = false;
        placeSmoke();
        paintLight();
        bakeShadow();
        stale = true;
      } else if (city.endless && shadowLeft()) {
        bakeShadow();
        stale = true;
      }
    }

    // ================================================================ a frame
    const watch = { x: 0, y: 0, span: 0, yaw: 0, pitch: 0, since: 0, moved: 9 };
    let clock = 0;
    let made = -9;
    let pictures = !!opts.pictures; // keep still pictures (slow computers)
    const stats = { pictures: 0, frames: 0 };
    function frame(dt) {
      clock += dt;
      U.uTime.value += dt;
      const rising = keepGrowing(dt);
      setSeason();
      catchUp(clock, pictures, rising);
      upload();
      heatQueues(dt);
      placeCars();
      lightBulbs();
      for (const m of wheelMeshes.values()) m.rotation.z = U.uTime.value * 0.1;
      let moving = false;
      for (const k of ['x', 'y', 'span', 'yaw', 'pitch']) {
        if (Math.abs(watch[k] - eye[k]) > 1e-3) moving = true;
        watch[k] = eye[k];
      }
      watch.moved = moving ? 0 : watch.moved + dt;
      aim();
      last.uniforms.dof.value = low.on || U.uView.value ? 0 : 0.85 * (1 - ss(46, 66, eye.pitch));
      mood.night = 0.92 * darkness(city.clock().phase);
      air.material.uniforms.uPx.value = size.h * 2.4;
      const S = U.uSpan.value;
      U.uAir.value.set(...(city.endless ? [eye.x, eye.y, Math.min(S.z, 1150), Math.min(S.w, 850)] : [S.x, S.y, S.z, S.w]));
      if (pictures && watch.moved > 0.14) {
        // A change of resolution throws the pictures away, so then there's no waiting.
        if (!noon || (stale && (clock - made > 0.9 || watch.moved < 0.4))) takePictures();
        blend.uniforms.a.value = noon.texture;
        blend.uniforms.b.value = midnight.texture;
        blend.uniforms.d.value = noon.depthTexture;
        blend.uniforms.k.value = mood.night;
        light(mood.night);
        pass(blend, rt);
        cam.layers.set(MOVES);
        renderer.render(scene, cam);
      } else {
        stale = true;
        light(mood.night);
        cam.layers.enableAll();
        renderer.setRenderTarget(rt);
        renderer.clear();
        renderer.render(scene, cam);
      }
      let src = rt.texture;
      for (const q of chainD) {
        down.uniforms.t.value = src;
        pass(down, q);
        src = q.texture;
      }
      for (let i = chainD.length - 2; i >= 0; i--) {
        up.uniforms.t.value = i === chainD.length - 2 ? chainD[i + 1].texture : chainU[i + 1].texture;
        up.uniforms.s.value = chainD[i].texture;
        up.uniforms.k.value = i ? 0.62 : 0.55;
        pass(up, chainU[i]);
      }
      const f = last.uniforms;
      f.tS.value = rt.texture;
      f.tD.value = rt.depthTexture;
      f.tB.value = chainU[0].texture;
      f.t1.value = chainD[0].texture;
      f.t2.value = chainD[1].texture;
      f.inv.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
      f.near.value = cam.near;
      f.far.value = cam.far;
      f.D.value = eye.D;
      pass(last, null);
      stats.frames++;
    }
    function takePictures() {
      if (!noon) {
        noon = target(size.w, size.h, low.on ? 0 : 4);
        midnight = target(size.w, size.h, low.on ? 0 : 4);
      }
      cam.layers.set(STILL);
      for (const [t, n] of [[noon, 0], [midnight, 1]]) {
        light(n);
        renderer.setRenderTarget(t);
        renderer.clear();
        renderer.render(scene, cam);
      }
      stale = false;
      made = clock;
      stats.pictures++;
    }

    return {
      canvas, eye, frame, resize, setCity, strip, circle, project, pick, hill, stats, renderer, uniforms: U,
      /** Tell the view what changed: 'roads', 'homes' or 'places'. */
      changed(what) {
        dirty[what] = true;
      },
      fresh(home) {
        home.shown = clock;
        dirty.homes = true;
      },
      get layer() {
        return layer;
      },
      set layer(to) {
        layer = to;
        aloft.visible = aloftMarks.visible = to !== 'ground';
        flow.material.depthTest = to !== 'below';
        last.uniforms.grey.value = to === 'below' ? 0.55 : 0;
        last.uniforms.dim.value = to === 'below' ? 0.2 : 0;
        U.uView.value = to === 'flow' ? 1 : 0;
        if (to === 'flow') flow.material.depthTest = false; // tunnels show through too
        dirty.shade = stale = true;
      },
      get pictures() {
        return pictures;
      },
      set pictures(on) {
        pictures = on;
        stale = true;
      },
      get moving() {
        return watch.moved < 0.14;
      },
      get scale() {
        return size.k;
      },
      dispose() {
        drop();
        if (U.uLand.value) U.uLand.value.dispose();
        if (roadTex) roadTex.dispose();
        scene.traverse((o) => {
          if (o.geometry && !Object.values(M.vehicles).includes(o.geometry)) o.geometry.dispose();
          if (o.isInstancedMesh) o.dispose();
        });
        for (const o of trash) o.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      },
    }; // prettier-ignore
  };
})(window.WorkGames);
