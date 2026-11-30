const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
  const css=path.join(os.tmpdir(),'widget-ci.css');
  execFileSync(process.execPath,[require.resolve('tailwindcss/lib/cli.js'),'-i','src/app/globals.css','-o',css],{stdio:'pipe'});
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [344,882]){
      const page=await browser.newPage({viewport:{width,height:870}});
      const actions=[];
      const data={bank:{savings:[],direct:[],lastSync:null},snapshot:{generatedAt:'2026-11-29T12:00:00Z',items:[{id:'savings',title:'Zakelijk spaarsaldo',value:'Nog niet ingesteld'}]},prefs:{},devices:[],plans:[]};
      await page.route('https://widget.test/**',async route=>{
        const p=new URL(route.request().url()).pathname;
        if(p==='/app.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(process.argv[2])});
        if(p==='/app.css')return route.fulfill({contentType:'text/css',body:fs.readFileSync(css)});
        if(p==='/api/widgets/manage'){
          assert.equal(route.request().headers().authorization,'Bearer fixture');
          const a=route.request().postDataJSON();
          if(a)actions.push(a);
          return route.fulfill({json:a?.action==='pair'?{code:'fixturecode',expires:Date.now()+300000}:data});
        }
        return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app.css"><main id="root" class="bg-black p-4"></main><script src="/app.js"></script>'});
      });
      await page.goto('https://widget.test/');
      await page.getByRole('button',{name:'Koppelcode maken'}).click();
      await page.getByText('fixturecode').waitFor();
      await page.getByLabel('Knab-IBAN of 8-cijferig spaarnummer').fill('12345678');
      await page.getByLabel('Naam',{exact:true}).fill('Reserve');
      await page.getByLabel('Beginsaldo (€)').fill('123.45');
      await page.getByRole('button',{name:'Spaarrekening toevoegen'}).click();
      await page.getByText('Opgeslagen.').waitFor();
      assert(actions.some(x=>x.action==='add'&&x.cents===12345&&x.iban==='12345678'));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'Horizontale overflow op '+width);
      await page.close();console.log('Widgetbeheer getest bij '+width+' CSS-pixels');
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});