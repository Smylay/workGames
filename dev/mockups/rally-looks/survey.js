// Survey: driving across a paper map.
window.LOOKS.survey = {
  sun: [-0.62, 0.62, -0.5],
  billboard: true, treeWide: 0.62,
  plate(g) { g.fillStyle = '#fdfaf0'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#1f2326'; g.lineWidth = 12; g.strokeRect(6, 6, 244, 244); g.fillStyle = '#1f2326'; g.font = '700 190px "Survey Sans", Arial'; g.textAlign = 'center'; g.fillText('27', 128, 196); },
  common: `
  const vec3 PAPER=vec3(.968,.945,.882), INK=vec3(.13,.14,.16), BROWN=vec3(.73,.42,.2), BLUE=vec3(.22,.52,.72), WOODS=vec3(.80,.885,.66), RED=vec3(.86,.2,.17);
  float dots(vec2 p,float cell,float r){ vec2 q=p/cell; vec2 i=floor(q); vec2 o=hash22(i)-.5; float d=length(fract(q)-.5-o*.55)*cell; float w=fwidth(p.x)+fwidth(p.y); float rr=r*(.7+.6*hash2(i+3.1)); return (1.-smoothstep(rr-w*.6,rr+w*.6,d))*(1.-smoothstep(cell*.35,cell*.9,w)); }
  float grain(vec2 px){ return (hash2(floor(px*.5))-.5)*.018+(vnoise(px*.02)-.5)*.02; }`,
  ground: `
  vec3 ground(vec3 p,vec3 n,float sh){
    float d=vRoad.x, s=vRoad.y, hw=vRoad.z, a=abs(d), cold=vB.w;
    float wob=(vnoise(p.xz*.55)-.5)*.16;
    // the land
    float woods=smoothstep(4.,12.,a-hw+wob*20.)*smoothstep(.36,.46,fbm(p.xz/46.+3.));
    vec3 c=mix(PAPER,WOODS,woods*(1.-cold*.55));
    c=mix(c,vec3(.93,.965,.985),cold*.8);
    // relief, the Swiss way: lilac in the shade, lemon in the sun
    vec3 m=normalize(vec3(n.x*2.4,n.y,n.z*2.4)); float l=dot(m,uSun);
    c*=mix(vec3(.70,.70,.84),vec3(1.),smoothstep(-.15,.62,l)); c=mix(c,c*vec3(1.05,1.03,.86),smoothstep(.72,1.,l)*(1.-cold*.7));
    // contours, two a metre, every fifth one heavy
    float slope=length(n.xz)/max(n.y,.2); vec3 line=mix(BROWN,BLUE,cold);
    vec3 gn=normalize(cross(dFdx(p),dFdy(p))); float steep=length(gn.xz)/max(abs(gn.y),.1); float y=p.y; float pw=length(vec2(fwidth(p.x),fwidth(p.z)));
    float f=abs(fract(y*2.+.5)-.5)*.5/max(steep,.008), F=abs(fract(y/2.5+.5)-.5)*2.5/max(steep,.008);
    float thin=1.-smoothstep(.016,.016+pw*.8,f), thick=1.-smoothstep(.045,.045+pw*.9,F);
    float room=smoothstep(.02,.045,min(slope,steep*1.3)); float dens=1.-smoothstep(.12,.4,fwidth(y));
    // the grid
    float grid=max(lines(p.x,40.,.09),lines(p.z,40.,.09));
    vec3 land=mix(c,line,thin*.75*room*dens*(1.-smoothstep(60.,150.,vZ))); land=mix(land,line*.92,thick*room*(1.-smoothstep(.25,.9,fwidth(y/2.5)))); land=mix(land,BLUE,grid*.55);
    // scree beside the road
    land=mix(land,INK,dots(p.xz,.8,.05)*(1.-smoothstep(1.,4.,a-hw))*vA.w*.7);
    // the road, coloured by class
    float x=a-hw; vec3 r=vec3(0.);
    float ds=dots(p.xz,.34,.030), ds2=dots(p.xz+7.7,.62,.052);
    vec3 tar=vec3(.89,.36,.31), wet=mix(tar,BLUE,lines(s+sin(d*2.5)*.35,1.1,.14)*.9), hard=vec3(.96,.72,.30), grav=mix(vec3(.985,.86,.52),INK,max(ds*.85,ds2*.8));
    vec3 mud=mix(vec3(.80,.63,.46),vec3(.36,.22,.12),lines(d+sin(s*1.3)*.2,.55,.07)*step(.45,vnoise(vec2(s*.9,floor(d/.55)*7.))));
    vec3 snow=mix(vec3(.985,.99,1.),BLUE,lines(s+wob*3.,2.4,.10)*step(.35,vnoise(vec2(d*1.4,floor(s/2.4)*3.7)))*.85);
    vec3 ice=mix(vec3(.72,.89,.96),BLUE,lines(s*.7+d*.7,.6,.09));
    r=tar*vA.x+wet*vA.y+hard*vA.z+grav*vA.w+mud*vB.x+snow*vB.y+ice*vB.z;
    float rough=vA.w+vB.x+vB.y; // a dashed edge where the road is loose
    float dash=mix(1.,step(.36,fract(s/2.6)),smoothstep(.4,.6,rough));
    float w=max(.10,fwidth(a)*1.1);
    float edge=(1.-smoothstep(w,w+fwidth(a),abs(x+w*.3)))*dash;
    vec3 o=mix(r,land,step(0.,x)); 
    o=mix(o,o*.965+line*.02,0.);
    o=mix(o,INK,edge);
    // shadows are printed as a flat blue tint with a fine rule
    float rule=lines(gl_FragCoord.x+gl_FragCoord.y,uRes.x/250.,uRes.x/700.);
    vec3 dark=o*vec3(.70,.73,.88); dark=mix(dark,dark*.8,rule*.55*(1.-smoothstep(40.,90.,vZ)));
    o=mix(dark,o,sh);
    vec3 far=mix(vec3(.86,.915,.93),PAPER,.35); o=mix(o,far,smoothstep(130.,330.,vZ)*.92);
    return o+grain(gl_FragCoord.xy); }`,
  thing: `
  vec3 thing(vec3 p,vec3 n,float k,vec3 o,float sh){
    float l=dot(n,uSun)*.5+.5; vec3 c=RED;
    if(k<.5){ // red and white, split the way a rally car is
      float diag=o.x*.55+o.y*1.0; c=diag>.62-.0?RED:vec3(.985,.97,.93); if(abs(diag-.62)<.035) c=INK;
      if(o.y>1.33) c=vec3(.985,.97,.93); if(o.y>1.33&&abs(o.z)<.17) c=RED; if(o.y>.75&&o.y<.97&&o.x>.7&&abs(o.z)<.17) c=vec3(.985,.97,.93); }
    else if(k<1.5) c=mix(vec3(.30,.42,.52),vec3(.72,.86,.92),step(.45,fract((o.y*1.2+o.x*.6+o.z*.5)*1.3)));
    else if(k<2.5) c=INK; else if(k<3.5) return vec3(1.,.95,.70); else if(k<4.5) c=mix(vec3(.66,.08,.08),vec3(1.,.25,.12),uBrake);
    else if(k<5.5) c=INK*1.1; else if(k<6.5) c=vec3(.985,.97,.93); else if(k<7.5) c=texture2D(uPlate,vUv).rgb; else if(k<8.5) c=RED*.98; else if(k<9.5) c=vec3(.985,.86,.52);
    else if(k<10.5) c=p.y>0.&&fract(vP.y*2.2)>.5?INK:vec3(1.); else if(k<11.5) c=RED; else if(k<12.5) c=RED; else c=k<13.5?INK:RED;
    float shade=min(smoothstep(.25,.62,l),sh); float rule=lines(gl_FragCoord.x-gl_FragCoord.y,uRes.x/280.,uRes.x/800.);
    vec3 dark=c*vec3(.66,.66,.80); dark=mix(dark,dark*.72,rule*.7); c=mix(dark,c,smoothstep(.2,.55,shade));
    float crease=smoothstep(.35,.7,length(fwidth(n))); if(k<9.5) c=mix(c,INK,crease*.85);
    return c+grain(gl_FragCoord.xy); }`,
  tree: `
  vec4 tree(vec3 p,vec3 n,vec3 o,vec2 uv,float seed,float cold,float sh){
    vec2 q=vec2((uv.x-.5)*2.,uv.y); float a=abs(q.x); float body=-1.; // the conifer sign of a map, stood on end
    for(int i=0;i<3;i++){ float b=.16+float(i)*.23, t=b+.40, wd=.80-float(i)*.19; float e=min((q.y-b),(t-q.y)*1.); float w=wd*(1.-(q.y-b)/(t-b)); body=max(body,min((w-a)*.62,e)); }
    float trunk=min(.055-a,min(q.y,.2-q.y)); float px=fwidth(uv.y)*1.; float all=max(body,trunk); if(all<0.) return vec4(0.);
    vec3 G=mix(vec3(.16,.42,.28),vec3(.20,.40,.50),cold); vec3 fill=mix(mix(vec3(.70,.84,.58),vec3(.58,.76,.50),step(.5,seed)),vec3(.90,.95,.97),cold);
    float side=smoothstep(-.02,.02,q.x+.08); vec3 c=mix(fill,mix(fill,G,.42),side);
    c=mix(c,G,1.-smoothstep(px*1.2,px*2.6,max(body,trunk>0.&&body<0.?0.:body))); if(body<0.) c=G;
    vec3 far=mix(vec3(.86,.915,.93),PAPER,.35); c=mix(c,far,smoothstep(110.,300.,vZ)*.85);
    return vec4(c+grain(gl_FragCoord.xy),1.); }`,
  sky: `
  vec3 sky(vec3 d){ // charted like the sea: rings of depth around the sun, which is the compass
    float a=acos(clamp(dot(d,normalize(vec3(uSun.x,.34,uSun.z))),-1.,1.)); vec3 c=mix(vec3(.80,.895,.925),PAPER,smoothstep(.22,-.02,d.y)*.8);
    float wv=a*7.+(fbm(d.xz*3.+d.y*4.)-.5)*1.8; float st=floor(wv); c=mix(c*vec3(.965,.985,1.),c,.5+.5*sin(st*2.1)); c=mix(vec3(.90,.95,.95),c,sat(st/7.));
    c=mix(c,BLUE,(1.-smoothstep(0.,1.6,abs(fract(wv+.5)-.5)/fwidth(wv)))*.6);
    return c+grain(gl_FragCoord.xy); }`,
  mark: `
  vec4 mark(float x,float s,float k,float age,float kind,vec3 p){ // the route, drawn in as it is driven
    vec3 c=vec3(.75,.07,.42); float e=1.-smoothstep(.55,.8,abs(x)+(vnoise(vec2(s*3.,x))-.5)*.25); return vec4(c,e*mix(.45,.95,k)*(1.-smoothstep(50.,140.,vZ))); }`,
  puff: `
  vec4 puff(vec2 q,float age,float k,float seed,float kind,vec3 p){
    float r=length(q); if(kind>9.5){ return vec4(kind>14.5?BLUE:INK,(1.-smoothstep(.5,.6,r))*smoothstep(3.,5.,vZ)); }
    float ang=atan(q.y,q.x); float bump=.84+.09*sin(ang*7.+seed*40.)+.05*sin(ang*3.+seed*9.); float e=bump-r; float px=fwidth(r); if(e<0.) return vec4(0.);
    bool cold=kind>4.5; vec3 fill=cold?vec3(.965,.985,1.):vec3(1.,.965,.86); vec3 ink=cold?BLUE:BROWN;
    vec3 c=fill; float low=smoothstep(.35,-.75,q.y+q.x*.4); c=mix(c,ink,dots(q*vSize+seed*9.,.16,.028)*step(.25,low));
    c=mix(c,ink,(1.-smoothstep(px*1.2,px*2.4,e))); float near=clearView(); float ln=max(1.-smoothstep(px*1.2,px*2.4,e),dots(q*vSize+seed*9.,.16,.028)*step(.25,low));
    return vec4(c,(1.-smoothstep(.55,1.,age))*smoothstep(0.,.03,age)*max(near*.96,ln*.42*smoothstep(3.,7.,vZ))); }`,
  // Lettering on the land: spot heights, contour values, and the corner calls set along the road.
  setup({ THREE, stage, make }) {
    const group = new THREE.Group();
    const seen = window.DRIVE.frames.filter((_, i) => i % 300 === 0).map((q) => stage.locate(q[0], q[2]).s).filter((s) => s > 0);
    const from = Math.min(...seen) - 20, to = Math.max(...seen) + 160;
    const word = (text, { x, z, heading, tall, font, colour, slant = 0, long = 4 }) => { // long: stretched along the road, like the words painted on real ones
      const c = document.createElement('canvas');
      const g = c.getContext('2d');
      const F = `${font} 120px "Survey Sans", Arial`;
      g.font = F;
      c.width = Math.ceil(g.measureText(text).width + 40); c.height = 150;
      g.font = F; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.setTransform(1, 0, -slant, 1, slant * 75, 0);
      g.lineWidth = 16; g.strokeStyle = 'rgba(248,242,226,.92)'; g.lineJoin = 'round';
      g.strokeText(text, c.width / 2, 78); g.fillStyle = colour; g.fillText(text, c.width / 2, 78);
      const t = new THREE.CanvasTexture(c); t.anisotropy = 16;
      const w = (tall * c.width) / c.height, n = 14;
      const geo = new THREE.PlaneGeometry(w, tall * long, n, 12), p = geo.attributes.position;
      const ux = -Math.sin(heading), uz = -Math.cos(heading), fx = Math.cos(heading), fz = -Math.sin(heading); // to the right, and away
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i), b = p.getY(i), X = x - ux * a, Z = z - uz * a;
        const xx = X + fx * b, zz = Z + fz * b;
        p.setXYZ(i, xx, stage.shapeAt(stage.nearest(xx, zz), xx, zz) + 0.16, zz);
      }
      const m = make('varying vec2 vUv; varying float vZ; void main(){ vUv=uv; vec4 e=viewMatrix*vec4(position,1.); e.xyz*=.998; vZ=-e.z; gl_Position=projectionMatrix*e; }'.replace('varying vec2 vUv; varying float vZ;', window.BASE.VARY), 'uniform sampler2D tWord; void main(){ vec4 c=texture2D(tWord,vUv); gl_FragColor=vec4(c.rgb,c.a*(1.-smoothstep(60.,95.,vZ))); }', { uniforms: { tWord: { value: t } }, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, m); mesh.renderOrder = 1; mesh.frustumCulled = false; group.add(mesh);
    };
    const NAMES = ['Tin Gate', 'Cold Shoulder', 'Long Acre', 'Miller\u2019s Bend', 'The Shelf', 'Crow Wood'];
    let k = 0;
    for (let s = Math.max(20, from); s < to; s += 27, k++) {
      const p = stage.at(s), side = k % 2 ? 1 : -1, d = side * (p.half + 3.2 + (k % 3) * 0.8);
      const rx = Math.sin(p.heading), rz = Math.cos(p.heading), x = p.x + rx * d, z = p.z + rz * d;
      const high = stage.shapeAt(stage.nearest(x, z), x, z);
      if (k % 3 === 2) word(NAMES[(k / 3) % NAMES.length | 0], { x, z, heading: p.heading, tall: 1.4, font: 'italic', colour: '#1f2326', slant: 0.18 });
      else word(`\u2022 ${Math.round(212 + high)}`, { x, z, heading: p.heading, tall: 1, font: '', colour: '#8a4a1c' });
    }
    for (const q of stage.notes) {
      if (q.type !== 'corner' || q.s < from || q.s > to) continue;
      for (const back of [26, 92]) { const p = stage.at(q.s - back); word(`${q.hairpin ? 'HAIRPIN' : q.grade} ${q.dir > 0 ? 'LEFT' : 'RIGHT'}`, { x: p.x, z: p.z, heading: p.heading, tall: 1.5, long: 7, font: '', colour: '#1f2326' }); }
    }
    return group;
  },
};
