import { writeFile } from "node:fs/promises";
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
          if (!id.endsWith("/goal3d/scene.ts")) return;
          return code.replace(
            "if (boots && ball.mesh.visible)",
            `
            if (boots) {
              globalThis.dist = Infinity;
              for (const rig of [...teams.home,...teams.away]) {
                if(!rig.group.visible || rig.group.position.distanceTo(ball.mesh.position)>2)continue;
                rig.group.traverse(obj=>{
                  if(obj.name!=="Boot" || !obj.geometry)return;
                  obj.updateWorldMatrix(true,false);
                  const v = new THREE.Vector3();
                  const a = obj.geometry.attributes.position;
                  for(let i=0;i<a.count;i++) {
                    v.fromBufferAttribute(a,i).applyMatrix4(obj.matrixWorld);
                    globalThis.dist=Math.min(globalThis.dist,v.distanceTo(ball.mesh.position)-BALL_R);
                  }
                })
              }
            }
            if (boots && ball.mesh.visible)`,
          );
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
    const result = await page.evaluate(`(async () => {
      window.Worker = undefined;
      const { prepareTrial } = await import('/src/features/goal3d/trial-run.ts');
      const c=document.querySelector('canvas');
      const sheet=document.createElement('canvas');
      sheet.width=960;sheet.height=540;
      const ctx=sheet.getContext('2d');
      const data=[];
      for(const [row,version] of ['v58','v59','v60'].entries()){
        const m=await prepareTrial(c,()=>false,false,version,'balanced');
        m.scene.resize(320,180);
        const dr=m.review.marks.find(e=>e.kind==='dribble');
        const kick=m.review.shots.find(s=>s.kind==='foot');
        const pass=m.review.marks.find(e=>e.kind==='pass' && e.t>10);
        for(const [col,t] of [dr.t+0.3,m.review.contactAt(pass.t),m.review.contactAt(kick.t)].entries()){
          m.draw(t-0.05,'boots',true);
          m.draw(t,'boots',false);
          ctx.drawImage(c,col*320,row*180,320,180);
          data.push([version,t,window.dist]);
        }
        m.scene.dispose();
      }
      return [data,sheet.toDataURL('image/jpeg',0.79).split(',')[1]];
    })()`);
    // V5.8 karşılaştırma için korunur. Yeni sürümlerde aynı örneklerde
    // tek karedeki en yakın krampon yüzeyi 1,5 cm tolerans içinde kalmalı.
    for (const [version, t, gap] of result[0]) {
      if (version === "v58") continue;
      if (!Number.isFinite(gap) || Math.abs(gap) > 0.015)
        throw Error(`${version} · ${t} sn · krampon-top farkı ${gap} m`);
    }
    if (process.env.KAGZ_CONTACT_JPEG)
      await writeFile(process.env.KAGZ_CONTACT_JPEG, Buffer.from(result[1], "base64"));
    if (result[1].length < 5000) throw Error("Görüntü boş");
  } finally {
    await browser.close();
    await server.close();
  }
}

await capture();
