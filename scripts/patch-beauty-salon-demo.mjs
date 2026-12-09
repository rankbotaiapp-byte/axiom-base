import fs from "node:fs";

const filePath = new URL("../public/demos/beauty-salon/index.html", import.meta.url);
let s = fs.readFileSync(filePath, "utf8");
s = s.replace(/<img src="data:image[^"]+"/, '<img id="heroPoster" src="/media/beauty-salon-default-hero-image.png" alt=""');
if (!s.includes('id="heroVid"')) {
  s = s.replace(
    '<canvas id="fx"',
    '<video id="heroVid" muted loop playsinline preload="metadata" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center;opacity:0;transition:opacity .45s ease;z-index:1"></video><canvas id="fx"',
  );
}
s = s.replace('"phone": "5415550123"', '"phone": "5415550198"');
s = s.replace('"title": "Beauty Salon"', '"title": "Luxe Studio Salon"');
const heroVidInit = `
const QS_HERO=new URLSearchParams(location.search);
const PLAY_HERO=QS_HERO.get('play')==='1'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
const HPOSTER='/media/beauty-salon-default-hero-image.png';
const HLOOP='/media/beauty-salon-default-hero.mp4';
const heroVid=document.getElementById('heroVid');
if(heroVid&&PLAY_HERO){
  heroVid.src=HLOOP;heroVid.poster=HPOSTER;
  heroVid.addEventListener('canplay',()=>{heroVid.style.opacity='1';},{once:true});
  heroVid.play().catch(()=>{});
}
`;
if (!s.includes("HLOOP='/media/beauty-salon-default-hero.mp4'")) {
  s = s.replace("const CONFIG = {", `${heroVidInit}\nconst CONFIG = {`);
}
s = s.replace(
  '$("#title").textContent=C.title;',
  "const _bn=QS_HERO.get('business')||QS_HERO.get('biz')||QS_HERO.get('b');$('#title').textContent=_bn?decodeURIComponent(_bn.replace(/\\+/g,' ')):C.title;",
);
fs.writeFileSync(filePath, s);
console.log("patched beauty-salon demo, bytes:", s.length);