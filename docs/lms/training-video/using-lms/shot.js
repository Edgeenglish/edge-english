const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
for(const id of ['next','diff']){await p.goto('file://'+process.argv[2]+'?c='+id);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:process.argv[3]+'/'+id+'.png'});}
await b.close()})()
