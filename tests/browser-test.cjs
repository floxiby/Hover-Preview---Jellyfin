// Run with Playwright available: node tests/browser-test.cjs
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'config.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'hover-preview.js'), 'utf8');

(async () => {
    const browser = await chromium.launch({ ...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}), args: ['--no-sandbox'] });
    try {
        const page = await browser.newPage({viewport:{width:1280,height:800}});
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => route.fulfill({ status: 200, body: '', contentType:'text/html' }));
        await page.goto('https://mock.jellyfin.test/web/index.html');
        await page.evaluate(() => {
            const id = 'a'.repeat(32), second = 'b'.repeat(32);
            const rules = { languageOrder: ['fr','original','en','other'], globalBlocked: [] };
            const list = [
                {id,title:'Film sans BA',type:'Movie',year:2024,libraries:['Films'],trailers:[],status:'missing',hasManual:false,itemBlocked:[]},
                {id:second,title:'Série avec BA',type:'Series',year:2025,libraries:['Séries'],trailers:[{key:'youtube:gRZe0nyex-U',source:'native',provider:'youtube',url:'https://www.youtube.com/watch?v=gRZe0nyex-U',name:'Trailer',language:'other',status:'available',blockedBy:null}],status:'available',hasManual:false,itemBlocked:[]}
            ];
            window.mockRequests = [];
            window.ApiClient = {
                getUrl: (p,q) => 'https://mock.jellyfin.test/' + p + (q?'?'+new URLSearchParams(q):''),
                serverId: () => 'server',
                getJSON: async url => {
                    mockRequests.push(url);
                    if (url.endsWith('settings')) return structuredClone(rules);
                    if (url.includes('/scan?')) return {items:structuredClone(list),total:list.length};
                    if (url.endsWith('/audit')) return structuredClone(list.find(x=>url.includes(x.id)));
                    throw Error('unexpected GET '+url);
                },
                ajax: async ({url,data}) => {
                    const d = JSON.parse(data); mockRequests.push({url,d});
                    if (url.endsWith('settings')) {rules.languageOrder=d.order;return {ok:true};}
                    const row = list.find(x=>url.includes(x.id));
                    if (url.endsWith('/manual')) {
                        row.hasManual=!!d.url; row.trailers=d.url?[{key:'youtube:gRZe0nyex-U',source:'manual',provider:'youtube',url:d.url,name:'URL manuelle',language:d.language,status:'available',blockedBy:null}]:[];
                        row.status=d.url?'available':'missing';
                    } else if (url.endsWith('/block')) {
                        if(d.scope==='global') rules.globalBlocked=d.blocked?[d.key]:[];
                        for(const r of list) if(r===row||d.scope==='global') for(const c of r.trailers) if(c.key===d.key) {c.blockedBy=d.blocked?d.scope:null;r.status=d.blocked?'blocked':'available';}
                    }
                    return {ok:true};
                },
                getPluginConfiguration: async () => ({DelayMs:1234}),
                updatePluginConfiguration: async (id,c) => {window.savedConfig=c;return {};}
            };
            window.Dashboard={showLoadingMsg(){},hideLoadingMsg(){},processPluginConfigurationUpdateResult(){}};
        });
        await page.setContent(html);
        await page.locator('#HoverPreviewConfigPage').evaluate(el=>el.dispatchEvent(new Event('pageshow')));
        await page.waitForFunction(()=>document.querySelector('#hpDelayMs').value==='1234');
        await page.locator('#hpDelayMs').fill('620');
        await page.locator('#hpConfigForm button[type=submit]').click();
        await page.waitForFunction(()=>window.savedConfig?.DelayMs===620);
        await page.getByRole('button',{name:'Gestion des bandes-annonces'}).click();
        await page.getByRole('button',{name:'Lancer l’analyse'}).click();
        await page.waitForFunction(()=>document.querySelector('#hpAuditStatus').textContent.startsWith('Analyse terminée'));
        assert.equal(await page.locator('.hp-audit-row').count(),1);
        assert.equal(await page.locator('.hp-row-title').innerText(),'Film sans BA (2024)\nFilm · Films');
        await page.getByRole('button',{name:'Gérer',exact:true}).click();
        await page.locator('.hp-edit input').fill('https://www.youtube.com/watch?v=gRZe0nyex-U');
        await page.getByRole('button',{name:'Enregistrer l’URL'}).click();
        await page.waitForFunction(()=>document.querySelector('#hpAuditStatus').textContent.startsWith('URL enregistrée'));
        assert.equal(await page.locator('.hp-audit-row').count(),0);
        await page.locator('#hpAuditFilter').selectOption('all');
        assert.equal(await page.locator('.hp-audit-row').count(),2);
        // Select the row again (filters reset the expansion).
        await page.locator('.hp-audit-row').first().getByRole('button',{name:'Gérer',exact:true}).click();
        page.once('dialog', d=>d.accept());
        await page.getByRole('button',{name:'Bloquer globalement'}).click();
        await page.waitForFunction(()=>document.querySelector('#hpAuditStatus').textContent.startsWith('Blocage mis à jour'));
        assert.equal(await page.locator('.hp-row-status [data-status=blocked]').count(),2);
        await page.locator('#hpAuditFilter').selectOption('blocked');
        assert.equal(await page.locator('.hp-audit-row').count(),2);
        await page.locator('#hpAuditLibrary').selectOption('Séries');
        assert.equal(await page.locator('.hp-audit-row').count(),1);
        await page.getByText('Priorité des langues',{exact:true}).click();
        await page.getByRole('button',{name:'Monter Version originale'}).click();
        await page.getByRole('button',{name:'Enregistrer l’ordre'}).click();
        await page.waitForFunction(()=>document.querySelector('#hpAuditStatus').textContent.startsWith('Ordre des langues enregistré'));
        assert.equal(await page.locator('#hpLanguages div').first().locator('span').innerText(),'Version originale');
        assert.deepEqual(errors,[]);
        console.log('OK admin: interface settings, scan, default anomalies, manual URL, global block, filters, language order.');

        const hover = await browser.newPage({viewport:{width:1000,height:800}});
        const hoverErrors = [];
        hover.on('pageerror',e=>hoverErrors.push(e.message));
        await hover.route('**/*',route=>route.fulfill({status:200,body:'',contentType:'text/html'}));
        await hover.goto('https://mock.jellyfin.test/web/index.html');
        await hover.setContent('<div class="card" data-id="'+ 'a'.repeat(32)+'" data-type="Movie" style="width:160px;height:220px;background:gray">Film</div>');
        await hover.evaluate(()=>{
            window.__hoverPreviewConfig={DelayMs:0,TrailerDelayMs:50,CloseDelayMs:100,YouTube:false};
            window.ApiClient={
                getCurrentUserId:()=> 'u',accessToken:()=> 'token',serverAddress:()=>location.origin,
                getItem:async()=>({Id:'a'.repeat(32),Name:'Film',Type:'Movie',Overview:'Synopsis'}),
                getJSON:async()=>[{provider:'youtube',url:'https://www.youtube.com/watch?v=gRZe0nyex-U'}]
            };
        });
        await hover.addScriptTag({content:script});
        await hover.locator('.card').hover();
        await hover.waitForSelector('#shp-popup');
        await hover.waitForTimeout(300);
        assert.equal(await hover.locator('#shp-popup .shp-trailer').isVisible(),false);
        await hover.mouse.move(900,700);
        await hover.waitForSelector('#shp-popup',{state:'detached'});
        assert.deepEqual(hoverErrors,[]);
        console.log('OK hover: disabled YouTube hides trailer; popup opens and closes.');
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
