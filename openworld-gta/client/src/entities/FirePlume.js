import * as THREE from 'three';

// Periodic turbulence baked once. Offset samples give independent flow fields
// without running a multi-octave noise function for every transparent pixel.
export function turbulenceMap() {
  const size = 256, values = new Float32Array(size*size);
  let seed = 19381;
  const mix = (a,b,t) => a+(b-a)*t;
  for (let n=4, weight=.48; n<=128; n*=2, weight*=.57) {
    const grid = Float32Array.from({length:n*n},()=>{
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296-.5;
    });
    for (let i=0;i<values.length;i++) {
      const x = (i%size)*n/size, y = Math.floor(i/size)*n/size;
      const ix = Math.floor(x), iy = Math.floor(y), dx=x-ix, dy=y-iy;
      const u=dx*dx*(3-2*dx), v=dy*dy*(3-2*dy);
      const x1=(ix+1)%n, a=iy*n, b=((iy+1)%n)*n;
      values[i]+=weight*mix(mix(grid[a+ix],grid[a+x1],u),mix(grid[b+ix],grid[b+x1],u),v);
    }
  }
  const data = Uint8Array.from(values,v=>Math.max(0,Math.min(255,128+v*320)));
  const map = new THREE.DataTexture(data,size,size,THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

export const plumeVertex = `
  attribute vec3 aPos, aVelocity;
  attribute vec4 aData, aCol;
  varying vec2 vUv;
  varying vec4 vCol, vData;
  void main(){
    if(aCol.a<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
    vUv=uv; vData=aData; vCol=aCol;
    vec4 p=viewMatrix*vec4(aPos,1.);
    vCol.a*=smoothstep(.22,1.65,-p.z);
    vec2 q=position.xy*aData.x;
    float angle=aData.y;
    if(aData.w>3.5){
      q.y*=.44;
      angle=0.;
    } else if(aData.w>2.5){
      vec2 vel=(viewMatrix*vec4(aVelocity,0.)).xy;
      angle=atan(vel.y,vel.x+.0001);
      q.x*=1.+min(10.,length(vel)*.52);
    } else if(aData.w>.5 && aData.w<1.5){
      q*=vec2(.84,1.55);
      angle=sin(angle)*.15;
    }
    float c=cos(angle), s=sin(angle);
    p.xy+=vec2(q.x*c-q.y*s,q.x*s+q.y*c);
    gl_Position=projectionMatrix*p;
  }`;

export const plumeFragment = `
  uniform sampler2D uMap;
  uniform float uLight;
  varying vec2 vUv;
  varying vec4 vCol, vData;
  void main(){
    vec2 p=vUv*2.-1.;
    float r2=dot(p,p), age=vData.z, kind=vData.w;
    if(r2>=1.) discard;
    vec3 col=vCol.rgb;
    float a=vCol.a;
    if(kind>2.5 && kind<3.5){
      a*=(1.-r2)*(.45+.55*vUv.x);
      col*=4.;
    }else{
      bool tongue=kind>.5 && kind<1.5;
      vec2 uv=p*vec2(.39,.42)+vec2(vData.y*.89,vData.y*.37-age*(tongue?.8:.31));
      vec2 flow=vec2(texture2D(uMap,uv).r,texture2D(uMap,uv.yx+.34).r)-.5;
      float n=texture2D(uMap,uv*1.85+flow*.31+age*.14).r;
      float fine=texture2D(uMap,uv*4.3+flow*.55).r;
      float noise=flow.x*.52+flow.y*.24+(n-.5)*.65+(fine-.5)*.26;
      float edge=1.-smoothstep(.53,1.,r2);
      if(kind<.5 || kind>3.5){
        float density=1.-r2+noise*1.65;
        a*=edge*smoothstep(.06,.84,density);
        if(kind>3.5) a*=smoothstep(.11,.43,vUv.y);
        col*=uLight*(.47+.72*n+.43*vUv.y+.35*flow.y);
      }else{
        if(tongue){
          p.x=p.x*(1.1+vUv.y*vUv.y*1.7)+flow.y*.92;
          p.y+=.3;
        }
        float heat=1.-dot(p,p)*.87+noise*1.95-age*(tongue?.59:1.15);
        float opacity=smoothstep(-.28,.33,heat);
        vec3 soot=vec3(.042,.032,.026)*(.55+n);
        col=mix(soot,vec3(.98,.05,.002),smoothstep(.02,.36,heat));
        col=mix(col,vec3(2.3,.49,.016),smoothstep(.32,.78,heat));
        col=mix(col,vec3(3.6,2.35,.76),smoothstep(.73,1.32,heat));
        a*=edge*(tongue?opacity:mix(.65,1.,opacity));
      }
    }
    if(a<.004) discard;
    gl_FragColor=vec4(col,min(1.,a));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// One draw for the most recent ground impacts. Reject drops and walls at
// the edge of the footprint so soot cannot hang in mid-air over a ledge.
export class ScorchMarks {
  constructor(scene, flow) {
    const geometry = new THREE.PlaneGeometry(1,1);
    geometry.rotateX(-Math.PI/2);
    const mat = new THREE.ShaderMaterial({
      uniforms:{flow:{value:flow}, now:{value:0}},
      transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2,
      vertexShader:`
        attribute float born;
        uniform float now;
        varying vec2 coord;
        varying float fade;
        void main(){
          coord=uv-.5;
          fade=1.-smoothstep(15.,28.,now-born);
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform sampler2D flow;
        varying vec2 coord;
        varying float fade;
        void main(){
          float n=texture2D(flow,coord*1.8).r;
          float ash=texture2D(flow,coord*10.).r;
          float edge=length(coord)*2.+.45*(n-.5)+.16*(ash-.5);
          float a=(1.-smoothstep(.18,.9,edge))*(.87-.22*ash)*fade;
          gl_FragColor=vec4(.009,.006,.004,a);
        }`,
    });
    this.born = new THREE.InstancedBufferAttribute(new Float32Array(12),1);
    geometry.setAttribute('born',this.born);
    this.mesh = new THREE.InstancedMesh(geometry,mat,12);
    this.mesh.count = 0;
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.next = 0;
    scene.add(this.mesh);
  }

  add(x,y,z,r,time) {
    const surface = window.__SURFACE_HEIGHT__;
    if (!surface) return;
    const dx = surface(x+r,z,y)-surface(x-r,z,y);
    const dz = surface(x,z+r,y)-surface(x,z-r,y);
    if (Math.abs(dx)+Math.abs(dz)>r*.68) return;
    const normal = new THREE.Vector3(-dx,2*r,-dz).normalize();
    for (let i=0;i<8;i++) {
      const u=r*Math.cos(i*Math.PI/4), v=r*Math.sin(i*Math.PI/4);
      if (Math.abs(surface(x+u,z+v,y)-y-(dx*u+dz*v)/(2*r))>.17) return;
    }
    const o = new THREE.Object3D();
    o.position.set(x,y+.019,z);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),normal);
    o.rotateY(Math.random()*6.283);
    o.scale.set(2*r,1,1.83*r);
    o.updateMatrix();
    this.mesh.setMatrixAt(this.next,o.matrix);
    this.born.setX(this.next,time);
    this.mesh.instanceMatrix.needsUpdate = this.born.needsUpdate = true;
    this.next = (this.next+1)%this.born.count;
    this.mesh.count = Math.min(this.mesh.count+1,this.born.count);
    this.until = time+28;
  }

  update(time) {
    this.mesh.visible = time<this.until;
    this.mesh.material.uniforms.now.value = time;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
