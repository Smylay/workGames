// The realistic looks: the game's own stage, camera and a recorded drive, drawn with real materials and real light.
//   const show = makeReal(THREE, canvas, hud);  await show.ready;  show.dress('film');  show.seek(545);  show.draw();  show.step();
//
// A look (looks.js) changes the hour, the weather, the lens, the paint on the car and the display. The world stays the same:
//   sun, sunC          where the sun is and how strong        lamps, wet, rain, snowing     0 to 1
//   sky                GLSL: vec3 airlight(vec3 d), and the clouds' cover, height and colour
//   air [density, height in metres, base]                     bloom, rays, grade (GLSL), livery (paints the car), dust
(() => {
  const { player, coordinates, clamp, SLOT } = window.BASE;
  const { COMMON, VARY } = window.GLSL2;
  const LOOKS = (window.LOOKS2 = window.LOOKS2 || {});
  const picture = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const bytes = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };

  window.makeReal = (THREE, canvas, hud) => {
    const { Rally } = window;
    const stage = Rally.makeStage(Rally.STAGES.mixed);
    const view = Rally.makeView(THREE, canvas);
    view.calm = true;
    view.show(stage);
    const { scene, eye, renderer } = view;
    const paint = renderer.render.bind(renderer);
    renderer.shadowMap.enabled = false;
    const car = player(Rally).at(0);
    const { frames } = window.DRIVE;
    const [world, shell] = scene.children.filter((o) => o.isGroup);
    for (const o of scene.children) if (!o.isGroup && (o.isMesh || o.isPoints)) o.visible = false;
    const land = [], posts = [], gates = [];
    for (const o of [...world.children]) {
      if (o.isInstancedMesh && (o.geometry.attributes.position.count > 24 || o.geometry.attributes.position.count === 0)) world.remove(o); // the blockout's cones
      else if (o.isInstancedMesh) posts.push(o);
      else if (o.isGroup) gates.push(o);
      else land.push(o);
    }
    for (const o of land) coordinates(THREE, stage, o);
    const near = frames.filter((_, i) => i % 30 === 0);
    const reach = (x, z) => { let d = 1e9; for (const q of near) d = Math.min(d, Math.hypot(q[0] - x, q[2] - z)); return d; };
    const dice = Rally.dice(11);
    const coldAt = (x, z) => { const c = clamp(Math.round((x - stage.minX) / stage.grid), 0, stage.gw - 1), r = clamp(Math.round((z - stage.minZ) / stage.grid), 0, stage.gh - 1); return stage.styles[stage.owner[r * stage.gw + c]].verge === 'drift' ? 1 : 0; };
    const awayAt = (x, z) => { const c = clamp(Math.round((x - stage.minX) / stage.grid), 0, stage.gw - 1), r = clamp(Math.round((z - stage.minZ) / stage.grid), 0, stage.gh - 1); return stage.away[r * stage.gw + c]; };
    const heightAt = (x, z) => stage.shapeAt(stage.nearest(x, z), x, z);

    const U = {};
    const uni = (name, value) => (U[name] = { value });
    for (const n of ['uTime', 'uBrake', 'uSpeed', 'uLamps', 'uWet', 'uSnowing', 'uAir', 'uAirG', 'uAirD']) uni(n, 0);
    uni('uAirH', 50); uni('uForce', -1); uni('uRain', 0);
    for (const n of ['uSun', 'uSunC', 'uCar', 'uF', 'uR', 'uUp', 'uGroundC', 'uDust']) uni(n, new THREE.Vector3(0, 1, 0));
    uni('uRes', new THREE.Vector2(1, 1)); uni('uSH', Array.from({ length: 9 }, () => new THREE.Vector3()));
    for (const n of ['uShN', 'uShF', 'uPano', 'uLivery', 'uTreeC', 'uTreeS', 'uBrushC', 'uBrushS', 'uSmoke', 'uGA', 'uGB']) uni(n, null);
    uni('uShNM', new THREE.Matrix4()); uni('uShFM', new THREE.Matrix4());
    const make = (vertexShader, fragmentShader, more = {}) => new THREE.ShaderMaterial({ vertexShader: COMMON + VARY + vertexShader, fragmentShader: '#define FRAG\n' + COMMON + VARY + fragmentShader, uniforms: { ...U, ...(more.uniforms || {}) }, ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== 'uniforms')) });

    // ---------------------------------------------------------------- one full picture
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene(), quadEye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    quadScene.add(quad);
    const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target || null); paint(quadScene, quadEye); };
    const FLAT_V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
    const flat = (f, uniforms = {}) => new THREE.ShaderMaterial({ vertexShader: FLAT_V, fragmentShader: `#define FRAG\n${COMMON} varying vec2 vUv; ${f}`, uniforms: { ...U, ...uniforms }, depthTest: false, depthWrite: false });
    const half = (w, h, more = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...more });

    // ---------------------------------------------------------------- the sky, baked once for each look
    const sky = half(2048, 1024, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
    const small = new THREE.WebGLRenderTarget(64, 32, { type: THREE.FloatType, depthBuffer: false });
    U.uPano.value = sky.texture;
    const SKY = `
      uniform vec4 uCloud; uniform vec3 uCloudC, uCloudD, uHaze; uniform float uRidge;
      float dens(vec2 p){ return smoothstep(1.-uCloud.x,1.-uCloud.x+uCloud.y,fbm6(p)+.12*(vnoise(p*.35)-.5)); }
      vec3 heaven(vec3 d){ vec3 c=airlight(d); vec3 s=normalize(uSun);
        if(d.y>.004&&uCloud.x>0.){ vec2 p=d.xz/(d.y+.09)*uCloud.z+vec2(3.7,uCloud.w); float a=dens(p); vec2 to=s.xz*.10*uCloud.z; float th=0.; for(int i=1;i<6;i++) th+=dens(p+to*float(i)*.55); th/=5.;
          float light=exp(-th*2.6)*(.55+.45*a); vec3 k=mix(uCloudD,uCloudC,light)+uSunC*.030*pow(max(dot(d,s),0.),24.)*exp(-a*2.4)*exp(-th*1.5); c=mix(c,k,a*smoothstep(.004,.10,d.y)*(.96)); }
        return c; }
      // hills far off, in rows, with trees along their tops
      vec3 far(vec3 c,vec3 d){ float a=atan(d.z,d.x); for(int i=0;i<4;i++){ float k=float(i); float h=(.115-.022*k)*uRidge*(.30+.95*fbm(vec2(a*(1.7+k*.75)+k*7.3,k*3.1)))-.012; float t=(.0022+.0016*k)*(vnoise(vec2(a*(520.-k*70.),k))*.7+vnoise(vec2(a*(1300.-k*200.),k+4.))*.5);
          float e=d.y; float w=fwidth(e)*.8+1e-5; float m=1.-smoothstep(h+t-w,h+t+w,e); vec3 q=mix(vec3(.020,.030,.017)+.012*vnoise(vec2(a*300.,e*900.)),vec3(.34,.38,.44),uSnowing*.35)*(skyFrom0()+uSunC*.10*max(0.,uSun.y+.2)); c=mix(c,mix(q,uHaze,exp(-(k*.62+.28)*uRidgeA)),m); } return mix(c,uHaze*.86,smoothstep(.085,.01,d.y)*.92); }
      void main(){ float p=(vUv.x-.5)*2.*PI,t=vUv.y*PI; vec3 d=vec3(cos(p)*sin(t),cos(t),sin(p)*sin(t)); vec3 c=heaven(normalize(vec3(d.x,max(d.y,.0),d.z))); if(d.y<.2) c=far(c,d); if(d.y<0.){ c=mix(c,uGroundC,smoothstep(0.,-.06,d.y)); } gl_FragColor=vec4(min(max(c,0.),vec3(60.)),1.); }`;
    const shrink = flat('uniform sampler2D tIn; void main(){ gl_FragColor=vec4(textureLod(tIn,vUv,5.).rgb,1.); }', { tIn: { value: sky.texture } });
    function bakeSky(look) {
      const V = (a) => ({ value: new THREE.Vector3(...a) });
      U.uGroundC.value.set(...look.floorC);
      const m = flat(`uniform float uRidgeA; ${look.sky}\nvec3 skyFrom0(){ return airlight(vec3(0.,1.,0.))*.9; }\n${SKY}`, { uCloud: { value: new THREE.Vector4(...look.cloud) }, uCloudC: V(look.cloudC), uCloudD: V(look.cloudD), uHaze: V(look.haze), uRidge: { value: look.ridge ?? 1 }, uRidgeA: { value: look.ridgeAir ?? 1 } });
      pass(m, sky);
      pass(shrink, small);
      const px = new Float32Array(64 * 32 * 4);
      renderer.readRenderTargetPixels(small, 0, 0, 64, 32, px);
      const sh = Array.from({ length: 9 }, () => [0, 0, 0]);
      const K = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274], A = [1, 2 / 3, 2 / 3, 2 / 3, 0.25, 0.25, 0.25, 0.25, 0.25]; // already divided by pi
      for (let j = 0; j < 32; j++) for (let i = 0; i < 64; i++) {
        const t = ((j + 0.5) / 32) * Math.PI, p = ((i + 0.5) / 64 - 0.5) * 2 * Math.PI, w = Math.sin(t) * (Math.PI / 32) * (2 * Math.PI / 64);
        const x = Math.cos(p) * Math.sin(t), y = Math.cos(t), z = Math.sin(p) * Math.sin(t);
        const Y = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
        for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k][c] += px[(j * 64 + i) * 4 + c] * Y[k] * K[k] * K[k] * w * A[k];
      }
      sh.forEach((v, k) => U.uSH.value[k].set(...v));
      m.dispose();
    }

    // ---------------------------------------------------------------- the land
    const GROUND_V = `uniform float uForce; attribute vec4 aRoad, aA, aB; varying vec4 vRoad, vA, vB;
      void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; vRoad=aRoad; vA=aA; vB=aB; if(uForce>=0.){ vA=vec4(equal(vec4(0.,1.,2.,3.),vec4(uForce))); vB=vec4(equal(vec4(4.,5.,6.,99.),vec4(uForce))); vB.w=uForce>4.5?1.:0.; } vec4 e=viewMatrix*w; vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const GROUND_F = `varying vec4 vRoad, vA, vB; uniform sampler2DArray uGA, uGB; uniform vec3 uDust;
      // one kind of ground: colour and height, slope and wetness, laid over the others by weight and height
      struct Mix { vec3 c; float h; vec2 n; float w; float r; };
      void lay(inout Mix m,float k,float w,vec2 u,float rough,float bump){ if(w<.004) return; vec4 a=texture(uGA,vec3(u,k)); vec4 a2=texture(uGA,vec3(u.yx*.31+.37,k)); vec3 c=a.rgb*a.rgb; float l=lum(a2.rgb*a2.rgb)/max(lum(textureLod(uGA,vec3(u,k),9.).rgb*textureLod(uGA,vec3(u,k),9.).rgb),.01); c*=mix(1.,l,.45);
        vec2 b=(texture(uGB,vec3(u,k)).rg*2.-1.)*bump; float q=w*mix(1.,.15+1.7*a.a,smoothstep(0.,.25,w)*smoothstep(1.,.75,w)); m.c+=c*q; m.h+=a.a*q; m.n+=b*q; m.r+=rough*q; m.w+=q; }
      void main(){
        float d=vRoad.x,s=vRoad.y,hw=max(vRoad.z,.1),ad=abs(d); vec3 N=normalize(vN),V=normalize(cameraPosition-vP); vec2 u=vP.xz*.5; float cold=vB.w;
        float n1=vnoise(vP.xz*1.7),n2=vnoise(vP.xz*.23+9.),n3=fbm(vP.xz*.055+3.);
        float edge=smoothstep(-.45,.55,ad-hw+(n1-.5)*.9+(n2-.5)*.5);
        float track=exp(-pow((ad-.80-(n2-.5)*.18)/.34,2.)); // where the wheels of others have run
        float loose=sat((1.-track)*(.55+.9*n1)-.12);
        Mix m; m.c=vec3(0.); m.h=0.; m.n=vec2(0.); m.w=0.; m.r=0.; float road=1.-edge;
        float hard=vA.z,grav=vA.w; float wetTar=vA.y;
        lay(m,0.,road*(vA.x+wetTar),u,.80,.9);
        lay(m,1.,road*(hard*(1.-.55*loose)+grav*track*.75),u,.92,1.);
        lay(m,2.,road*(hard*.55*loose+grav*(1.-track*.75))+edge*(1.-smoothstep(.2,1.5,ad-hw))*(1.-cold)*(hard+grav+vB.x*.4)*.8,u,.93,1.15);
        lay(m,3.,road*vB.x,u,.62,1.35);
        { Mix k; k.c=vec3(0.); k.h=0.; k.n=vec2(0.); k.w=0.; k.r=0.; lay(k,4.,road*vB.y,u,.72,1.2); m.c+=k.c*.72; m.h+=k.h; m.n+=k.n; m.w+=k.w; m.r+=k.r; }
        lay(m,5.,road*vB.z,u*.6,.16,.6);
        float dry=smoothstep(.42,.66,n3+.18*(n1-.5)); float verge=edge*smoothstep(-.2,1.2,ad-hw+(n1-.5));
        lay(m,6.,verge*(1.-dry)*.999+edge*.02,u*.8,.95,1.); lay(m,7.,verge*dry,u*.9,.95,1.);
        m.c/=m.w; m.h/=m.w; m.n/=m.w; m.r/=m.w;
        vec3 c=m.c; float r=m.r; float big=.80+.40*n3+.14*(n2-.5); c*=mix(1.,big,.9);
        c*=mix(vec3(1.),mix(vec3(.86,.83,.80),vec3(1.10,1.07,1.0),loose),road*(hard+grav)*.65);
        // snow lies on the land, thinner on steep and high grass
        float lie=edge*cold*smoothstep(.10,.55,m.h*.25+.62+(n1-.5)*.30+(n2-.5)*.4-(1.-N.y)*1.2); if(lie>.01){ vec4 sn=texture(uGA,vec3(u*.7,4.)); vec2 sb=texture(uGB,vec3(u*.7,4.)).rg*2.-1.; c=mix(c,sn.rgb*sn.rgb*.74,lie); m.n=mix(m.n,sb*1.4,lie); r=mix(r,.8,lie); }
        float white=max(lie,road*(vB.y));
        // water: darkens what drinks it, then stands in the low places and in the tracks
        float wet=max(uWet*(1.-white)*(1.-road*vB.z),max(wetTar*road,vB.x*road*.45)); float pool=smoothstep(.62,.40,m.h*.7+(n2-.5)*.95-track*.36*road+.06)*wet*road*smoothstep(.25,.75,wet); 
        c*=mix(1.,mix(.50,.27,road),wet*(1.-.5*vB.z)); r=mix(r,r*.42,wet*(.4+.6*road)); r=mix(r,.03,pool); vec2 b=m.n*(1.-pool*.96)*mix(1.,.8,wet);
        if(uRain>0.&&pool>.02){ for(int i=0;i<2;i++){ vec2 g=vP.xz*(5.+float(i)*2.7)+float(i)*4.; vec2 id=floor(g),q=fract(g)-.5; float t=fract(uTime*1.1+hash2(id+float(i)*7.)); float e=length(q-(vec2(hash2(id+3.),hash2(id+8.))-.5)*.4); float w=sin((e-t*.5)*48.)*smoothstep(.08,.0,abs(e-t*.5))*(1.-t); b+=normalize(q+1e-4)*w*.35*uRain*pool; } }
        float fade=1.-smoothstep(60.,170.,vZ); N=normalize(N+vec3(b.x,0.,b.y)*(.55+.75*fade));
        float open=mix(.62+.38*smoothstep(.0,.55,m.h),1.,pool); 
        // the dark under the car
        vec3 q=vP-uCar; vec2 k=vec2(dot(q,uF),dot(q,uR)); float under=smoothstep(2.35,1.25,abs(k.x+.03))*smoothstep(1.15,.45,abs(k.y)); open*=1.-.88*under*smoothstep(1.6,.4,abs(dot(q,uUp)));
        float sh=shadowAt(vP+normalize(vN)*.04); vec3 f0=vec3(mix(.03,.02,wet)); if(vB.z*road>.3) f0=vec3(.03);
        vec3 o=lit(vP,N,V,c,r,f0,open,sh,white*.12);
        if(white>.3){ float sp=hash2(floor(vP.xz*140.)); o+=uSunC*sh*step(.9965,sp)*pow(sat(hash2(floor(vP.xz*140.)+5.)+dot(reflect(-V,N),uSun)*.5),24.)*.35*smoothstep(30.,4.,vZ)*white; }
        gl_FragColor=vec4(air(o,vP),1.); }`;
    const ground = make(GROUND_V, `uniform float uRain; ${GROUND_F}`);
    for (const o of land) o.material = ground;

    // ---------------------------------------------------------------- the car
    const meshOf = (a) => {
      const g = new THREE.BufferGeometry(), p = bytes(a.p, Int16Array), s = bytes(a.s, Int8Array);
      const P = Float32Array.from(p, (v) => v / 8000), S = Float32Array.from(s, (v) => v / 127);
      const m = bytes(a.m, Uint8Array), o = bytes(a.o, Uint8Array), K = new Float32Array(a.n * 2);
      for (let i = 0; i < a.n; i++) { K[i * 2] = m[i]; K[i * 2 + 1] = o[i] / 255; }
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(S, 3)); g.setAttribute('aK', new THREE.BufferAttribute(K, 2)); g.setIndex(new THREE.BufferAttribute(bytes(a.i, Uint16Array), 1));
      return g;
    };
    const CAR_V = `attribute vec2 aK; varying vec3 vO, vOn; varying float vPart, vOpen; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=mat3(modelMatrix)*normal; vO=position; vOn=normal; vPart=aK.x; vOpen=aK.y; vec4 e=viewMatrix*w; vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const CAR_F = `varying vec3 vO, vOn; varying float vPart, vOpen; uniform sampler2D uLivery; uniform vec3 uRimC, uDirt; uniform float uMud, uWheel;
      vec3 skin(vec3 p,vec3 n){ vec2 u; float S=480.; if(n.y>.60||(p.y>1.36&&n.y>.3)) u=vec2((p.x+2.05)*S,1392.+(p.z+.95)*S); else if(abs(n.x)>abs(n.z)*1.25) u=n.x>0.?vec2((.95-p.z)*S,2304.+(1.55-p.y)*S):vec2(912.+(p.z+.95)*S,2304.+(1.55-p.y)*S); else u=n.z>0.?vec2((p.x+2.05)*S,(1.55-p.y)*S):vec2((2.15-p.x)*S,696.+(1.55-p.y)*S); vec3 c=texture2D(uLivery,u/vec2(2048.,3072.)).rgb; return c*c; }
      void main(){ float k=floor(vPart+.5); vec3 N=normalize(vN),V=normalize(cameraPosition-vP); if(!gl_FrontFacing) N=-N; vec3 n=normalize(vOn); vec3 c=vec3(.02); float r=.5,m=0.,dirt=1.; vec3 f0=vec3(.04),glow=vec3(0.); float coat=0.;
        if(k<.5){ c=skin(vO,n); r=.34; coat=1.; }
        else if(k<2.5){ c=vec3(.018); r=.55; }
        else if(k<3.5||k>13.5){ float f=length(fract(vO.zy*vec2(k>13.5?22.:34.,k>13.5?22.:16.))-.5); c=vec3(.42)*(.55+.45*f); f0=vec3(.45); r=.12; coat=1.; dirt=.35; glow=vec3(1.,.90,.72)*uLamps*(k>13.5?9.:7.)*(.35+.65*smoothstep(.62,.2,f)); }
        else if(k<4.5){ float y=vO.y; c=y>.765?vec3(.50,.20,.02):vec3(.42,.012,.010); c*=.85+.2*step(.5,fract(vO.z*40.)); r=.10; coat=1.; dirt=.6; glow=(y>.765?vec3(0.):vec3(1.,.035,.012)*(uLamps*.9+uBrake*9.)); }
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
        float y=uWheel>.5?.18:vO.y; float g=fbm(vO.xz*vec2(3.1,5.)+vO.yy*vec2(4.7,2.3)),g2=vnoise(vO.xy*38.+vO.zz*31.); float fan=0.; if(uWheel<.5) fan=smoothstep(.75,.0,length((vO.xy-vec2(-1.75,.42))*vec2(.9,1.1)))*.65+smoothstep(.85,.0,length((vO.xy-vec2(.62,.38))*vec2(.8,1.2)))*.55+smoothstep(-1.55,-1.98,vO.x)*.45;
        float M=sat((smoothstep(.98,.18,y)*.72+fan+(g-.5)*.85+(g2-.5)*.38-.42)*1.7)*uMud*dirt; M=max(M,uMud*dirt*.16*smoothstep(.35,.8,g)); M=min(M,.93);
        c=mix(c,uDirt*(.75+.5*g2),M); r=mix(r,.9,M); coat*=1.-M; f0=mix(f0,vec3(.03),M); m*=1.-M; glow*=1.-M*.6;
        if(uWet>0.){ float bead=smoothstep(.62,.9,vnoise(vO.xz*90.+vO.y*70.)); c*=mix(1.,.72,uWet*(1.-coat)); r=mix(r,r*.55,uWet); }
        float open=vOpen*(uWheel>.5?.62:1.); float sh=shadowAt(vP+N*.02); vec3 a=c*(1.-m); vec3 F=mix(f0,c,m); vec3 o=lit(vP,N,V,a,r,F,open,sh,0.);
        if(coat>.01){ // the lacquer: a sharp mirror over the paint, with the wood beside the road in it
          vec3 R=reflect(-V,N); float nv=max(dot(N,V),0.); float fr=.04+.96*pow(1.-nv,5.); float a2=atan(R.z,R.x); float woods=.10+.16*vnoise(vec2(a2*9.+vP.x*.05,1.))+.05*vnoise(vec2(a2*40.,7.)); vec3 e=pano(normalize(vec3(R.x,abs(R.y)+.01,R.z)),2.2); e=mix(uGroundC*.9,e,smoothstep(-.03,.03,R.y)); e=mix(uGroundC*vec3(.32,.36,.28),e,smoothstep(woods-.03,woods+.03,R.y)+step(R.y,-.02)); 
          vec3 H=normalize(uSun+V); float nh=max(dot(N,H),0.); o=o*(1.-fr*coat)+coat*(e*fr*mix(.25,1.,open)+uSunC*sh*.6*fr*pow(nh,900.)*60.*step(0.,dot(N,uSun))); }
        gl_FragColor=vec4(air(o+glow,vP),0.); }`;
    const carU = { uRimC: { value: new THREE.Vector3() }, uDirt: { value: new THREE.Vector3() }, uMud: { value: 1 }, uWheel: { value: 0 } };
    const bodyM = make(CAR_V, CAR_F, { uniforms: carU, side: THREE.DoubleSide });
    const wheelM = make(CAR_V, CAR_F, { uniforms: { ...carU, uWheel: { value: 1 } }, side: THREE.DoubleSide });
    const glassM = make(CAR_V, `varying vec3 vO, vOn; varying float vPart, vOpen; uniform float uMud; uniform vec3 uDirt; uniform float uRain;
      void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vP); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); float fr=.05+.95*pow(1.-max(dot(N,V),0.),5.); float a2=atan(R.z,R.x); float woods=.12+.20*vnoise(vec2(a2*7.+vP.x*.05,1.))+.06*vnoise(vec2(a2*30.,7.)); vec3 e=pano(normalize(vec3(R.x,abs(R.y)+.01,R.z)),1.5); e=mix(uGroundC*vec3(.3,.34,.27),e,smoothstep(woods-.03,woods+.03,R.y));
        vec3 H=normalize(uSun+V); float sh=shadowAt(vP+N*.03); vec3 o=e*fr+uSunC*sh*fr*pow(max(dot(N,H),0.),900.)*50.; float g=fbm(vO.yz*6.+vO.x); float wipe=vO.x>.0?smoothstep(.50,.56,length((vO.zy-vec2(-.18,.84))*vec2(.85,1.25)))*smoothstep(.40,.46,length((vO.zy-vec2(.36,.84))*vec2(.85,1.25))):1.;
        float M=sat((smoothstep(1.35,.85,vO.y)*.35+(g-.42)*1.1+(vO.x<-1.3?.38:0.))*.75)*uMud*wipe; vec3 L=uDirt*(skyFrom(N)+uSunC*sh*max(dot(N,uSun),0.)/PI); float a=mix(.42,1.,fr); o=mix(o,L,M*.75); a=mix(a,1.,M*.75); gl_FragColor=vec4(air(o,vP),a); }`, { uniforms: { uMud: carU.uMud, uDirt: carU.uDirt }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide, depthWrite: false });
    const body = new THREE.Mesh(meshOf(window.ART2.car.body), bodyM), glass = new THREE.Mesh(meshOf(window.ART2.car.glass), glassM);
    body.position.y = glass.position.y = -Rally.SPEC.cg;
    glass.renderOrder = 3;
    const hubs = shell.children.filter((o) => o.isGroup);
    for (const o of shell.children) if (!o.isGroup) o.visible = false;
    shell.add(body, glass);
    const wheelGeo = meshOf(window.ART2.car.wheel);
    const wheels = hubs.map((h, i) => {
      h.children[0].children.forEach((c) => (c.visible = false));
      const m = new THREE.Mesh(wheelGeo, wheelM);
      if (car.wheels[i].bz > 0) { m.rotation.y = Math.PI; } // the face of the wheel looks to the left as it was made
      h.children[0].add(m);
      return m;
    });
    const liveryC = document.createElement('canvas');
    liveryC.width = 2048; liveryC.height = 3072;
    const liveryT = new THREE.CanvasTexture(liveryC);
    Object.assign(liveryT, { flipY: false, anisotropy: 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    U.uLivery.value = liveryT;

    // ---------------------------------------------------------------- trees: flat pictures that turn to the eye, lit by their slopes
    const TREE_V = `attribute vec4 aT; attribute vec4 aW; varying vec2 vUv; varying vec4 vW; varying vec3 vRt; varying vec3 vRoot; uniform vec3 uEyeR; uniform float uDark;
      void main(){ vec3 rt=normalize(vec3(uEyeR.x,0.,uEyeR.z)); vRt=rt; vW=aW; vRoot=aT.xyz; float s=aT.w/12.; float bend=pow(position.y,2.)*.12*sin(uTime*1.3+aW.y*40.)*s; vec3 p=aT.xyz+rt*((position.x)*6.2*s*(aW.z>.5?1.:-1.)+bend)+vec3(0.,position.y*12.4*s,0.); vP=p; vN=vec3(0.,1.,0.); vUv=vec2((aW.x+position.x+.5)/5.,1.-position.y); vec4 e=viewMatrix*vec4(p,1.); vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const TREE_F = `varying vec2 vUv; varying vec4 vW; varying vec3 vRt, vRoot; uniform sampler2D uTreeC, uTreeS; uniform float uDark;
      void main(){ vec4 t=texture2D(uTreeC,vUv); float lod=max(0.,log2(max(length(dFdx(vUv*vec2(2560.,1024.))),length(dFdy(vUv*vec2(2560.,1024.))))));
        float cut=mix(.42,.20,sat(lod/4.)); if(uDark>.5){ if(t.a<cut) discard; gl_FragColor=vec4(1.); return; } float al=sat((t.a-cut)/max(fwidth(t.a),.06)+.5); if(al<.05) discard;
        vec3 s=texture2D(uTreeS,vUv).rgb; vec2 q=(s.rg*2.-1.); if(vW.z<.5) q.x=-q.x; vec3 to=normalize(vec3(cameraPosition.x-vRoot.x,0.,cameraPosition.z-vRoot.z)); vec3 N=normalize(vRt*q.x+vec3(0.,1.,0.)*q.y+to*sqrt(max(.05,1.-dot(q,q)))); vec3 V=normalize(cameraPosition-vP);
        vec3 c=t.rgb*t.rgb*(.72+.56*vW.y); if(vW.x>3.5) c=mix(vec3(lum(c)),c,.78)*.80; c*=mix(vec3(1.),vec3(1.12,.98,.70),step(.7,fract(vW.y*7.3))*.6); float open=mix(.26,1.,s.b*s.b)*(.55+.45*smoothstep(0.,.35,1.-vUv.y));
        float sn=vW.w*smoothstep(.34,.72,q.y*.80+(fbm(vUv*vec2(900.,420.)+vW.y*30.)-.5)*.50+(s.b-.5)*.70+.06)*(.45+.55*fract(vW.y*3.1)); c=mix(c,vec3(.80,.84,.89),sn*.85); 
        float sh=shadowAt(vP+uSun*2.6+to*.6); sh*=mix(1.,smoothstep(-.35,.45,dot(N,uSun)),.6)*mix(.25,1.,s.b); vec3 o=lit(vP,N,V,c,.85,vec3(.025),open,sh,(1.-sn)*.55*smoothstep(.2,.8,s.b)); gl_FragColor=vec4(air(o,vP),al); }`;
    const treeGeo = new THREE.InstancedBufferGeometry();
    treeGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); treeGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const eyeR = { value: new THREE.Vector3(1, 0, 0) };
    const treeM = make(TREE_V, TREE_F, { uniforms: { uEyeR: eyeR, uDark: { value: 0 } }, side: THREE.DoubleSide, alphaToCoverage: true });
    const treeDark = make(TREE_V, TREE_F, { uniforms: { uEyeR: { value: new THREE.Vector3() }, uDark: { value: 1 } }, side: THREE.DoubleSide });
    const woods = [];
    for (const t of stage.trees) { const d = reach(t.x, t.z); if (d < 330) woods.push({ x: t.x, y: t.y - 0.12, z: t.z, h: t.h * 1.08, d }); }
    const own = woods.length;
    // more forest behind the game's own trees, which stand too thin to look like one
    for (let i = 0; i < 60000 && woods.length < own + 5200; i++) {
      const q = near[Math.floor(dice() * near.length)], x = q[0] + (dice() - 0.5) * 520, z = q[2] + (dice() - 0.5) * 520;
      if (x < stage.minX + 8 || z < stage.minZ + 8 || x > stage.minX + (stage.gw - 2) * stage.grid || z > stage.minZ + (stage.gh - 2) * stage.grid) continue;
      const a = awayAt(x, z), cold = coldAt(x, z);
      const want = Rally.noise(x / 46, z / 46) * 0.5 + 0.5 + (a - 20) / 60 - cold * 0.12;
      if (a < 13 || a > 190 || dice() > want * 1.25) continue;
      woods.push({ x, y: heightAt(x, z) - 0.15, z, h: 8 + dice() * 7.5, d: reach(x, z) });
    }
    const kindOf = (x, z, cold) => { const v = Rally.noise(x / 30 + 9, z / 30) * 0.5 + 0.5, r = dice(); return r < 0.13 + (v > 0.68 ? 0.4 : 0) && !cold ? 4 : r > 0.86 ? 3 : Math.floor(dice() * 3); };
    for (const t of woods) { t.cold = coldAt(t.x, t.z); t.kind = kindOf(t.x, t.z, t.cold); t.seed = dice(); t.flip = dice() < 0.5 ? 0 : 1; }
    const tA = new THREE.InstancedBufferAttribute(new Float32Array(woods.length * 4), 4), tB = new THREE.InstancedBufferAttribute(new Float32Array(woods.length * 4), 4);
    treeGeo.setAttribute('aT', tA); treeGeo.setAttribute('aW', tB);
    const trees = new THREE.Mesh(treeGeo, treeM);
    trees.frustumCulled = false;
    scene.add(trees);
    function sortTrees(x, z, fx, fz) { // nearest first, so that hidden ones cost little; the ones behind are left out
      const list = [];
      for (const t of woods) { const dx = t.x - x, dz = t.z - z, f = dx * fx + dz * fz, d = Math.hypot(dx, dz); if (d < 420) { t.o = d; list.push(t); } }
      list.sort((a, b) => a.o - b.o);
      list.forEach((t, i) => { tA.array.set([t.x, t.y, t.z, t.h], i * 4); tB.array.set([t.kind, t.seed, t.flip, t.cold], i * 4); });
      treeGeo.instanceCount = list.length;
      tA.needsUpdate = tB.needsUpdate = true;
    }

    // ---------------------------------------------------------------- grass and scrub beside the road, stones on it
    const BRUSH_V = `attribute vec4 aT, aW; varying vec2 vUv; varying vec4 vW; uniform vec3 uEyeR;
      void main(){ vec3 rt=normalize(vec3(uEyeR.x,0.,uEyeR.z)); float a=aW.y*6.28; rt=normalize(rt+.55*vec3(cos(a),0.,sin(a))); float far=length(aT.xyz-cameraPosition); float s=aT.w*(1.-smoothstep(62.,95.,far)); float bend=position.y*position.y*.06*sin(uTime*2.1+aT.x*.7+aT.z*.5); vec3 p=aT.xyz+rt*(position.x*s*1.15+bend)+vec3(0.,position.y*s,0.); vP=p; vN=vec3(0.,1.,0.); vW=aW; vUv=vec2((aW.x+(aW.z>.5?position.x:-position.x)*.98+.5)/4.,1.-position.y); vec4 e=viewMatrix*vec4(p,1.); vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const BRUSH_F = `varying vec2 vUv; varying vec4 vW; uniform sampler2D uBrushC, uBrushS;
      void main(){ vec4 t=texture2D(uBrushC,vUv); float lod=max(0.,log2(max(length(dFdx(vUv*vec2(2048.,512.))),length(dFdy(vUv*vec2(2048.,512.)))))); float al=sat((t.a-mix(.32,.60,sat(lod/4.)))/max(fwidth(t.a),.08)+.5); if(al<.05) discard; vec3 s=texture2D(uBrushS,vUv).rgb; float up=1.-vUv.y; vec3 c=t.rgb*t.rgb*(.50+.36*vW.y); c=mix(vec3(lum(c)),c,vW.x>.5&&vW.x<1.5?.70:.88); c*=mix(vec3(1.),vec3(1.10,.96,.82),step(.6,fract(vW.y*9.1))); vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vec3(0.,1.,0.)+V*.35); float sn=vW.w*smoothstep(.25,.6,up+(vnoise(vUv*vec2(160.,40.))-.5)*.5)*.0+vW.w*.35*smoothstep(.3,0.,up); c=mix(c,vec3(.8,.85,.9),sn);
        float open=mix(.30,1.,smoothstep(0.,.45,up)); float sh=shadowAt(vP+vec3(0.,.12,0.)); vec3 o=lit(vP,N,V,c,.85,vec3(.02),open,sh*mix(.40,1.,smoothstep(0.,.4,up)),.55*smoothstep(.1,.6,up)); gl_FragColor=vec4(air(o,vP),al); }`;
    const brushM = make(BRUSH_V, BRUSH_F, { uniforms: { uEyeR: eyeR }, side: THREE.DoubleSide, alphaToCoverage: true });
    const STONE_V = `attribute vec4 aT, aW; varying vec4 vW; void main(){ float a=aW.y*6.28; mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a)); vec3 q=position*vec3(1.,.72,1.25); q.xz=r*q.xz; vec3 n=normal; n.xz=r*n.xz; vP=aT.xyz+q*aT.w; vN=n; vW=aW; vec4 e=viewMatrix*vec4(vP,1.); vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const STONE_F = `varying vec4 vW; void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vP); float n=fbm(vP.xz*14.+vP.y*11.); N=normalize(N+(vec3(vnoise(vP.xy*9.),vnoise(vP.yz*9.+4.),vnoise(vP.zx*9.+8.))-.5)*.9); vec3 c=mix(vec3(.17,.155,.14),vec3(.33,.29,.24),fract(vW.y*5.7))*(.6+.8*n); float moss=vW.x*smoothstep(.35,.75,N.y+(n-.5)*.9); c=mix(c,vec3(.07,.09,.03),moss*.75); c=mix(c,vec3(.84,.88,.92),vW.w*smoothstep(.25,.6,N.y+(n-.5)*.5)); c*=mix(1.,.5,uWet); vec3 o=lit(vP,N,V,c,mix(.9,.35,uWet),vec3(.03),.55+.45*N.y,shadowAt(vP+N*.03),0.); gl_FragColor=vec4(air(o,vP),1.); }`;
    const stoneM = make(STONE_V, STONE_F);
    const plots = [];
    const scatter = (geo, mat, list, size) => { // in squares, so that what is out of sight is not drawn
      const map = new Map();
      for (const q of list) { const k = `${Math.floor(q[0] / size)},${Math.floor(q[2] / size)}`; if (!map.has(k)) map.set(k, []); map.get(k).push(q); }
      for (const l of map.values()) {
        const g = new THREE.InstancedBufferGeometry();
        for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]);
        g.setIndex(geo.index);
        g.setAttribute('aT', new THREE.InstancedBufferAttribute(Float32Array.from(l.flatMap((q) => q.slice(0, 4))), 4)); g.setAttribute('aW', new THREE.InstancedBufferAttribute(Float32Array.from(l.flatMap((q) => q.slice(4, 8))), 4));
        g.instanceCount = l.length;
        const b = new THREE.Box3(); for (const q of l) b.expandByPoint(new THREE.Vector3(q[0], q[1], q[2])); g.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 1.5;
        const m = new THREE.Mesh(g, mat); scene.add(m); plots.push(m);
      }
    };
    const plant = [], stones = [];
    const s0 = stage.locate(frames[0][0], frames[0][2]).s - 25, s1 = stage.locate(frames[frames.length - 1][0], frames[frames.length - 1][2]).s + 100;
    const spot = (s, d) => { const p = stage.at(s); return [p.x + Math.sin(p.heading) * d, p.z + Math.cos(p.heading) * d]; };
    const styleAt = (s) => stage.styles[clamp(Math.round(s), 0, stage.n - 1)];
    for (let i = 0; i < 46000; i++) {
      const s = s0 + dice() * (s1 - s0), hw = stage.at(s).half, side = dice() < 0.5 ? -1 : 1, out = Math.pow(dice(), 1.7) * 19, cold = styleAt(s).verge === 'drift' ? 1 : 0;
      if (cold && dice() < 0.86) continue;
      const d = side * (hw + 0.55 + out), [x, z] = spot(s, d), v = Rally.noise(x / 7, z / 7) * 0.5 + 0.5, w = Rally.noise(x / 2.1 + 40, z / 2.1) * 0.5 + 0.5;
      if (w * 0.7 + v * 0.5 < 0.40 + (out < 0.8 ? 0.22 : 0)) continue;
      const kind = cold ? 1 : dice() < 0.10 + (v > 0.62 ? 0.30 : 0) ? 3 : v < 0.44 ? 1 : dice() < 0.16 ? 1 : 0;
      plant.push([x, heightAt(x, z) - 0.05, z, (kind === 3 ? 0.62 : kind === 1 ? 0.60 : 0.46) * (0.55 + dice() * 0.85) * (out < 1.2 ? 0.7 : 1), kind, dice(), dice() < 0.5 ? 0 : 1, cold]);
    }
    for (let i = 0; i < 26000; i++) {
      const s = s0 + dice() * (s1 - s0), q = styleAt(s), hw = stage.at(s).half;
      if (q.surface !== 'gravel' && q.surface !== 'hardpack') continue;
      const d = (dice() - 0.5) * 2 * (hw + 1.0), t = Math.exp(-(((Math.abs(d) - 0.8) / 0.36) ** 2));
      if (dice() < t * 0.93 || (q.surface === 'hardpack' && dice() < 0.6)) continue;
      const [x, z] = spot(s, d), r = 0.010 + 0.030 * Math.pow(dice(), 3.2);
      stones.push([x, heightAt(x, z) + r * 0.25, z, r, 0, dice(), 0, 0]);
    }
    for (let i = 0; i < 900; i++) { // boulders on the verge
      const s = s0 + dice() * (s1 - s0), hw = stage.at(s).half, d = (dice() < 0.5 ? -1 : 1) * (hw + 1.4 + dice() * dice() * 22), [x, z] = spot(s, d), r = 0.07 + 0.42 * Math.pow(dice(), 4);
      stones.push([x, heightAt(x, z) + r * 0.15, z, r, 1, dice(), 0, styleAt(s).verge === 'drift' ? 1 : 0]);
    }
    const rock = (detail) => { // a ball with its corners knocked about; points that meet are shared, so it has no cracks
      const g0 = new THREE.IcosahedronGeometry(1, detail), p = g0.attributes.position, key = {}, pos = [], idx = [];
      for (let i = 0; i < p.count; i++) {
        const v = [p.getX(i), p.getY(i), p.getZ(i)], k = v.map((c) => Math.round(c * 1000)).join();
        if (key[k] === undefined) { key[k] = pos.length / 3; const f = 1 + 0.20 * Rally.noise(v[0] * 1.3 + 5, v[1] * 1.3 + v[2] * 0.9) + 0.09 * Rally.noise(v[0] * 3.1 + v[1] * 2, v[2] * 3.1); pos.push(...v.map((c) => c * f)); }
        idx.push(key[k]);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
    };
    scatter({ attributes: { position: treeGeo.attributes.position }, index: treeGeo.index }, brushM, plant, 26);
    scatter(rock(0), stoneM, stones.filter((q) => q[3] < 0.025), 26);
    scatter(rock(1), stoneM, stones.filter((q) => q[3] >= 0.025 && !q[4]), 26);
    scatter(rock(2), stoneM, stones.filter((q) => q[4]), 26);

    // ---------------------------------------------------------------- posts and gates
    const POST_V = `uniform float uKind; varying vec3 vO; void main(){ vec4 p=vec4(position,1.); vec3 n=normal;
      #ifdef USE_INSTANCING
        p=instanceMatrix*p; n=normalize(mat3(instanceMatrix)*n);
      #endif
      vec4 w=modelMatrix*p; vP=w.xyz; vN=normalize(mat3(modelMatrix)*n); vO=position; vec4 e=viewMatrix*w; vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const POST_F = `uniform float uKind; varying vec3 vO; void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vP); vec3 c=vec3(.62,.60,.56); if(uKind<.5) c=vO.y>.72&&vO.y<.88?vec3(.65):vec3(.62,.13,.025); else if(uKind<1.5) c=vO.y>.78&&vO.y<.92?vec3(.45,.03,.02):vec3(.60,.59,.56); else if(uKind<2.5) c=vec3(.55,.09,.02); c*=.7+.4*fbm(vP.xz*9.+vP.y*4.); c=mix(c,vec3(.17,.125,.08),smoothstep(.45,.0,vO.y+fbm(vP.xy*7.)*.3)*.6*step(uKind,1.5)); vec3 o=lit(vP,N,V,c,.55,vec3(.04),.9,shadowAt(vP+N*.04),0.); gl_FragColor=vec4(air(o,vP),1.); }`;
    posts.forEach((o, i) => (o.material = make(POST_V, POST_F, { uniforms: { uKind: { value: i } } })));
    for (const g of gates) g.children.forEach((m, i) => (m.material = make(POST_V, POST_F, { uniforms: { uKind: { value: i === 2 ? 2 : 3 } } })));

    // ---------------------------------------------------------------- tyre tracks
    const MARKS = 4400, mGeo = new THREE.BufferGeometry(), mPos = new Float32Array(MARKS * 12), mA = new Float32Array(MARKS * 16), mK = new Float32Array(MARKS * 4), mIdx = new Uint32Array(MARKS * 6);
    for (let q = 0; q < MARKS; q++) mIdx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3)); mGeo.setAttribute('aM', new THREE.BufferAttribute(mA, 4)); mGeo.setAttribute('aK', new THREE.BufferAttribute(mK, 1)); mGeo.setIndex(new THREE.BufferAttribute(mIdx, 1));
    const KEEP = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const markM = make(`attribute vec4 aM; attribute float aK; varying vec4 vM; varying float vK; void main(){ vM=aM; vK=aK; vP=position; vN=vec3(0.,1.,0.); vec4 e=viewMatrix*vec4(position,1.); e.xyz*=.9988; vZ=-e.z; gl_Position=projectionMatrix*e; }`,
      `varying vec4 vM; varying float vK; uniform vec3 uDirt; void main(){ float x=vM.x,s=vM.y,k=vM.z; bool snow=vK>4.5&&vK<5.5; float e=abs(x); float n=vnoise(vP.xz*21.),n2=vnoise(vP.xz*6.); float tread=smoothstep(.25,.6,abs(fract(s*13.+step(0.,x)*.5)-.5)*2.); float a=(1.-smoothstep(.62,.98,e+(n-.5)*.35))*k*(.55+.45*n2); vec3 c; float open=1.; float r=.9;
        if(vK<1.5){ c=vec3(.008); a*=.75; } else if(snow){ c=mix(vec3(.55,.60,.68),vec3(.40,.37,.34),n2*.5); c*=.80+.2*tread; open=.75; a*=.85; r=.5; } else if(vK>5.5&&vK<6.5){ c=vec3(.75,.82,.86); a*=.5; } else { c=uDirt*(.50+.18*tread); open=.7; a*=.62; }
        c*=mix(1.,.6,uWet*(snow?0.:1.)); r=mix(r,.25,uWet); vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vec3((n-.5)*.35,1.,(vnoise(vP.zx*21.+5.)-.5)*.35)); vec3 o=lit(vP,N,V,c,r,vec3(.03),open,shadowAt(vP+vec3(0.,.05,0.)),0.); gl_FragColor=vec4(air(o,vP),a*(1.-smoothstep(60.,130.,vZ))); }`,
      { uniforms: { uDirt: carU.uDirt }, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...KEEP });
    const marks = new THREE.Mesh(mGeo, markM);
    marks.frustumCulled = false; marks.renderOrder = 1;
    scene.add(marks);
    let mNext = 0;
    const mLast = [null, null, null, null];
    const ROLL = { tarmac: [0, 1], wet: [0.1, 0.7], hardpack: [0.35, 0.9], gravel: [0.55, 1], mud: [0.85, 1], snow: [0.8, 1], ice: [0.2, 0.6], grass: [0.45, 0.8], drift: [0.9, 1] };
    function mark(t) {
      for (const w of car.wheels) {
        const l = mLast[w.i];
        if (!w.down) { mLast[w.i] = null; continue; }
        const id = w.g.surface.a.id, [roll, slip] = ROLL[id];
        const a = Math.max(roll, slip * clamp((w.rub - 0.8) / 4)) * clamp(w.load / 2600, 0.3, 1), now = { x: w.px, y: w.py + 0.025, z: w.pz, a, along: l ? l.along : 0 };
        if (!l) { mLast[w.i] = { ...now, ax: 0, az: 0 }; continue; }
        const dx = now.x - l.x, dz = now.z - l.z, d = Math.hypot(dx, dz);
        if (d < 0.22) continue;
        const wide = 0.115 + 0.05 * clamp(w.rub / 8), nx = (-dz / d) * wide, nz = (dx / d) * wide;
        now.along = l.along + d;
        if (d < 4) {
          const q = mNext++ % MARKS;
          mPos.set([l.x + (l.ax || nx), l.y, l.z + (l.az || nz), l.x - (l.ax || nx), l.y, l.z - (l.az || nz), now.x + nx, now.y, now.z + nz, now.x - nx, now.y, now.z - nz], q * 12);
          mA.set([1, l.along, l.a, t, -1, l.along, l.a, t, 1, now.along, a, t, -1, now.along, a, t], q * 16);
          mK.fill(id === 'drift' ? 5 : id === 'grass' ? 7 : SLOT[id], q * 4, q * 4 + 4);
        }
        mLast[w.i] = { ...now, ax: nx, az: nz };
      }
    }

    // ---------------------------------------------------------------- dust, snow, spray and stones
    const smoke = half(1024, 1024, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    pass(flat(`float puff(vec2 p,float k){ float r=length(p); float n=fbm6(p*1.7+k*13.),m=fbm(p*4.3+k*7.+n*2.); return smoothstep(1.,.12,r+(n-.5)*.95+(m-.5)*.42)*smoothstep(1.,.80,r); }
      void main(){ vec2 g=vUv*4.; float k=floor(g.x)+floor(g.y)*4.; vec2 p=fract(g)*2.-1.; float a=puff(p,k),e=.05; vec2 s=vec2(puff(p-vec2(e,0.),k)-puff(p+vec2(e,0.),k),puff(p-vec2(0.,e),k)-puff(p+vec2(0.,e),k)); gl_FragColor=vec4(sat(.5+s.x*1.6),sat(.5+s.y*1.6),0.,a); }`), smoke);
    U.uSmoke.value = smoke.texture;
    const MAX = 2600, puffs = [];
    let luck = Rally.dice(3), kick = 1;
    const owed = [0, 0, 0, 0];
    function blow(dt) {
      for (const w of car.wheels) {
        const main = w.g.surface.a, id = main.id;
        let spray = main.spray;
        if (!w.down || !spray) continue;
        if (spray === 'dust' && U.uWet.value > 0.4) spray = 'water';
        const work = clamp((car.speed - 5) / 26) * 0.6 + clamp((w.rub - 1.2) / 8);
        owed[w.i] += dt * work * 46 * clamp(w.load / 3000, 0.2, 1.3);
        while (owed[w.i] >= 1) {
          owed[w.i]--;
          const j = () => luck() - 0.5, back = clamp(w.spin * 0.32 - w.vx, -4, 14), { f, r } = car;
          const vx = car.vx * 0.30 - f[0] * back * 0.32 + r[0] * j() * 1.8, vz = car.vz * 0.30 - f[2] * back * 0.32 + r[2] * j() * 1.8;
          const x = w.px - f[0] * 0.25 + j() * 0.25, z = w.pz - f[2] * 0.25 + j() * 0.25, cold = spray === 'snow' ? 1 : 0, water = spray === 'water' ? 1 : 0;
          if (spray !== 'mud') puffs.push({ x, y: w.py + 0.15, z, g: w.py, vx, vy: 0.5 + luck() * (cold ? 1.6 : 1.1), vz, age: 0, life: (cold ? 1.5 : water ? 0.9 : 3.2) * (0.7 + luck() * 0.7), size: 0.28 + luck() * 0.35, grow: cold ? 1.7 : water ? 1.4 : 2.9, fall: cold ? 0.9 : water ? 1.6 : -0.08, a: (0.22 + work * 0.5) * (water ? 0.7 : 1), seed: luck(), kind: cold ? 1 : water ? 2 : 0 });
          for (let q = 0; q < 3; q++) if (luck() < work * 0.85) puffs.push({ x, y: w.py + 0.05, z, g: w.py, vx: vx * 1.7 + j() * 3.4, vy: 1 + luck() * 3.4, vz: vz * 1.7 + j() * 3.4, age: 0, life: 0.5 + luck() * 0.5, size: (0.008 + luck() * luck() * 0.028) * (cold ? 1.6 : 1), grow: 0, fall: 9.8, a: 1, seed: luck(), kind: cold ? 11 : water ? 12 : 10 });
        }
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age > p.life) { puffs.splice(i, 1); continue; }
        const slow = p.fall > 5 ? 1 : Math.exp(-dt * 2.0);
        p.vx = p.vx * slow + (p.fall > 5 ? 0 : 0.35 * dt); p.vz *= slow; p.vy = p.vy * slow - p.fall * dt;
        p.x += p.vx * dt; p.y = Math.max(p.g + 0.01, p.y + p.vy * dt); p.z += p.vz * dt;
      }
      if (puffs.length > MAX) puffs.splice(0, puffs.length - MAX);
    }
    const pGeo = new THREE.InstancedBufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); pGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const pA = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), pB = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), pC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    pGeo.setAttribute('aP', pA); pGeo.setAttribute('aQ', pB); pGeo.setAttribute('aV', pC);
    const puffM = make(`attribute vec4 aP, aQ, aV; varying vec4 vQ; varying vec2 vC; varying float vG; varying mat2 vTurn;
      void main(){ vQ=aQ; vC=position.xy; vG=aV.w; vec4 e=viewMatrix*vec4(aP.xyz,1.); float a=aQ.z*6.283+(aQ.z-.5)*aQ.x*1.5; if(aQ.w>9.5) a=0.; vTurn=mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 q=vTurn*position.xy; vec2 v=(viewMatrix*vec4(aV.xyz,0.)).xy; if(aQ.w>10.5){ float l=length(v); vec2 d=l>.1?v/l:vec2(0.,1.); q=d*position.y*(1.+l*.35)+vec2(-d.y,d.x)*position.x; } e.xy+=q*aP.w; vec4 w=vec4(aP.xyz,1.); vP=(vec4(e.xyz-viewMatrix[3].xyz,0.)*viewMatrix).xyz; vN=vec3(0.,1.,0.); vZ=-e.z; gl_Position=projectionMatrix*e; }`,
      `varying vec4 vQ; varying vec2 vC; varying float vG; varying mat2 vTurn; uniform sampler2D uSmoke; uniform vec3 uDust; uniform vec3 uDirt; uniform float uThick;
      void main(){ vec3 V=normalize(cameraPosition-vP); float near=smoothstep(2.2,8.5,vZ);
        if(vQ.w>9.5){ float r=length(vC); float a=1.-smoothstep(.6,1.,r); if(a<.02) discard; vec3 c=vQ.w>11.5?vec3(.5):vQ.w>10.5?vec3(.85):uDirt*1.1; vec3 o=lit(vP,normalize(vec3(vC.x*.4,.9,vC.y*.2)+V*.5),V,c,.7,vec3(.04),.9,shadowAt(vP),.3); gl_FragColor=vec4(air(o,vP),a*(vQ.w>11.5?.45:.9)*smoothstep(1.,3.,vZ)); return; }
        float k=floor(vQ.z*15.99); vec2 u=(vec2(mod(k,4.),floor(k/4.))+vC*.49+.5)/4.; vec4 t=texture2D(uSmoke,u); float a=t.a; if(a<.01) discard; float age=vQ.x; vec2 s=vTurn*((t.rg-.5)*2.2);
        vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vec3 N=normalize(cr*s.x+cu*s.y+V*.55+vec3(0.,.25,0.));
        vec3 c=vQ.w>1.5?vec3(.62,.65,.66):vQ.w>.5?vec3(.88,.92,.96):uDust; float sh=mix(shadowAt(vP),1.,.12); float wrap=sat(dot(N,uSun)*.5+.5); float thru=hg(dot(-V,uSun),.55)*3.4*exp(-a*1.1)+wrap*.62; vec3 o=c*(uSunC*sh*thru/PI+skyFrom(N)*.95+uGroundC*.25); vec3 g; o+=lampsAt(vP,normalize(uF*sign(dot(vP-uCar,uF))+N*.5),V,0.,g)*c*.34;
        float ground=smoothstep(.0,.38,vP.y-vG); a*=vQ.y*(1.-age)*(1.-age*.4)*smoothstep(0.,.07,age)*ground*mix(.10,1.,near)*uThick; gl_FragColor=vec4(air(o,vP),min(a,.96)); }`, { uniforms: { uDirt: carU.uDirt, uThick: { value: 1 } }, transparent: true, depthWrite: false, ...KEEP });
    const puffMesh = new THREE.Mesh(pGeo, puffM);
    puffMesh.frustumCulled = false; puffMesh.renderOrder = 5;
    scene.add(puffMesh);
    function loadPuffs() {
      const e = eye.matrixWorldInverse.elements;
      for (const p of puffs) p.depth = -(e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]);
      puffs.sort((a, b) => b.depth - a.depth);
      puffs.forEach((p, i) => {
        const t = p.age / p.life;
        pA.array.set([p.x, p.y, p.z, p.size + p.grow * Math.pow(t, 0.62)], i * 4); pB.array.set([t, p.a, p.seed, p.kind], i * 4); pC.array.set([p.vx, p.vy, p.vz, p.g], i * 4);
      });
      pGeo.instanceCount = puffs.length;
      pA.needsUpdate = pB.needsUpdate = pC.needsUpdate = true;
    }

    // ---------------------------------------------------------------- the sky on screen
    const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), make('void main(){ vP=position; vN=normal; vZ=1.; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }', 'void main(){ vec3 d=normalize(vP); vec3 c=pano(normalize(vec3(d.x,max(d.y,.012),d.z)),0.); float s=smoothstep(.99990,.99996,dot(d,uSun)); c+=uSunC*s*8.*smoothstep(-.02,.02,uSun.y); gl_FragColor=vec4(min(c,vec3(60.)),.35); }', { side: THREE.BackSide, depthWrite: false, depthTest: false }));
    dome.frustumCulled = false; dome.renderOrder = -10;
    scene.add(dome);

    // ---------------------------------------------------------------- shadows, near and far
    const mapOf = (n) => { const depthTexture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); const t = new THREE.WebGLRenderTarget(n, n, { depthTexture }); t.scissorTest = false; return t; };
    const shN = mapOf(2048), shF = mapOf(2048);
    const lampN = new THREE.OrthographicCamera(-9, 9, 9, -9, 1, 260), lampF = new THREE.OrthographicCamera(-85, 85, 85, -85, 1, 520);
    const dark = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    function shadows(photo) {
      const s = U.uSun.value, seen = [dome, puffMesh, marks, glass, ...plots, ...land], bg = scene.background;
      scene.background = null;
      U.uShN.value = U.uShF.value = null;
      const saved = seen.map((o) => o.visible);
      seen.forEach((o) => (o.visible = false));
      const sun = treeDark.uniforms.uEyeR.value;
      sun.set(-s.z, 0, s.x).normalize();
      const keep = [[body, body.material], ...wheels.map((w) => [w, w.material]), ...posts.map((o) => [o, o.material]), ...gates.flatMap((g) => g.children.map((o) => [o, o.material]))];
      for (const k of keep) k[0].material = dark;
      trees.material = treeDark;
      for (const [cam, map, m, ahead] of [[lampN, shN, U.uShNM, photo ? 0 : 3], [lampF, shF, U.uShFM, photo ? -30 : 52]]) {
        const c = new THREE.Vector3(car.x + car.f[0] * ahead, car.y, car.z + car.f[2] * ahead);
        cam.position.copy(c).addScaledVector(s, cam === lampN ? 60 : 260); cam.up.set(0, 1, 0); cam.lookAt(c); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        m.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        renderer.setRenderTarget(map); renderer.clear(); paint(scene, cam);
      }
      for (const k of keep) k[0].material = k[1];
      trees.material = treeM;
      seen.forEach((o, i) => (o.visible = saved[i]));
      U.uShN.value = shN.depthTexture; U.uShF.value = shF.depthTexture;
      scene.background = bg;
    }

    // ---------------------------------------------------------------- the lens and the film
    let R = null;
    const inn = () => ({ tIn: { value: null }, uPx: { value: new THREE.Vector2() } });
    const down = flat('uniform sampler2D tIn; uniform vec2 uPx; uniform float uFirst; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.)*uPx; vec3 q=min(texture2D(tIn,vUv+o).rgb,vec3(24.)); if(uFirst>.5){ q/=1.+lum(q)*.25; } c+=q; } gl_FragColor=vec4(c*.25,1.); }', { ...inn(), uFirst: { value: 0 } });
    const blur = flat('uniform sampler2D tIn; uniform vec2 uPx; void main(){ vec3 c=vec3(0.); float w=0.; for(int i=-5;i<=5;i++){ float k=exp(-float(i*i)/11.); c+=texture2D(tIn,vUv+uPx*float(i)).rgb*k; w+=k; } gl_FragColor=vec4(c/w,1.); }', inn());
    const rays = flat('uniform sampler2D tIn, tDepth; uniform vec2 uSpot; void main(){ vec2 s=uSpot-vUv; vec3 c=vec3(0.); float k=1.; float j=hash2(gl_FragCoord.xy); for(int i=0;i<36;i++){ vec2 u=vUv+s*(float(i)+j)/36.*.92; float far=step(.99999,texture2D(tDepth,u).r); vec3 q=texture2D(tIn,u).rgb; c+=min(q,vec3(9.))*far*k*exp(-dot((u-uSpot)*vec2(uRes.x/uRes.y,1.),(u-uSpot)*vec2(uRes.x/uRes.y,1.))*9.); k*=.965; } gl_FragColor=vec4(c/20.,1.); }', { tIn: { value: null }, tDepth: { value: null }, uSpot: { value: new THREE.Vector2(0.5, 0.5) } });
    // the lamps of the car in the damp air, marched through a small picture
    const beams = flat(`uniform sampler2D tDepth; uniform mat4 uInv; uniform float uBeam; void main(){ vec4 q=uInv*vec4(vec3(vUv,texture2D(tDepth,vUv).r)*2.-1.,1.); vec3 P=q.xyz/q.w,d=P-cameraPosition; float l=length(d); d/=l; vec3 o=uCar+uF*1.95+uUp*.30; vec3 m=o+uF*15.; float b=dot(m-cameraPosition,d); float h=17.*17.-dot(m-cameraPosition,m-cameraPosition)+b*b; if(h<=0.||uBeam<=0.){ gl_FragColor=vec4(0.,0.,0.,1.); return; } h=sqrt(h); float t0=max(b-h,0.),t1=min(b+h,l); vec3 c=vec3(0.); float n=22.,ds=(t1-t0)/n; if(ds>0.) for(float i=0.;i<n;i++){ vec3 p=cameraPosition+d*(t0+(i+hash2(gl_FragCoord.xy+i))*ds); vec3 v=p-o; float r2=dot(v,v); v/=sqrt(r2); float f=dot(v,uF); if(f<=0.) continue; float a=atan(dot(v,uR),f),e=asin(clamp(dot(v,uUp),-1.,1.)); float far=0.; for(int k=0;k<4;k++){ float z=(float(k)-1.5)*.10; far+=exp(-pow((a-z)/.06,2.)-pow((e+.012)/.05,2.)); } far=far*6.+exp(-pow(a/.5,2.)-pow((e+.10)/.16,2.))*1.2; c+=vec3(1.,.90,.72)*far/(r2+3.)*ds*(.45+1.1*vnoise(p.xz*1.3+p.y*1.7+uTime*.6)); } gl_FragColor=vec4(c*uBeam*uLamps,1.); }`, { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uBeam: { value: 0 } });
    const FINAL = `uniform sampler2D tIn, tDepth, tB0, tB1, tB2, tB3, tRays, tBeams; uniform mat4 uInv, uWas; uniform float uExposure, uBloom, uRays, uFocus, uShutter, uRain, uPhoto; 
      float depthAt(vec2 u){ return texture2D(tDepth,u).r; } vec3 placeAt(vec2 u,float z){ vec4 p=uInv*vec4(vec3(u,z)*2.-1.,1.); return p.xyz/p.w; }
      vec3 film(vec3 x){ x*=.62; return sat3((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14)); }`.replace('vec3 film', 'vec3 sat3(vec3 c){ return clamp(c,0.,1.); }\n vec3 film');
    const LAST = `
      vec3 scene(vec2 u){ float z=depthAt(u); vec4 c0=texture2D(tIn,u); vec3 c=c0.rgb;
        if(uPhoto<.5&&uShutter>0.){ vec3 P=placeAt(u,z); vec4 q=uWas*vec4(P,1.); vec2 v=(u-(q.xy/q.w*.5+.5))*uShutter; float l=length(v); v*=min(1.,.045/max(l,1e-5)); if(c0.a>.02&&l>.0006){ float j=hash2(gl_FragCoord.xy+fract(uTime)*61.)-.5; vec3 s=c; float w=1.; for(int i=0;i<9;i++){ vec4 t=texture2D(tIn,u+v*((float(i)+.5+j)/9.-.5)*c0.a); float k=step(.02,t.a); s+=t.rgb*k; w+=k; } c=s/w; } }
        if(uFocus>0.){ float d=distance(placeAt(u,z),cameraPosition); float b=clamp(abs(1.-uFocus/d)-(d>uFocus?.36:.42),0.,.62); b*=.0105; if(b>.0004){ vec3 s=c; float w=1.; float j=hash2(gl_FragCoord.xy)*6.28; for(int i=0;i<40;i++){ float r=sqrt((float(i)+.5)/40.),a=float(i)*2.39996+j; vec2 o=vec2(cos(a),sin(a)*uRes.x/uRes.y)*r*b; vec4 t=texture2D(tIn,u+o); float d2=distance(placeAt(u+o,depthAt(u+o)),cameraPosition); float k=d2>uFocus*1.35?1.:d<uFocus?.6:.02; k*=1.+min(lum(t.rgb),6.)*.4; s+=min(t.rgb,vec3(12.))*k; w+=k; } c=s/w; } }
        return c; }
      void main(){ vec2 u=lens(vUv); vec3 c=scene(u); c+=(texture2D(tB0,u).rgb*.30+texture2D(tB1,u).rgb*.28+texture2D(tB2,u).rgb*.24+texture2D(tB3,u).rgb*.18-c*.0)*uBloom; c+=texture2D(tRays,u).rgb*uRays+texture2D(tBeams,u).rgb; c*=uExposure; c=grade(c,vUv,u); gl_FragColor=vec4(pow(sat3(c),vec3(1./2.2)),1.); }`;
    const lastU = { tIn: { value: null }, tDepth: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tRays: { value: null }, tBeams: { value: null }, uInv: { value: new THREE.Matrix4() }, uWas: { value: new THREE.Matrix4() }, uExposure: { value: 1 }, uBloom: { value: 0.1 }, uRays: { value: 0 }, uFocus: { value: 0 }, uShutter: { value: 0.5 }, uPhoto: { value: 0 } };
    function targets(w, h) {
      if (R && R.w === w && R.h === h) return;
      if (R) { R.full.dispose(); R.b.flat().forEach((t) => t.dispose()); R.rays.dispose(); R.beams.forEach((t) => t.dispose()); }
      const q = (k) => [Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))];
      R = { w, h, full: new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), b: [4, 8, 16, 40].map((k) => [half(...q(k)), half(...q(k))]), rays: half(...q(4)), beams: [half(...q(4)), half(...q(4))] };
    }

    // ---------------------------------------------------------------- putting a look on
    let look = null, last = null, id = '';
    function dress(name) {
      id = name; look = LOOKS[name];
      U.uSun.value.set(...look.sun).normalize(); U.uSunC.value.set(...look.sunC);
      Object.assign(U.uLamps, { value: look.lamps || 0 }); U.uWet.value = look.wet || 0; U.uSnowing.value = look.snowing || 0; U.uRain.value = look.rain || 0;
      [U.uAir.value, U.uAirH.value] = look.air; U.uAirD.value = look.clear || 0;
      U.uDust.value.set(...(look.dust || [0.52, 0.42, 0.31]));
      carU.uRimC.value.set(...look.rim); carU.uDirt.value.set(...(look.dirt || [0.21, 0.155, 0.105])); carU.uMud.value = look.mud ?? 0.9; puffM.uniforms.uThick.value = look.thick ?? 1; beams.uniforms.uBeam.value = look.beam || 0;
      bakeSky(look);
      const g = liveryC.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      window.livery(g, look.livery);
      liveryT.needsUpdate = true;
      if (last) last.dispose();
      last = flat(`${FINAL}\n${look.lens || 'vec2 lens(vec2 u){ return u; }'}\n${look.grade}\n${LAST}`, lastU);
      lastU.uExposure.value = look.exposure ?? 1; lastU.uBloom.value = look.bloom ?? 0.1; lastU.uShutter.value = look.shutter ?? 0.5;
      hud.className = `hud hud--${name}`;
    }

    let photo = null, bare = false;
    renderer.render = () => {
      if (!look) return;
      const { x, y, z, f } = car;
      if (photo) {
        const l = Math.hypot(f[0], f[2]), fx = f[0] / l, fz = f[2] / l;
        eye.position.set(x + fx * photo.along - fz * photo.side, 0, z + fz * photo.along + fx * photo.side);
        eye.position.y = Math.max(y + photo.up, heightAt(eye.position.x, eye.position.z) + 0.28);
        eye.lookAt(x + fx * (photo.lookAlong || 0), y + (photo.lookUp || 0.1), z + fz * (photo.lookAlong || 0));
        eye.fov = photo.fov || 38;
        eye.updateProjectionMatrix();
      }
      eye.updateMatrixWorld();
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      targets(size.x, size.y);
      U.uRes.value.copy(size); U.uCar.value.set(x, y, z); U.uF.value.set(...car.f); U.uR.value.set(...car.r); U.uUp.value.set(...car.u); U.uSpeed.value = car.speed;
      U.uAirG.value = y - 0.5 + (look.air[2] || 0);
      U.uBrake.value += (clamp(car.brake * 1.6) - U.uBrake.value) * 0.5;
      const m = eye.matrixWorld.elements;
      eyeR.value.set(m[0], m[1], m[2]);
      loadPuffs();
      sortTrees(eye.position.x, eye.position.z, -m[8], -m[10]);
      if (bare) { shell.position.y -= 500; shell.updateMatrixWorld(true); }
      shadows(photo);
      if (bare) puffMesh.visible = marks.visible = false;
      const bg = scene.background;
      scene.background = null;
      renderer.setRenderTarget(R.full); renderer.setClearColor(0, 1); renderer.clear(); paint(scene, eye);
      scene.background = bg;
      if (bare) puffMesh.visible = marks.visible = true;
      // glow
      let from = R.full.texture, fw = size.x, fh = size.y;
      R.b.forEach(([a, b], i) => {
        down.uniforms.tIn.value = from; down.uniforms.uPx.value.set(0.6 / fw, 0.6 / fh); down.uniforms.uFirst.value = i === 0 ? 1 : 0; pass(down, a);
        blur.uniforms.tIn.value = a.texture; blur.uniforms.uPx.value.set(1 / a.width, 0); pass(blur, b);
        blur.uniforms.tIn.value = b.texture; blur.uniforms.uPx.value.set(0, 1 / a.height); pass(blur, a);
        from = a.texture; fw = a.width; fh = a.height;
      });
      const sp = U.uSun.value.clone().multiplyScalar(500).add(eye.position).project(eye), front = U.uSun.value.dot(new THREE.Vector3(-m[8], -m[9], -m[10])) > 0;
      rays.uniforms.tIn.value = R.full.texture; rays.uniforms.tDepth.value = R.full.depthTexture; rays.uniforms.uSpot.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
      pass(rays, R.rays);
      lastU.uRays.value = front ? (look.rays || 0) * clamp(1.6 - Math.max(Math.abs(sp.x), Math.abs(sp.y)) * 0.7) : 0;
      R.b.forEach(([a], i) => (lastU[`tB${i}`].value = a.texture));
      lastU.tIn.value = R.full.texture; lastU.tDepth.value = R.full.depthTexture; lastU.tRays.value = R.rays.texture; lastU.uPhoto.value = photo ? 1 : 0; lastU.uFocus.value = photo ? photo.focus || 0 : 0;
      let cold = 0; // the eye narrows on snow
      for (let i = 0; i < 6; i++) cold += coldAt(x + car.f[0] * i * 11, z + car.f[2] * i * 11) / 6;
      lastU.uExposure.value = (look.exposure ?? 1) * (1 + ((look.onSnow ?? 1) - 1) * cold);
      const vp = new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      lastU.uInv.value.copy(vp).invert();
      beams.uniforms.uInv.value.copy(lastU.uInv.value); beams.uniforms.tDepth.value = R.full.depthTexture; quadEye.position.copy(eye.position); // these passes ask where the camera is
      const lampsOn = beams.uniforms.uBeam.value; if (bare) beams.uniforms.uBeam.value = 0;
      pass(beams, R.beams[0]);
      for (const [a, b, h, v] of [[0, 1, 1, 0], [1, 0, 0, 1]]) { blur.uniforms.tIn.value = R.beams[a].texture; blur.uniforms.uPx.value.set(h / R.beams[0].width, v / R.beams[0].height); pass(blur, R.beams[b]); }
      beams.uniforms.uBeam.value = lampsOn; lastU.tBeams.value = R.beams[0].texture;
      const was = eye.matrixWorld.clone(), dt = 1 / 60;
      was.elements[12] -= car.vx * dt; was.elements[13] -= car.vy * dt; was.elements[14] -= car.vz * dt;
      lastU.uWas.value.multiplyMatrices(eye.projectionMatrix, was.invert());
      pass(last, null);
    };

    // ---------------------------------------------------------------- time
    let n = 0;
    const DT = 1 / 60;
    function advance(draw = true) {
      n = n >= car.frames - 1 ? 0 : n + 1;
      if (n === 0) seek(1);
      car.at(n);
      U.uTime.value = n * DT;
      mark(n * DT); blow(DT);
      if (draw) view.frame(DT, car);
    }
    function clear() { mPos.fill(0); mA.fill(0); mLast.fill(null); mNext = 0; puffs.length = 0; owed.fill(0); luck = Rally.dice(3); }
    const load = () => { for (const a of ['position', 'aM', 'aK']) mGeo.attributes[a].needsUpdate = true; };
    function seek(to) {
      clear();
      n = Math.max(0, to - 420);
      const keep = renderer.render;
      renderer.render = () => {};
      view.cut = true;
      while (n < to) { advance(false); view.frame(DT, car); }
      renderer.render = keep;
      load();
    }
    function board() {
      const { s } = stage.locate(car.x, car.z), q = stage.notes.find((k) => k.s > s + 4), t = window.DRIVE.from + n / 60;
      const v = { speed: Math.round(car.speed * 3.6), gear: car.gear < 1 ? 'N' : car.gear, time: `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, note: q ? (q.type === 'crest' ? 'Crest' : `${q.hairpin ? 'Hairpin' : q.grade} ${q.dir > 0 ? 'left' : 'right'}`) : '', away: q ? Math.max(0, Math.round((q.s - s) / 10) * 10) : '', left: q && q.dir > 0, rev: clamp((car.rpm - 1000) / 6400), grade: q && q.grade, km: (s / 1000).toFixed(2) };
      hud.innerHTML = window.display(id, v);
    }
    const D = window.ART2;
    const ready = (async () => {
      const tex = async (src) => { const t = new THREE.Texture(await picture(src)); Object.assign(t, { flipY: false, anisotropy: 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, needsUpdate: true }); return t; };
      [U.uTreeC.value, U.uTreeS.value, U.uBrushC.value, U.uBrushS.value] = await Promise.all([D.trees.colour, D.trees.shape, D.brush.colour, D.brush.shape].map(tex));
      const N = 1024, L = D.ground.length, A = new Uint8Array(N * N * 4 * L), B = new Uint8Array(N * N * 2 * L), c = document.createElement('canvas');
      c.width = c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true });
      for (let k = 0; k < L; k++) {
        const [p, q] = await Promise.all([picture(D.ground[k].colour), picture(D.ground[k].shape)]);
        g.drawImage(p, 0, 0); const a = g.getImageData(0, 0, N, N).data; g.drawImage(q, 0, 0); const b = g.getImageData(0, 0, N, N).data;
        for (let i = 0, o = k * N * N; i < N * N; i++, o++) { A[o * 4] = a[i * 4]; A[o * 4 + 1] = a[i * 4 + 1]; A[o * 4 + 2] = a[i * 4 + 2]; A[o * 4 + 3] = b[i * 4 + 2]; B[o * 2] = b[i * 4]; B[o * 2 + 1] = b[i * 4 + 1]; }
      }
      for (const [u, data, format] of [['uGA', A, THREE.RGBAFormat], ['uGB', B, THREE.RGFormat]]) { const t = new THREE.DataArrayTexture(data, N, N, L); Object.assign(t, { format, type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true }); U[u].value = t; }
    })();
    return {
      car, stage, view, U, dress, seek, ready, info: () => renderer.info, counts: { trees: woods.length, own, plants: plant.length, stones: stones.length }, get frame() { return n; }, set photo(v) { photo = v; view.cut = true; hud.hidden = !!v; }, set bare(v) { bare = v; },
      draw() { load(); car.at(n); view.frame(0, car); board(); },
      step(k = 1) { for (let i = 1; i < k; i++) advance(false); advance(); load(); board(); },
    };
  };
})();
