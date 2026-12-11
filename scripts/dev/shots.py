import sys, asyncio
from playwright.async_api import async_playwright
BASE = 'http://localhost:3000'
pages = sys.argv[1].split(',')
width = int(sys.argv[2]) if len(sys.argv) > 2 else 1366
height = int(sys.argv[3]) if len(sys.argv) > 3 else 860
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1)
        pg = await ctx.new_page()
        errs = []
        pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        for path in pages:
            await pg.goto(BASE + path, wait_until='networkidle')
            await pg.wait_for_timeout(700)
            name = path.strip('/').replace('/', '_') or 'home'
            await pg.screenshot(path=f'/tmp/shots/{name}-{width}.png', full_page='--full' in sys.argv)
        print('\n'.join(errs) or 'no console errors')
        await b.close()
asyncio.run(main())
