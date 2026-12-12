const TILE=256,Z=9,WORLD=TILE*2**Z;const X=359*TILE,Y=245*TILE,W=3*TILE,H=13*TILE;function surface(){const canvas=document.createElement("canvas");canvas.width=W;canvas.height=H;return canvas.getContext("2d",{willReadFrequently:true})}function trace(ctx,features,color,width){ctx.fillStyle=ctx.strokeStyle=color;ctx.lineJoin="round";ctx.lineWidth=width;for(const{geometry}of features){ctx.beginPath();for(const ring of geometry.coordinates){let start=true;for(const[lng,lat]of ring){const x=(lng/360+.5)*WORLD-X;const y=(.5-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI))*WORLD-Y;if(start)ctx.moveTo(x,y);else ctx.lineTo(x,y);start=false}ctx.closePath()}ctx.fill("evenodd");ctx.stroke()}}async function makeAtlas(geo,index,bitmap){const g=surface();g.fillStyle="#08243e";g.fillRect(0,0,W,H);const jobs=[];for(const[x,ranges]of Object.entries(index[Z])){for(const[a,b]of ranges){for(let y=a;y<=b;y++){jobs.push(bitmap(Z,+x,y).then(img=>g.drawImage(img,x*TILE-X,y*TILE-Y)))}}}await Promise.all(jobs);const sat=g.getImageData(0,0,W,H).data;g.fillStyle="#000";g.fillRect(0,0,W,H);g.globalCompositeOperation="lighter";trace(g,geo.reefs.features,"#00ff00",.9);trace(g,geo.islands.features,"#ff0000",1.45);const data=g.getImageData(0,0,W,H).data;for(let i=0;i<data.length;i+=4){data[i+2]=sat[i+1];data[i+3]=sat[i]}return data}const VERTEX=`#version 300 es
precision highp float;
uniform mat4 uMatrix;
uniform sampler2D uAtlas;
uniform sampler2D uGrain;
uniform vec2 uSize;
uniform float uDepth;
uniform float uDetail;
uniform int uColumns;
out vec3 vPoint;
out float vShelf;
void main() {
  // 한 줄씩 왕복하는 대신 줄마다 두 꼭짓점을 겹친 연속 삼각형 띠.
  int n = (uColumns + 2) * 2;
  int i = clamp(gl_VertexID % n - 1, 0, n - 3);
  vec2 grid = vec2(i / 2, gl_VertexID / n + i % 2);
  vec2 p = grid * uSize.x / float(uColumns);
  // 바깥 고리는 지도 끝까지 같은 수면을 이어 준다.
  p += 24000.0 * (step(uSize, p) - step(p, vec2(0.0)));
  vec2 uv = p / uSize;
  vec3 field = textureLod(uAtlas, uv, 1.9).rgb;
  vec3 levels = textureLod(uAtlas, uv, 3.6).rgb;
  float shelf = smoothstep(.172, .372, mix(field.b, levels.b, .44) + field.g * .20 + field.r * .26);
  float bank = smoothstep(.158, .333, textureLod(uAtlas, uv, 4.55).b);
  float rock = textureLod(uGrain, p / 1650., 0.).r;
  float edge = mix(.29, .54, rock) * bank;
  float height = mix(edge, .95, shelf) + min(.13, field.g * .048 + field.r * .14);
  height = max(height, smoothstep(.06, .31, field.r));
  vShelf = height;
  vPoint = vec3(p, (height - 1.) * uDepth * uDetail);
  gl_Position = uMatrix * vec4(vPoint, 1.);
}`;const FRAGMENT=`#version 300 es
precision highp float;
uniform sampler2D uAtlas;
uniform sampler2D uGrain;
uniform vec2 uSize;
uniform vec2 uScreen;
uniform float uLightX;
uniform float uFade;
uniform float uTime;
in vec3 vPoint;
in float vShelf;
out vec4 colour;

float noiseAt(vec2 p) { return texture(uGrain, p / 256.).r; }
void main() {
  vec2 xy = gl_FragCoord.xy / uScreen;
  vec2 p = vPoint.xy;
  vec2 uv = p / uSize;
  vec4 atlas = texture(uAtlas, uv, -0.7);
  vec3 N = normalize(cross(dFdy(vPoint), dFdx(vPoint)));
  float sun = dot(N, normalize(vec3(-.68, -.58, .56)));
  float slope = 1. - abs(N.z);
  float fine = noiseAt(p * .82);
  float mottled = noiseAt(p * .125) * .64 + fine * .36;
  float cloud = noiseAt(p * .003) * .58 + noiseAt(p * .013) * .29 + noiseAt(p * .04) * .13;

  // 깊은 바다로 내려갈수록 푸른 빛만 남는다. 얕은 곳은 모래색에서 옥빛으로.
  vec3 water = mix(vec3(.006, .071, .145), vec3(.024, .272, .42), xy.y * xy.y);
  water *= .71 + .54 * cloud;
  water += vec3(.0, .067, .110) * smoothstep(.15, .245, textureLod(uAtlas, uv, 5.).b);
  float depth = clamp(vShelf, 0., 1.);
  float flutes = noiseAt(p * .35 + 1.7 * mottled + depth * 3.);
  vec3 wall = mix(vec3(.014,.121,.235), vec3(.006,.57,.68), pow(depth, 1.65));
  wall *= (.81 + .38 * flutes) * (.89 + .4 * sun);
  wall += vec3(.025, .2, .18) * slope * max(sun, 0.);
  water = mix(water, wall, smoothstep(.015, .42, depth));

  float shoal = clamp((atlas.b - .36) * 2.65 + (mottled - .45) * .36, 0., 1.);
  float reef = clamp(atlas.g * .9 + shoal * .54, 0., 1.);
  float beach = smoothstep(.10, .49, atlas.r + .22 * reef + atlas.a * .13);
  vec3 lagoon = mix(vec3(.0, .34, .485), vec3(.01, .8, .72), shoal);
  lagoon = mix(lagoon, vec3(.47, 1., .87), reef);
  lagoon = mix(lagoon, vec3(1., .946, .735), beach);
  lagoon = mix(lagoon, mix(vec3(.035,.34,.23), vec3(.55,.76,.26), fine),
               smoothstep(.34, .84, atlas.r) * .95);
  lagoon *= .91 + .23 * mottled + .13 * sun;
  float top = smoothstep(.735, .948, depth + .14 * (flutes - .5)) * (1. - .65*slope);
  lagoon += vec3(.08,.09,.05) * smoothstep(.54, .91, fine) * reef;
  vec3 sea = mix(water, lagoon, top);

  // 여러 파장의 물결과 멀리 비치는 햇빛. 결은 지도를 돌릴 때 바닥과 함께 돈다.
  vec2 wind = vec2(p.x + p.y * .34, p.y - p.x * .34) * .78;
  vec2 drift = vec2(uTime, -.54 * uTime);
  float swell = noiseAt(wind * vec2(.042, .17) + drift * .32);
  float crest = noiseAt(wind * vec2(.15, .65) + drift + swell * 1.8);
  float ripple = noiseAt(wind * vec2(.4, 1.24) - drift + crest * 2.);
  float wave = swell * .42 + crest * .36 + ripple * .22;
  float ray = exp(-pow(abs(xy.x - uLightX + .08 * (wave - .5)) * 6., 2.)) * xy.y * xy.y;
  vec3 gleam = vec3(.85,.93,1.) * (ray * (.12 + 1.3 * smoothstep(.63, .86, wave))
                      + (wave - .46) * (.044 + xy.y * .065));
  sea += gleam * (1. - .82 * beach) * (1. - slope);
  sea += vec3(.0,.041,.064) * smoothstep(.35, .8, cloud) * (1. - top);
  sea += vec3(.18,.31,.35) * smoothstep(.77, 1., xy.y) * .34;
  colour = vec4(sea * uFade, uFade);
}`;function program(gl){const result=gl.createProgram();try{for(const[type,source]of[[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]]){const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);gl.attachShader(result,shader);gl.deleteShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))}gl.linkProgram(result);if(!gl.getProgramParameter(result,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(result));return result}catch(e){gl.deleteProgram(result);throw e}}function texture(gl,data,w,h,grain){const tex=gl.createTexture();const t=gl.TEXTURE_2D,edge=grain?gl.REPEAT:gl.CLAMP_TO_EDGE;gl.bindTexture(t,tex);gl.texParameteri(t,gl.TEXTURE_WRAP_S,edge);gl.texParameteri(t,gl.TEXTURE_WRAP_T,edge);gl.texParameteri(t,gl.TEXTURE_MIN_FILTER,grain?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(t,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage2D(t,0,grain?gl.R8:gl.RGBA8,w,h,0,grain?gl.RED:gl.RGBA,gl.UNSIGNED_BYTE,data);if(!grain)gl.generateMipmap(t);return tex}function localMatrix(m){const out=new Float32Array(16);for(let i=0;i<12;i++)out[i]=m[i]/WORLD;for(let i=0;i<4;i++)out[12+i]=m[12+i]+(X*m[i]+Y*m[4+i])/WORLD;return out}async function createRelief(geo,index,bitmap,visibleFraction){const heights=await makeAtlas(geo,index,bitmap);let seed=8128;const grain=Uint8Array.from({length:256**2},()=>{seed=Math.imul(seed,1664525)+1013904223>>>0;return seed>>>24});let map,draw,atlas,noise,uniforms;const calm=matchMedia("(prefers-reduced-motion: reduce)");return{id:"reef-relief",type:"custom",renderingMode:"3d",onAdd(owner,gl){map=owner;draw=program(gl);uniforms=Object.fromEntries(["Matrix","Size","Screen","Columns","Depth","Atlas","Grain","Time","Detail","LightX","Fade"].map(name=>[name,gl.getUniformLocation(draw,"u"+name)]));const prev=gl.getParameter(gl.TEXTURE_BINDING_2D);atlas=texture(gl,heights,W,H,false);noise=texture(gl,grain,256,256,true);gl.bindTexture(gl.TEXTURE_2D,prev)},render(gl,args){const z=map.getZoom();const amount=Math.min(1,(10.85-z)/1.35,map.getPitch()/32);if(amount<=0||!draw)return;const u=uniforms;const columns=W/4;gl.useProgram(draw);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,atlas);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,noise);gl.activeTexture(gl.TEXTURE0);gl.uniform1i(u.Atlas,0);gl.uniform1i(u.Grain,1);gl.uniform2f(u.Size,W,H);gl.uniform2f(u.Screen,gl.drawingBufferWidth,gl.drawingBufferHeight);gl.uniform1i(u.Columns,columns);gl.uniform1f(u.Depth,Math.min(38,32/2**(z-8)));gl.uniform1f(u.Detail,amount);gl.uniform1f(u.Fade,amount*amount*(3-2*amount));gl.uniform1f(u.LightX,visibleFraction()*.29);gl.uniform1f(u.Time,calm.matches?0:performance.now()/2500);gl.uniformMatrix4fv(u.Matrix,false,localMatrix(args.defaultProjectionData.mainMatrix));gl.disable(gl.CULL_FACE);gl.drawArrays(gl.TRIANGLE_STRIP,0,2*(columns+2)*H/4)},onRemove(owner,gl){gl.deleteTexture(atlas);gl.deleteTexture(noise);gl.deleteProgram(draw);draw=atlas=noise=null}}}export{createRelief};
