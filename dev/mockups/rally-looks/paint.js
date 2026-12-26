// Wet Paint: the scene is painted twice, once as plain colour and once as the way each stroke should run. Thousands of
// strokes then pick up both, big ones first.
window.LOOKS.paint = {
  sun: [-0.68, 0.42, 0.55],
  treeWide: 1,
  plate(g) { g.fillStyle = '#f7efdc'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#22304f'; g.font = '210px "Brush", cursive'; g.textAlign = 'center'; g.fillText('27', 122, 200); },
  treeShape(THREE) {
    const q = [];
    for (let i = 0; i < 5; i++) { const y = 0.12 + i * 0.165, r = 0.25 * (1 - i / 5.5); q.push([r * 0.4, y + 0.02], [r, y], [r * 0.9, y + 0.035]); }
    return new THREE.LatheGeometry([[0, 0], [0.024, 0], [0.022, 0.13], ...q, [0, 0.98]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  },
  common: `
  vec3 light(vec3 c,vec3 n,float sh,float wrap){ float l=smoothstep(-wrap,.75,dot(n,uSun))*sh; return c*mix(vec3(.40,.42,.78),vec3(1.20,1.08,.84),l)+vec3(.02,.02,.07)*(1.-l); }
  vec3 air(vec3 c,float cold){ return mix(c,mix(vec3(.62,.72,.86),vec3(.80,.80,.90),cold),smoothstep(50.,300.,vZ)*.85); }`,
  ground: `
  vec3 ground(vec3 p,vec3 n,float sh){ float d=vRoad.x,s=vRoad.y,hw=vRoad.z,a=abs(d),cold=vB.w; float b=fbm(p.xz/5.),b2=vnoise(p.xz/1.1),b3=vnoise(vec2(s/3.,d*2.2)); float x=a-hw+(vnoise(p.xz*1.3)-.5)*.8;
    vec3 grass=mix(vec3(.30,.44,.16),vec3(.80,.64,.18),smoothstep(.35,.68,b)); grass=mix(grass,vec3(.72,.33,.14),smoothstep(.72,.95,b2)*.6); grass=mix(grass,vec3(.13,.36,.30),smoothstep(.75,.98,vnoise(p.xz*.8+40.))*.7);
    vec3 snow=mix(vec3(.90,.90,.98),vec3(1.,.95,.88),smoothstep(.35,.65,b)); snow=mix(snow,vec3(.66,.74,.95),smoothstep(.62,.95,b2)*.45);
    vec3 land=mix(grass,snow,smoothstep(.35,.65,cold+(b2-.5)*.5));
    vec3 tar=mix(vec3(.30,.31,.40),vec3(.46,.44,.52),b3); vec3 wet=mix(vec3(.16,.20,.36),vec3(.60,.74,.88),smoothstep(.5,.9,b3)); vec3 hard=mix(vec3(.80,.52,.26),vec3(.93,.70,.40),b3); vec3 grav=mix(vec3(.94,.68,.34),vec3(.74,.40,.24),b3); grav=mix(grav,vec3(.98,.86,.62),smoothstep(.7,.95,b2)); 
    vec3 mud=mix(vec3(.30,.17,.12),vec3(.52,.33,.22),b3); vec3 sn=mix(vec3(.80,.85,.98),vec3(1.,.95,.92),b3); vec3 ice=mix(vec3(.42,.68,.84),vec3(.82,.93,.96),smoothstep(.3,.9,b3));
    float lane=exp(-pow((a-.82)/.35,2.)); vec3 r=tar*vA.x+wet*vA.y+hard*vA.z+grav*vA.w+mud*vB.x+sn*vB.y+ice*vB.z; r*=1.-lane*.12;
    vec3 c=mix(r,land,smoothstep(-.12,.12,x)); c=light(c,normalize(vec3(n.x*1.8,n.y,n.z*1.8)),sh,.1); return air(c,cold); }`,
  thing: `
  vec3 thing(vec3 p,vec3 n,float k,vec3 o,float sh){ vec3 c;
    if(k<.5){ float q=o.y-.66+.10*o.x; c=q>0.?vec3(.10,.27,.66):vec3(.97,.93,.84); if(abs(q)<.045) c=vec3(.95,.45,.10); if(o.y>1.33) c=vec3(.97,.93,.84); if(o.y>.78&&abs(n.y)>.4&&abs(o.z)<.2) c=vec3(.95,.45,.10); }
    else if(k<1.5) c=mix(vec3(.10,.16,.30),vec3(.62,.80,.92),smoothstep(.3,.8,n.y+.25*sin(o.z*5.+o.x*3.))); else if(k<2.5) c=vec3(.10,.10,.16); else if(k<3.5) return vec3(1.,.95,.74); else if(k<4.5) return mix(vec3(.70,.10,.08),vec3(1.,.28,.14),uBrake); else if(k<5.5) c=vec3(.13,.12,.18); else if(k<6.5) c=vec3(.96,.86,.62); else if(k<7.5) c=texture2D(uPlate,vUv).rgb; else if(k<8.5) c=vec3(.93,.42,.10); else if(k<9.5) c=vec3(.90,.24,.12); else if(k<10.5) c=vec3(.98,.95,.88); else c=vec3(.93,.36,.12);
    return light(c,n,sh,.25)+pow(max(dot(n,normalize(normalize(cameraPosition-p)+uSun)),0.),40.)*.5*sh; }`,
  tree: `
  vec4 tree(vec3 p,vec3 n,vec3 o,vec2 uv,float seed,float cold,float sh){ float k=fract(seed*5.7); vec3 c=k<.5?vec3(.13,.33,.22):k<.72?vec3(.86,.48,.12):k<.88?vec3(.72,.20,.12):vec3(.88,.70,.20); c=mix(c,vec3(.24,.38,.44),cold*.85); float b=vnoise(vec2(atan(o.z,o.x)*3.,o.y*16.)); c=mix(c,c*1.5+vec3(.05,.06,0.),smoothstep(.5,.9,b)*.6); if(cold>.5) c=mix(c,vec3(.94,.94,1.),smoothstep(.15,.6,n.y+b*.4-.1)); if(o.y<.13) c=vec3(.34,.22,.20);
    c=light(c,n,1.,.35); return vec4(air(c,cold),1.); }`,
  sky: `
  vec3 sky(vec3 d){ vec3 S=normalize(vec3(uSun.x,.18,uSun.z)); float up=sat(d.y*1.9); vec3 c=mix(vec3(.98,.86,.66),vec3(.36,.66,.80),smoothstep(0.,.55,up)); c=mix(c,vec3(.14,.40,.68),smoothstep(.45,1.,up)); vec2 q=vec2(atan(d.z,d.x)*2.4,d.y*7.); float cl=fbm(q+fbm(q*1.7)*1.2); vec3 cc=mix(vec3(.72,.60,.78),vec3(1.,.93,.84),smoothstep(.45,.75,fbm(q*1.6+vec2(.3,.5)))); c=mix(c,cc,smoothstep(.50,.64,cl)*.92*smoothstep(.0,.12,d.y)); return c+vec3(.5,.35,.12)*pow(max(dot(d,S),0.),14.); }`,
  mark: `vec4 mark(float x,float s,float k,float age,float kind,vec3 p){ vec3 c=kind>4.5?vec3(.42,.50,.80):vec3(.34,.17,.16); return vec4(c,(1.-smoothstep(.6,1.,abs(x)))*k*.88*(1.-smoothstep(60.,150.,vZ))); }`,
  puff: `
  vec4 puff(vec2 q,float age,float k,float seed,float kind,vec3 p){ float r=length(q); bool cold=mod(kind,10.)>4.5; vec3 hi=cold?vec3(1.,.97,.94):vec3(1.,.86,.58),lo=cold?vec3(.62,.68,.94):vec3(.70,.46,.50); if(kind>9.5) return vec4(lo*.7,(1.-smoothstep(.5,.7,r))*smoothstep(3.,5.,vZ)); float n=vnoise(q*2.2+seed*20.); vec3 c=mix(lo,hi,smoothstep(.25,.7,q.y*.4-q.x*.25+.45+(n-.5)*.7)); float a=(1.-smoothstep(.45,.95,r+(n-.5)*.4))*k*(1.-age*age)*.85*mix(.03,1.,clearView()); return vec4(c,a); }`,
  compose(x) {
    const { THREE, scene, renderer, paint, post, size, U, mats, meshes, make } = x;
    const me = window.LOOKS.paint;
    const k = size.x / 1600;
    if (!me.made || me.made.w !== size.x || me.made.h !== size.y) {
      const rt = (o = {}) => new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
      const dir = 'vec2 along(float f){ vec2 g=vec2(dFdx(f),dFdy(f)); float l=length(g); return l>1e-7?vec2(-g.y,g.x)/l:vec2(1.,0.); } vec4 out4(vec2 v,float detail,float sz){ return vec4(v*.5+.5,detail,sz); }';
      const { THING_V, GROUND_V } = x;
      const tv = (extra) => extra;
      const flow = {
        ground: make(GROUND_V, `${dir} void main(){ float a=abs(vRoad.x)-vRoad.z; vec2 r=along(vRoad.x),c=along(vP.y+fbm(vP.xz*.2)*1.5); if(dot(r,c)<0.) c=-c; vec2 v=normalize(mix(r,c,smoothstep(1.,9.,a)*.7)+.001); gl_FragColor=out4(v,.45*exp(-a*a*1.6)+.12*step(a,0.),mix(1.,.30,smoothstep(8.,90.,vZ))); }`),
        thing: make(THING_V, `${dir} void main(){ vec2 v=abs(normalize(vN).y)>.6?along(vO.z):along(vO.y); if(floor(vPart+.5)>9.5) v=vec2(-v.y,v.x); gl_FragColor=out4(v,floor(vPart+.5)>9.5?.8:1.,.5); }`, { side: THREE.DoubleSide }),
        sky: make(mats.sky.vertexShader, `${dir} void main(){ vec3 d=normalize(vP); vec2 q=vec2(atan(d.z,d.x)*2.4,d.y*7.); float a=(fbm(q*.9)-.5)*7.; gl_FragColor=out4(vec2(cos(a),sin(a)*.6),0.,1.); }`, { side: THREE.BackSide, depthWrite: false, depthTest: false }),
        tree: make(mats.tree.vertexShader, `varying float vCold; ${dir} void main(){ vec2 g=vec2(dFdx(vO.y),dFdy(vO.y)); g=normalize(g+1e-6); float a=(vnoise(vec2(atan(vO.z,vO.x)*4.,vO.y*20.))-.5)*1.6+sign(vN.x)*.35; g=vec2(g.x*cos(a)-g.y*sin(a),g.x*sin(a)+g.y*cos(a)); gl_FragColor=out4(g,.32,mix(.85,.22,smoothstep(10.,110.,vZ))); }`, { side: THREE.DoubleSide }),
        mark: make(mats.mark.vertexShader, `varying vec4 vM; varying float vK; ${dir} void main(){ if(abs(vM.x)>.95) discard; gl_FragColor=out4(along(vM.x),.62,.6); }`, { side: THREE.DoubleSide }),
        puff: make(mats.puff.vertexShader, `varying vec4 vQ; varying float vSize; varying vec2 vDir; void main(){ float r=length(vUv); if(r>.75||vQ.x>.8||vQ.w>9.5||vZ<6.5) discard; float a=atan(vUv.y,vUv.x)+1.57+(vnoise(vUv*2.+vQ.z*9.)-.5); gl_FragColor=vec4(vec2(cos(a),sin(a))*.5+.5,.15,.8); }`),
      };
      const strokes = (nx, ny, len, wide, seed, need) => {
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
        const at = new Float32Array(nx * ny * 4); const d = window.Rally.dice(seed); const order = [...Array(nx * ny).keys()];
        for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(d() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
        order.forEach((o, i) => at.set([((o % nx) + d()) / nx, (Math.floor(o / nx) + d()) / ny, d(), d()], i * 4));
        g.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4)); g.instanceCount = nx * ny;
        const m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { ...U, tColour: { value: null }, tFlow: { value: null }, uSize: { value: new THREE.Vector2(len, wide) }, uNeed: { value: new THREE.Vector2(...need) } },
          vertexShader: `attribute vec4 at; uniform sampler2D tColour; uniform sampler2D tFlow; uniform vec2 uSize; uniform vec2 uNeed; uniform vec2 uRes; varying vec3 vC; varying vec2 vQ; varying float vS;
            void main(){ vec4 f=textureLod(tFlow,at.xy,0.); vec2 v=f.xy*2.-1.; v=normalize(v+vec2(1e-4,0.)); float a=(at.z-.5)*mix(.5,.75,step(.9,f.b)); v=vec2(v.x*cos(a)-v.y*sin(a),v.x*sin(a)+v.y*cos(a)); vC=textureLod(tColour,at.xy,0.).rgb; vC*=1.+(at.w-.5)*.16; vC+=(vec3(at.z,at.w,fract(at.z*7.))-.5)*.05; vQ=position.xy; vS=at.z*91.+at.w*37.;
              float keep=step(uNeed.x,f.b+at.w*uNeed.y); vec2 z=uSize*mix(.55,1.,f.a)*(.75+.5*at.w)*uRes.x/1600.*.5*keep; vec2 p=position.x*z.x*v+position.y*z.y*vec2(-v.y,v.x); gl_Position=vec4((at.xy+p/uRes)*2.-1.,0.,1.); gl_Position.xy=(at.xy*2.-1.)+p/uRes*2.; }`,
          fragmentShader: `${x.COMMON} varying vec3 vC; varying vec2 vQ; varying float vS; void main(){ float br=vnoise(vec2(vQ.x*1.3+vS,vQ.y*9.+vS)); float br2=vnoise(vec2(vQ.x*2.+vS,vQ.y*22.+vS*2.)); float end=.72+.28*br; float a=(1.-smoothstep(.72,.98,abs(vQ.y)+.18*(vnoise(vec2(vQ.x*3.,vS))-.5)))*(1.-smoothstep(end-.08,end,abs(vQ.x))); a*=smoothstep(.02,.22,br2+.55-max(vQ.x,0.)*.55); vec3 c=vC*(.86+.20*br+.10*br2); c+=.05*smoothstep(.55,.85,abs(vQ.y)); gl_FragColor=vec4(c,a*.97); }` });
        const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; const s = new THREE.Scene(); s.add(mesh); return { s, m };
      };
      me.made = { w: size.x, h: size.y, colour: rt({ samples: 4, type: THREE.HalfFloatType }), flowRT: rt({ type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), canvas: rt(), flow,
        layers: [strokes(96, 54, 120, 40, 1, [0, 0]), strokes(190, 107, 62, 17, 2, [0, 0]), strokes(330, 186, 32, 8.5, 3, [0.42, 0.5]), strokes(560, 315, 17, 4.8, 4, [0.6, 0.02]), strokes(900, 506, 8.5, 3.2, 5, [0.93, 0])],
        last: new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...U, tColour: { value: null } }, vertexShader: x.POST_V, fragmentShader: `${x.COMMON} varying vec2 vUv; uniform sampler2D tColour; void main(){ vec2 p=1.15*uRes.x/1600./uRes; vec3 c=texture2D(tColour,vUv).rgb; float l=lum(texture2D(tColour,vUv-vec2(p.x,0.)).rgb)-lum(texture2D(tColour,vUv+vec2(p.x,0.)).rgb); float m=lum(texture2D(tColour,vUv+vec2(0.,p.y)).rgb)-lum(texture2D(tColour,vUv-vec2(0.,p.y)).rgb); float e=clamp((l*.7-m)*-.9,-.16,.22); c+=c*e*1.1+max(e,0.)*.12; float w=vnoise(vUv*uRes/(uRes.x/1600.)*vec2(.7,.7)); c*=.975+.05*w; c=mix(vec3(lum(c)),c,1.12); gl_FragColor=vec4(c,1.); }` }) };
    }
    const { made } = me;
    renderer.setRenderTarget(made.colour);
    paint(scene, x.eye);
    const old = new Map();
    const wear = (o, m, part) => { old.set(o, o.material); if (part) { const c = m.clone(); c.uniforms = { ...m.uniforms, uPart: o.material.uniforms.uPart }; m = c; } o.material = m; };
    for (const o of meshes.ground) wear(o, made.flow.ground);
    for (const o of meshes.things) wear(o, made.flow.thing, o.material.uniforms.uPart.value >= 0);
    wear(meshes.tree, made.flow.tree); wear(meshes.sky, made.flow.sky); wear(meshes.puff, made.flow.puff); wear(meshes.mark, made.flow.mark);
    renderer.setRenderTarget(made.flowRT);
    paint(scene, x.eye);
    for (const [o, m] of old) o.material = m;
    made.last.uniforms.tColour.value = made.colour.texture;
    renderer.setRenderTarget(made.canvas);
    renderer.clear();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    const flatEye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    for (const l of made.layers) { l.m.uniforms.tColour.value = made.colour.texture; l.m.uniforms.tFlow.value = made.flowRT.texture; paint(l.s, flatEye); }
    renderer.autoClear = autoClear;
    made.last.uniforms.tColour.value = made.canvas.texture;
    post(made.last);
  },
};
