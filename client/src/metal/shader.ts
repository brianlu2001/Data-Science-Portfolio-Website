export const VERTEX = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

export const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 uRes;      // canvas size
uniform vec2 uLight;    // cursor over the whole page, -1..1
uniform vec2 uTouch;    // cursor in object space
uniform float uTouchOn; // 0 when the cursor is away
uniform float uTime,uMix,uKick,uSpeed,uTurn,uPresence,uLean;
uniform int uFrom,uTo,uSteps;
uniform sampler2D uMarkA,uMarkB;
out vec4 outColor;

float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ring(vec3 p,vec2 c,vec2 b,float r,float t){
  r=mix(.1,r,smoothstep(-.25,.1,p.x-c.x));
  vec2 q=abs(p.xy-c)-b+r;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;return length(vec2(d,p.z))-t;}
float capsule(vec3 p,vec3 a,vec3 b,float r){vec3 u=p-a,v=b-a;return length(u-v*clamp(dot(u,v)/dot(v,v),0.,1.))-r;}

float blob(vec3 p){
  return length(p*vec3(1.,1.+.1*sin(uTime*.8),1.))-.66-.028*sin(p.x*5.+uTime*1.7)*sin(p.y*4.6-uTime)*sin(p.z*4.+uTime*.6);}
float mark(sampler2D t,vec3 p){
  p.z+=.035*sin(p.x*2.6+uTime*.9);
  vec2 uv=p.xy/2.5+.5,q=clamp(uv,.012,.988);
  vec2 s=textureLod(t,q,0.).rg;
  float h=.1+.17*(1.-exp(min(s.y,0.)*7.));
  vec2 w=vec2(s.x+.075,abs(p.z)-h+.075);
  return (min(max(w.x,w.y),0.)+length(max(w,0.))-.075+length(uv-q)*2.5)*.72;}
float mono(vec3 p){
  float w=.155+.045*sin(p.y*3.1+uTime*.7)+.03*sin(p.x*4.-uTime*.9);
  p.z+=.1*sin(p.y*1.7+uTime*.5);p.y-=.03;p*=1.06;
  return smin(ring(p,vec2(-.08,.5),vec2(.48,.42),.42,w),ring(p,vec2(0.,-.42),vec2(.56,.5),.5,w*1.1),.12)*.85;}
float wave(vec3 p){
  float d=9.,id=clamp(floor(p.x/.24+.5),-4.,4.);
  for(int k=-1;k<=1;k++){float j=clamp(id+float(k),-4.,4.),a=abs(j);
    float e=a<.5?.36:a<1.5?.58:a<2.5?.9:a<3.5?.62:.32;
    float h=(.62+.38*sin(j*1.7+uTime*1.3))*e;
    vec3 q=p-vec3(j*.24,0.,0.);q.y-=clamp(q.y,-h,h);d=smin(d,length(q)-.086,.06);}
  return d*.85;}
float layers(vec3 p){
  vec3 q=p*1.16;q.yz*=rot(-.42);q.xz*=rot(.6);
  float j=clamp(floor(q.y/.4+.5),-2.,2.),d=9.;
  for(int k=-1;k<=1;k++){float n=clamp(j+float(k),-2.,2.);
    vec3 b=q-vec3(.07*sin(uTime*.8+n),n*.4,.07*cos(uTime*.7+n*1.3));
    vec3 e=abs(b)-vec3(.72,.012,.5);d=min(d,length(max(e,0.))+min(max(e.x,max(e.y,e.z)),0.)-.055);}
  return d*.72;}
float lattice(vec3 p){
  vec3 q=p;q.xz*=rot(.45);q.yz*=rot(-.25);float d=9.;
  vec2 c=clamp(floor(q.xy/.38+.5),vec2(-2.),vec2(2.));
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){vec2 g=clamp(c+vec2(x,y),vec2(-2.),vec2(2.));
    float h=hash(g+7.3),r=.06+.15*smoothstep(.68,.8,h)*(.88+.12*sin(uTime+h*20.));
    d=smin(d,length(q-vec3(g*.38,.1*sin(uTime*.8+g.x+g.y*1.7)))-r,.09);}
  return d*.88;}
float chart(vec3 p){
  p.z+=.12*sin(p.x*2.+uTime*.6);float s=.03*sin(uTime*.9);
  vec3 a=vec3(-1.05,-.62,0.),b=vec3(-.62,-.12+s,0.),c=vec3(-.3,-.42-s,0.),e=vec3(.18,.32+s,0.),f=vec3(.48,.02-s,0.),g=vec3(1.02,.78,0.);
  float d=smin(capsule(p,a,b,.085),capsule(p,b,c,.085),.1);d=smin(d,capsule(p,c,e,.085),.1);
  d=smin(d,capsule(p,e,f,.085),.1);d=smin(d,capsule(p,f,g,.085),.1);
  d=smin(d,length(p-g)-.2,.12);return smin(d,length(p-a)-.13,.1);}
float coin(vec3 p,float n){ // a stack of n coins
  float y=p.y+.8,i=clamp(floor(y/.17),0.,n-1.),d=9.;
  for(int k=-1;k<=1;k++){float j=clamp(i+float(k),0.,n-1.);
    vec3 q=p-vec3(.018*sin(j*2.4),-.8+(j+.5)*.17,.018*cos(j*1.7));
    vec2 w=vec2(length(q.xz)-.25,abs(q.y)-.045);d=min(d,length(max(w,0.))+min(max(w.x,w.y),0.)-.032);}
  return d;}
float coins(vec3 p){
  p.yz*=rot(-.3);float b=.06*sin(uTime*.8);
  return min(coin(p-vec3(-.7,b*.4,0.),3.),min(coin(p-vec3(0.,-b*.4,0.),6.),coin(p-vec3(.7,b*.4,0.),9.)))*.85;}
float signal(vec3 p){
  p*=1.17;p.z+=.16*sin(p.x*3.+uTime*.5);float x=p.x*8.5,env=exp(-p.x*p.x*2.4);
  float y=.78*cos(x-uTime*.7)*env,g=-.78*8.5*sin(x-uTime*.7)*env;
  float d=length(vec2((p.y-y)/sqrt(1.+g*g*.8),p.z))-.075;
  return max(d,length(vec3(max(abs(p.x)-1.12,0.),p.y-y,p.z))-.075)*.47;}
float network(vec3 p){
  float t=uTime*.4;vec3 c=vec3(.05*sin(t),.05*cos(t*1.3),.1);
  vec3 a=vec3(-.88,.5,-.1),b=vec3(-.72,-.58,.2),e=vec3(.2,.86,.1),f=vec3(.92,.22,-.2),g=vec3(.5,-.76,.05);
  float d=length(p-c)-.27;
  d=smin(d,min(capsule(p,c,a,.045),min(capsule(p,c,b,.045),min(capsule(p,c,e,.045),min(capsule(p,c,f,.045),capsule(p,c,g,.045))))),.16);
  float n=min(length(p-a)-.17,min(length(p-b)-.21,min(length(p-e)-.16,min(length(p-f)-.2,length(p-g)-.17))));
  return smin(d,n,.16)*.95;}
float detect(vec3 p){
  vec3 q=vec3(abs(p.xy),p.z);float r=.07;
  float d=min(capsule(q,vec3(.9,.82,0.),vec3(.48,.82,0.),r),capsule(q,vec3(.9,.82,0.),vec3(.9,.42,0.),r));
  vec3 o=p;o.y+=.03*sin(uTime);return min(d,length(o)-.42-.03*sin(o.x*6.+uTime)*sin(o.y*6.));}

float shape(int i,vec3 p,bool to){
  if(i==1)return to?mark(uMarkB,p):mark(uMarkA,p);
  if(i==2)return mono(p);if(i==3)return wave(p);if(i==4)return layers(p);if(i==5)return lattice(p);
  if(i==6)return chart(p);if(i==7)return coins(p);if(i==8)return signal(p);if(i==9)return network(p);if(i==10)return detect(p);
  return blob(p);}

vec3 gTouch;float gSoft;
float map(vec3 p){
  // Both ends dissolve into one molten drop in the middle, so there is never a broken half-shape.
  // Shapes are called from one place each: that keeps shader compile time low on Windows.
  float a=smoothstep(.62,0.,uMix),b=smoothstep(.38,1.,uMix),d=9.;
  if(a<1.&&b<1.)d=blob(p*1.05)/1.05;
  if(a>0.)d=mix(d,shape(uFrom,p,false),a);
  if(b>0.)d=mix(d,shape(uTo,p,true),b);
  d*=mix(1.,.7,gSoft);
  if(abs(uKick)>.003)d+=uKick*(.075*sin(length(p-gTouch)*8.-uTime*9.)+.03*sin(p.y*9.+uTime*5.));
  if(uTouchOn>.01)d=smin(d,length(p-gTouch)-(.1+.07*uSpeed+.1*abs(uKick))*uTouchOn,.34*uTouchOn);
  return d;}

vec3 studio(vec3 d){ // a dark room with blue-white lights: this is what the metal reflects
  vec3 c=mix(vec3(.004,.008,.018),vec3(.03,.075,.16),smoothstep(-.8,.9,d.y));
  float w=.12*sin(d.x*5.+1.)+.06*sin(d.x*11.);
  c+=vec3(.75,.9,1.)*1.5*smoothstep(.14,.25,d.y+w)*smoothstep(.64,.42,d.y+w);
  c+=vec3(.12,.32,.72)*.9*smoothstep(-.52,-.42,d.y+w)*smoothstep(-.1,-.3,d.y+w);
  vec3 l=normalize(vec3(uLight.x*1.4,uLight.y+.5,1.));
  c+=vec3(.85,.94,1.)*2.1*smoothstep(.85,.97,dot(d,l));
  return c+vec3(.1,.35,.9)*smoothstep(.3,1.,-d.x)*.7;}

void main(){
  vec2 u=(2.*gl_FragCoord.xy-uRes)/uRes.y;
  outColor=vec4(0.);
  float zoom=1.24/max(uPresence,.02);
  vec3 ro=vec3(0.,0.,4.2),rd=normalize(vec3(u*zoom,-4.2));
  float ay=uLight.x*.4+.1*sin(uTime*.4)+uTurn,ax=-uLight.y*.26+uLean;
  mat2 my=rot(ay),mx=rot(ax);
  ro.yz*=mx;rd.yz*=mx;ro.xz*=my;rd.xz*=my;
  gTouch=vec3(uTouch*1.24,.14);gTouch.yz*=mx;gTouch.xz*=my;
  gSoft=smoothstep(0.,.2,uMix)*smoothstep(1.,.8,uMix);
  float b=dot(ro,rd),h=b*b-dot(ro,ro)+2.5;
  if(h<=0.)return;
  h=sqrt(h);float t=-b-h,far=-b+h,cov=0.,at=t,px=2.6*zoom/uRes.y;
  for(int i=0;i<uSteps;i++){
    float d=map(ro+rd*t),a=1.-clamp(d/px,0.,1.);
    if(a>cov){cov=a;at=t;}
    if(d<.0014)break;
    t+=max(d*.9,.0012);if(t>far)break;}
  if(cov<.01)return;
  // Four taps for the normal and a fifth for occlusion, in a loop the compiler cannot unroll.
  vec3 p=ro+rd*at,n=vec3(0.);float ao=1.;
  for(int i=min(uSteps,0);i<5;i++){
    if(i==4){n=normalize(n);ao=clamp(map(p+n*.16)/.16,0.,1.);}
    else{vec3 e=i==0?vec3(1.,-1.,-1.):i==1?vec3(-1.,-1.,1.):i==2?vec3(-1.,1.,-1.):vec3(1.);n+=e*map(p+e*.0095);}}
  vec3 r=reflect(rd,n);r.xz*=rot(-ay);r.yz*=rot(-ax);
  float f=pow(1.-max(dot(n,-rd),0.),4.);
  vec3 c=studio(r)*mix(vec3(.72,.82,.94),vec3(1.),f)*(.32+.68*ao)+vec3(.12,.36,.85)*f*.6;
  c=pow(1.-exp(-c*1.35),vec3(.86));
  c+=(hash(gl_FragCoord.xy*.731)-.5)*.02;
  float alpha=cov*smoothstep(0.,.25,uPresence);
  outColor=vec4(c*alpha,alpha);}`;
