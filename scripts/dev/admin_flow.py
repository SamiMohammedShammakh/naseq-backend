import asyncio, re
from playwright.async_api import async_playwright
B='http://localhost:3000'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1366,'height':900})
        pg = await ctx.new_page(); errs=[]
        pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type=='error' else None)
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        await pg.goto(B+'/admin', wait_until='networkidle')
        await pg.screenshot(path='/tmp/shots/a0-login.png')
        await pg.fill('#le','owner@naseq.demo'); await pg.fill('#lp','Naseq@Owner2026'); await pg.click('#lf button')
        await pg.wait_for_selector('.stats'); await pg.wait_for_timeout(400)
        await pg.screenshot(path='/tmp/shots/a1-overview.png')
        for path,name in [('/admin/products','a2-products'),('/admin/products/4','a3-edit'),('/admin/galleries','a4-gal'),('/admin/orders','a5-orders'),('/admin/orders/1','a6-order'),('/admin/settings','a7-settings'),('/admin/users','a8-users'),('/admin/audit','a9-audit')]:
            await pg.evaluate(f"history.pushState({{}},'','{path}'); dispatchEvent(new PopStateEvent('popstate'))")
            await pg.wait_for_timeout(900)
            await pg.screenshot(path=f'/tmp/shots/{name}.png', full_page=name in ('a3-edit',))
        print('\n'.join(errs) or 'no console errors')
        await b.close()
asyncio.run(main())
