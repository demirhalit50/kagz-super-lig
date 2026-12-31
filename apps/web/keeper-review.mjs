import { execFileSync } from "node:child_process";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

async function capture() {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
    optimizeDeps: { include: ["three", "zod"], holdUntilCrawlEnd: true },
    plugins: [
      {
        name: "contact-check",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/goal3d/trial-run.ts"))
            return code.replace("    review: {", `
              inspect(t) {
                const sw = sidesSwapped(t, periods)
                const plan = motionWindow(events, initial, frames, interval, Math.floor(t), sw, reboundWindow)
                return {actions:plan.actions,events,sw}
              },
              review: {`)
          if (id.endsWith("/goal3d/trial-board.ts"))
            return code.replace("const dx = targetX - cx,", `
              if (window.goal) {
                targetX = 52.5 + window.goal * 49;
                targetZ = 34;
                cx = targetX - window.goal * 11;
                cz = 39;
                cy = 3.1;
              }
              const dx = targetX - cx,`)
              .replace("const targetX =", "let targetX =")
              .replace("const cx =", "let cx =")
              .replace("const cz =", "let cz =")
              .replace("if (move && move.weight", "if (!window.old && move && move.weight")
              .replace("const bx = sxBall + 52.5", "const bx = window.old ? rawX : sxBall + 52.5")
              .replace("bz = szBall + 34", "bz = window.old ? rawZ : szBall + 34")
          if (!id.endsWith("/goal3d/scene.ts")) return;
          return code.replace("if (boots && ball.mesh.visible)", `
            if(window.goal){
              const d=window.goal;
              camera.position.set(d*34,4.6,5.3);
              camera.fov=28;
              camera.updateProjectionMatrix();
              camera.lookAt(d*49,1.1,0);
            }
            if (boots && ball.mesh.visible)`);
        },
      },
    ],
  });
  await server.listen();
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.log("DRAWERROR", e.message));
    page.on("response", (r) => {
      if (r.status() >= 400) console.log("DRAWERROR", r.url());
    });
    const base = "http://127.0.0.1:" + server.httpServer.address().port + "/";
    await page.route("**/*", (r) => {
      if (r.request().url().startsWith(base)) return r.continue();
      return r.abort();
    });
    await page.route(base + "check", (r) =>
      r.fulfill({ contentType: "text/html", body: "<canvas></canvas>" }),
    );
    await page.goto(base + "check");

    console.log("TILES",execFileSync("git",["grep","-l","-E","usePortrait|requestPortrait|SquadPortrait|PlayerFace|portraitUrl","--","src"],{encoding:"utf8"}).split("\n").join(" "));
    const result=await page.evaluate("("+review.toString()+")()");
    const {chunks,...meta}=result;
    console.log("KAGMETA"+JSON.stringify(meta));
    chunks.forEach(([key,b],i)=>{for(let j=0;j<b.length;j+=3600)console.log("KAGVID"+i+"_"+j+"_"+Number(key)+"_"+b.slice(j,j+3600))});
  } finally {
    await browser.close();
    await server.close();
  }
}
async function review() {
  window.Worker = undefined;
  const {prepareTrial} = await import('/src/features/goal3d/trial-run.ts');
  const {ACTION_LEAD}=await import('/src/features/goal3d/clip.ts');
  const mk=(w,h)=>Object.assign(document.createElement("canvas"),{width:w,height:h});
  const screen=mk(960,540), g=screen.getContext("2d"),fps=15;
  const label=(s,x,y,size,color="#ffffff",weight=700)=>{
    g.fillStyle=color;g.font=weight+" "+size+"px Arial";g.fillText(s,x,y)
  };
  const teal="#6af7cc",navy="#09192b";
  function card(i,t,sub,k,N){
    g.fillStyle=navy;g.fillRect(0,0,960,540);
    label("KAGZ   /   MAÇ LABORATUVARI",24,30,16,teal);
    label(i,858,30,16,"#c0cede");
    label(t,24,70,30);
    label(sub,24,519,19,"#cedfee",500);
    g.fillStyle=teal;g.fillRect(0,536,960*(k+1)/N,4)
  }
  function panel(c,x,str,w=450){
    g.drawImage(c,x,91,w,386);
    g.fillStyle="rgba(7,20,35,0.87)";g.fillRect(x+12,104,g.measureText(str).width+28,35);
    label(str,x+23,128,17)
  }
  const bytes=a=>{let s="";for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s)};
  let chunks=[],codecData="",num=0;
  let conf={codec:"avc1.42001f",width:960,height:540,framerate:fps,bitrate:680000,latencyMode:"realtime",avc:{format:"avc"}};
  if(!(await VideoEncoder.isConfigSupported(conf)).supported)conf={...conf,codec:"vp8"};
  const enc=new VideoEncoder({output:(c,m)=>{
    if(m.decoderConfig?.description)codecData=bytes(new Uint8Array(m.decoderConfig.description));
    const buf=new Uint8Array(c.byteLength);c.copyTo(buf);chunks.push([c.type==="key",bytes(buf)])
  },error:e=>console.error(e.message)});
  enc.configure(conf);
  const write=async(key=false)=>{
    const fr=new VideoFrame(screen,{timestamp:Math.round(num++*1e6/fps)});
    enc.encode(fr,{keyFrame:key});fr.close();if(enc.encodeQueueSize>4)await enc.flush();
  };
  const game=async(v,plan,cpu,w,h)=>{
    const c=mk(w,h),m=await prepareTrial(c,()=>false,cpu,v,plan);
    m.scene.resize(w,h);
    return {c,m,draw:(t,j=false)=>{m.draw(t,window.goal?"broadcast":"boots",j);return c}}
  };
  const table=m=>m.review.shots.map(s=>{
    const {events,actions,sw}=m.inspect(s.t);
    const i=events.findIndex(e=>e.type==="shot"&&Math.abs(e.t-s.t)<0.001);
    const kick=actions.find(a=>a.variant===events[i].seq&&a.slot>0);
    const at=kick?.drive?.release??kick?.preparation?.release??s.t;
    const a=actions.find(a=>a.side!==s.side&&a.slot===0&&(a.shotSeq===events[i].seq||(a.nearMiss&&a.t+0.35>at&&a.t+0.35<s.t+1.7)));
    return {t:s.t,d:+s.distance.toFixed(1),out:events[i+1]?.type,side:s.side,kind:a?.kind,near:a?.nearMiss,at,hit:a?a.t+ACTION_LEAD[a.kind]:s.t+0.8,sw,move:a?.missMove,l:a?.reach?.lateral}
  });
  let rows=[];
  const cpu=await game("v54","balanced",true,585,500);
  const data=table(cpu.m);rows.push(["v54",data]);
  const choose=ds=>ds.filter(r=>r.near&&r.out==="miss").sort((a,b)=>a.d-b.d)[0]||ds.filter(r=>r.kind==="dive").sort((a,b)=>a.d-b.d)[0];
  const goal=r=>(r.side==="home"?!r.sw:r.sw)?1:-1;
  const cShot=choose(data);
  if(cShot){
    window.goal=goal(cShot);
    const old=mk(585,500),og=old.getContext("2d");
    let N=70;
    for(let k=0;k<N;k++){
      const t=cShot.hit-.92+Math.min(1.81,k*.032);
      window.old=true;og.drawImage(cpu.draw(t,true),0,0);
      window.old=false;cpu.draw(t,true);
      card("01 / 04","Kalecinin ilk hamlesi  ·  "+cShot.d.toFixed(1).replace(".",",")+" m",cShot.near?"Direğin dışına giden şut   /   Aynı pozisyon, aynı kamera":"İsabetli şut   /   Aynı pozisyon, aynı kamera",k,N);
      panel(old,24,"ÖNCE   /   CPU");panel(cpu.c,486,"DÜZELTME   /   CPU");await write(!k)
    }
  }
  cpu.m.scene.dispose();
  window.goal=0;
  const before=await game("v58","balanced",false,464,398),after=await game("v59","balanced",false,464,398);
  let N=48;
  for(let k=0;k<N;k++){
    const t=14.8+(Math.min(k,18)+Math.max(0,k-28)-18)*.018;
    card("02 / 04","Krampon ve top  ·  Yakın plan","Aynı top sürüşü   /   14,80. saniyede temas karesi",k,N);
    panel(before.draw(t,!k),24,"V5.8");panel(after.draw(t,!k),486,"V5.9");await write(!k);
  }
  before.m.scene.dispose();after.m.scene.dispose();
  const next=await game("v60","balanced",false,816,346);
  const latest=table(next.m);rows.push(["v60",latest]);
  const best=choose(latest)||latest.filter(x=>x.out==="save").sort((a,b)=>a.d-b.d)[0];
  if(best){
    window.goal=goal(best);N=50;
    for(let k=0;k<N;k++){
      const t=best.hit-.92+Math.min(1.81,k*.04);
      card("03 / 04","Kaleci kamerası  ·  "+best.d.toFixed(1).replace(".",",")+" m",best.near?"Yakın aut   /   Topun geçişi ve kalecinin tepkisi":"Şut ve kalecinin tepkisi   /   Ağır çekim",k,N);
      panel(next.draw(t,!k),24,"V6.0   /   WEBGL",912);await write(!k)
    }
  }
  next.m.scene.dispose();
  const second=await game("v58","direct",false,816,346);
  const ds=table(second.m);rows.push(["v58",ds]);
  const reb=second.m.review.marks.find(e=>e.kind==="rebound");
  const r=ds.find(s=>s.t===reb?.t);
  if(r){
    window.goal=goal(r);N=76;
    for(let k=0;k<N;k++){
      const t=r.hit-4.15+Math.min(5,k*.07);
      card("04 / 04","Seken top  ·  İkinci kurtarış","İlk şut, seken top ve ikinci vuruş   /   Hızlı hücum × Derin blok",k,N);
      panel(second.draw(t,!k),24,"V5.8   /   WEBGL",912);await write(!k)
    }
  }
  second.m.scene.dispose();
  await enc.flush();enc.close();
  return {rows,chunks,codecData,codec:conf.codec,num,cShot,best,r};
}
await capture();
