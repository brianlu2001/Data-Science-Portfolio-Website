const LIGHT = `#version 300 es
precision highp float;
uniform vec2 uRes,uLight;uniform float uTime,uSpeed;
out vec4 outColor;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 light(vec2 p){ // soft blue lights behind the glass; the cursor carries the brightest one
  float t=uTime*.22;vec3 c=vec3(.006,.01,.022);
  vec2 a=p-vec2(-.55+.25*sin(t),.1+.2*cos(t*1.3));a.x*=1.3;
  vec2 b=p-vec2(.75+.2*cos(t*.8),-.1+.25*sin(t)),d=p-vec2(.1*sin(t*1.7),-.75);
  c+=vec3(.07,.24,.78)*exp(-dot(a,a)*2.)*1.3+vec3(.05,.3,.62)*exp(-dot(b,b)*2.6)+vec3(.02,.1,.4)*exp(-dot(d,d)*1.6);
  vec2 m=p-uLight*vec2(uRes.x/uRes.y,1.);float q=dot(m,m);
  c+=vec3(.78,.9,1.)*exp(-q*9.)*1.15+vec3(.3,.42,.95)*exp(-q*2.4)*.75;
  float s=dot(m,vec2(.786,.618));
  return c+vec3(.19,.27,.36)*exp(-s*s*26.)*exp(-q*.9);}
`;

/** The name, cut from thick clear letters. uName: red is a soft bevel, green the crisp shape. */
export const NAME = LIGHT + `
uniform sampler2D uName;uniform float uIntro,uFade;
void main(){
  vec2 v=gl_FragCoord.xy/uRes,p=(2.*gl_FragCoord.xy-uRes)/uRes.y,e=vec2(.0021,.0021*uRes.x/uRes.y);
  vec3 col=light(p);
  col*=mix(.62,.86,smoothstep(.0,1.,length(p*vec2(.5,1.)))); // hold the backdrop down so the letters stay the brightest thing
  vec2 h=texture(uName,v).rg;
  float aa=clamp(fwidth(h.g)*.8,.004,.4); // one screen pixel of softness at any size
  if(h.g>.5-aa){
    vec2 g=vec2(texture(uName,v+vec2(e.x,0.)).r-texture(uName,v-vec2(e.x,0.)).r,texture(uName,v+vec2(0.,e.y)).r-texture(uName,v-vec2(0.,e.y)).r);
    float mask=smoothstep(.5-aa,.5+aa,h.g),k=length(g),bend=2.4+1.6*uSpeed+3.*(1.-uIntro);
    vec3 z=vec3(light(p-g*bend*.86).r,light(p-g*bend).g,light(p-g*bend*1.2).b);
    vec2 m=normalize(uLight*vec2(uRes.x/uRes.y,1.)-p+1e-4);
    float rim=smoothstep(.04,.26,k),f=dot(normalize(g+1e-5),-m),sp=f*f*rim;
    z=z*1.3+vec3(.05,.1,.2);
    // a darker shoulder just inside the edge gives the glass its thickness against bright light
    z*=1.-.62*smoothstep(.05,.3,k)*(.5-.5*f);
    z+=rim*(vec3(.8,.92,1.)*pow(max(f,0.),3.)*.95+vec3(.1,.28,.8)*pow(max(-f,0.),2.)*.6);
    z+=sp*.16*sin(f*9.+k*14.+vec3(0.,2.,4.));
    float ed=mask*(1.-smoothstep(.6,.98,h.g))+mask*(1.-smoothstep(.3,.62,h.r))*.5;
    z+=vec3(.6,.8,1.)*ed*(.34+.75*max(f,0.));
    col=mix(col,z,mask*smoothstep(0.,1.,uIntro));}
  col=1.-exp(-col*1.3);
  col+=(hash(gl_FragCoord.xy*.731+fract(uTime)*37.)-.5)*.055*(.4+col.b);
  // Melt into the page colour at the bottom edge.
  col=mix(vec3(.0078,.0157,.0392),col,smoothstep(0.,.3,v.y)*uFade);
  outColor=vec4(col,1.);}`;
