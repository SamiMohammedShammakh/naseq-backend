import asyncio, re
from playwright.async_api import async_playwright
B='http://localhost:3000'; KIT='/home/claude/naseq/demo-upload-kit/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1366,'height':900}); pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(B+'/admin/login', wait_until='networkidle')
        await pg.fill('#le','owner@naseq.demo'); await pg.fill('#lp','Naseq@Owner2026'); await pg.click('#lf button'); await pg.wait_for_selector('.stats')
        await pg.goto(B+'/admin/products/new', wait_until='networkidle'); await pg.wait_for_selector('#pe')
        await pg.fill('#n','جاكيت سويدي'); await pg.fill('#sl','suede-jacket'); await pg.fill('#pr','549')
        await pg.fill('.color-row[data-i="0"] [data-f=name]','رملي')
        await pg.click('#addColor'); await pg.fill('.color-row[data-i="1"] [data-f=name]','عنابي')
        await pg.fill('#sz','S، M، L'); await pg.click('#applySizes')
        inputs = pg.locator('[data-stock]'); n = await inputs.count()
        for i in range(n): await inputs.nth(i).fill('3')
        await pg.click('#save'); await pg.wait_for_url(re.compile(r'/admin/products/\d+')); await pg.wait_for_selector('#upload')
        for color_idx,(pre) in enumerate(['sand','burgundy']):
            for role,f in [('alone',f'suede-jacket-{pre}-alone.png'),('model',f'suede-jacket-{pre}-on-model.png')]:
                await pg.set_input_files('#file', KIT+f); await pg.select_option('#role', role)
                opts = await pg.locator('#mcolor option').all(); await pg.select_option('#mcolor', index=color_idx+1)
                await pg.check('#illus'); await pg.click('#upload'); await pg.wait_for_timeout(1500)
        await pg.click('#publish'); await pg.wait_for_timeout(1200)
        await pg.screenshot(path='/tmp/shots/a10-created.png', full_page=True)
        await pg.goto(B+'/admin/galleries', wait_until='networkidle'); await pg.wait_for_timeout(500)
        await pg.click('.chip[data-tab=clothing]'); await pg.wait_for_timeout(500)
        await pg.click('[data-add]'); await pg.wait_for_timeout(200)
        cnt = await pg.locator('[data-up]').count()
        for i in range(cnt-1, 0, -1): await pg.click(f'[data-up="{i}"]'); await pg.wait_for_timeout(100)
        await pg.click('#gsave'); await pg.wait_for_timeout(600)
        await pg.goto(B+'/c/clothing', wait_until='networkidle'); await pg.wait_for_timeout(800)
        await pg.click('#clInfo .swatch >> nth=1'); await pg.wait_for_timeout(900)
        await pg.screenshot(path='/tmp/shots/a11-onmannequin.png')
        # staff denied
        ctx2 = await b.new_context(viewport={'width':1366,'height':800}); p2 = await ctx2.new_page()
        await p2.goto(B+'/admin/login'); await p2.fill('#le','staff@naseq.demo'); await p2.fill('#lp','Naseq@Staff2026'); await p2.click('#lf button'); await p2.wait_for_selector('.stats')
        await p2.goto(B+'/admin/users', wait_until='networkidle'); await p2.wait_for_timeout(500)
        await p2.screenshot(path='/tmp/shots/a12-staff-denied.png')
        print('\n'.join(errs) or 'no page errors')
        await b.close()
asyncio.run(main())
