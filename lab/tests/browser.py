"""End-to-end check of the private original. Only synthetic data, no external services."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = Path(os.environ['GHOST_LAB_ORIGINAL_MAP']).resolve()
errors = []


def open_view(context, url, width=390, height=844):
    tab = context.new_page()
    tab.set_viewport_size({'width': width, 'height': height})
    tab.set_default_timeout(6500)
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.on('request', lambda r: errors.append('Red externa ' + r.url[:90])
           if not r.url.startswith(('file://', 'http://127.0.0.1:', 'data:', 'blob:')) else None)
    tab.goto(url)
    expect(tab.locator('#labHead h2')).to_be_visible()
    assert tab.evaluate('document.documentElement.scrollWidth<=innerWidth')
    return tab


def action(tab, key):
    return tab.locator('#labDesk [data-lab="' + key + '"]').first


def click(tab, key):
    action(tab, key).click()
    expect(tab.locator('#labDesk')).not_to_have_attribute('aria-busy', 'true')


def offline_test(browser, path):
    ctx = browser.new_context(offline=True, timezone_id='America/Bogota', has_touch=True)
    tab = open_view(ctx, path.as_uri())
    expect(action(tab, 'offer')).to_contain_text('Sol')
    expect(tab.locator('.lab-pin.home')).to_be_visible()
    expect(tab.locator('.lab-choice').first).to_contain_text('284 m')
    for width, height in [(360, 740), (390, 844), (768, 960), (1440, 900)]:
        tab.set_viewport_size({'width': width, 'height': height})
        tab.wait_for_timeout(320)
        assert tab.evaluate('document.documentElement.scrollWidth<=innerWidth')
        expect(action(tab, 'offer')).to_be_in_viewport()
        expect(tab.locator('#labStrip [data-play]')).to_be_in_viewport()
    for key in ('street', 'aerial', 'model'):
        tab.locator('#'+key).click()
        expect(tab.locator('#'+key)).to_have_attribute('aria-pressed', 'true')
    tab.locator('.labLayers').click()
    expect(tab.locator('#layers')).to_be_visible()
    tab.locator('#backOps').click()
    tab.locator('#openOps').click()
    expect(tab.locator('#day')).to_be_visible()
    tab.locator('#openOps').click()
    tab.locator('[data-play]').click()
    expect(tab.locator('#labStrip input')).to_have_value(re.compile('[0-9]{2,}'))
    tab.locator('[data-pause]').click()
    slider = tab.locator('#labStrip input')
    slider.fill('800')
    expect(slider).to_have_value('800')
    tab.locator('[data-end]').click()
    expect(action(tab, 'offer')).to_contain_text('Sol')
    tab.locator('[data-moto]').click()
    expect(tab.locator('#flight')).to_be_visible()
    tab.keyboard.press('Escape')
    expect(tab.locator('#flight')).not_to_be_visible()
    print('Mapa original, 3 capas, tarifas, simulación y moto 3D correctos', flush=True)
    tab.set_viewport_size({'width': 360, 'height': 740})
    tab.locator('#labHandle').click()
    expect(tab.locator('#labBody')).not_to_be_visible()
    tab.locator('#labHandle').click()
    click(tab, 'ghosty')
    chat = tab.locator('#labChat input')
    chat.fill('Z ¿Quién puede recoger LAB-0001?')
    chat.press('Enter')
    expect(tab.locator('#labMessages')).to_contain_text('Sol (284 m)')
    chat.fill('Z ofrece LAB-0001')
    chat.press('Enter')
    expect(tab.locator('#labMessages')).to_contain_text('bandeja de prueba de Sol')
    click(tab, 'central')
    click(tab, 'riderView')
    expect(tab.locator('#labDesk')).not_to_contain_text('Casa de prueba')
    expect(tab.locator('.lab-pin.home')).to_have_count(0)
    click(tab, 'accept')
    expect(tab.locator('#labDesk')).to_contain_text('Casa de prueba')
    for key in ('collect', 'depart'):
        click(tab, key)
    distance = tab.locator('.lab-metrics strong').first.inner_text()
    click(tab, 'move')
    expect(tab.locator('.lab-metrics strong').first).not_to_have_text(distance)
    click(tab, 'track')
    expect(tab.locator('[aria-current=step]')).to_contain_text('En camino')
    click(tab, 'driver')
    for _ in range(10):
        if action(tab, 'move').inner_text() == 'GPS':
            break
        click(tab, 'move')
    expect(tab.locator('.lab-metrics strong').first).to_have_text('0 m')
    expect(tab.locator('.lab-pin.rider')).to_contain_text('Llegó')
    expect(action(tab, 'deliver')).to_be_visible()
    for key in ('deliver', 'central'):
        click(tab, key)
    expect(tab.locator('.lab-phase')).to_have_text('Entregado')
    for scenario in ['multiple', 'manual', 'recoger', 'regalo']:
        click(tab, 'new')
        tab.locator('#labNew [name=scenario]').select_option(scenario)
        tab.locator('[form=labNew]').click()
        expect(tab.locator('#labNew')).not_to_be_visible()
        if scenario == 'recoger':
            click(tab, 'ready')
            click(tab, 'pickup')
            expect(tab.locator('.lab-phase')).to_have_text('Entregado')
        elif scenario == 'manual':
            expect(tab.locator('.lab-pin.home')).to_have_count(0)
            expect(tab.locator('#labBody')).to_contain_text('Portería')
        elif scenario == 'multiple':
            for key in ('readyOffer', 'riderView', 'accept', 'collect'):
                click(tab, key)
            expect(action(tab, 'collect')).to_contain_text('2')
            for key in ('collect', 'depart', 'deliver', 'central'):
                click(tab, key)
        else:
            expect(tab.locator('#labBody')).to_contain_text('destinatario')
            for key in ('ready', 'ghosty', 'summary', 'status', 'recommend'):
                click(tab, key)
            expect(tab.locator('#labMessages')).to_contain_text('Oferta registrada')
            for key in ('driver', 'decline', 'central'):
                click(tab, key)
            expect(tab.locator('.lab-picker strong')).to_have_text('LAB-0006')
            expect(action(tab, 'offer')).to_be_visible()
    tab.reload()
    expect(tab.locator('#labOrder option')).to_have_count(2)
    ctx.close()
    print('Portátil sin conexión, cinco escenarios, oferta, entrega, Ghosty y reinicio correctos', flush=True)


def live_test(browser, url):
    ctx = browser.new_context(timezone_id='America/Bogota')
    desk = open_view(ctx, url, 1366, 768)
    driver = open_view(ctx, url+'?repartidor=2')
    customer = open_view(ctx, url+'?seguir=LAB-0001', 360, 740)
    expect(customer.locator('#labNav')).not_to_be_visible()
    expect(driver.locator('#labDriver')).to_have_count(0)
    expect(customer.locator('.lab-pin.rider')).to_have_count(0)
    click(driver, 'sound')
    click(desk, 'offer')
    expect(action(driver, 'accept')).to_be_visible(timeout=8000)
    expect(driver.locator('#labDesk')).not_to_contain_text('Casa de prueba')
    click(driver, 'accept')
    expect(customer.locator('.lab-pin.rider')).to_be_visible(timeout=8000)
    expect(customer.locator('#labDesk')).not_to_contain_text('Casa de prueba')
    expect(desk.locator('.lab-phase')).to_have_text('Asignado', timeout=8000)
    for key in ('collect', 'depart', 'move'):
        click(driver, key)
    expect(customer.locator('[aria-current=step]')).to_contain_text('En camino', timeout=8000)
    click(driver, 'deliver')
    expect(customer.locator('.lab-pin.rider')).to_have_count(0, timeout=8000)
    expect(desk.locator('.lab-phase')).to_have_text('Entregado', timeout=8000)
    ctx.close()
    print('Servidor local, tres vistas sincronizadas, avisos y privacidad correctos', flush=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as pw:
        output = Path(directory) / 'test.html'
        subprocess.run(['node', 'lab/portable.js', ORIGINAL, output], cwd=ROOT, check=True)
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        try:
            offline_test(browser, output)
            server = subprocess.Popen(['node', 'lab/server.js', '--memory', '--port=0'], cwd=ROOT,
                                      stdout=subprocess.PIPE, text=True, encoding='utf-8',
                                      env={**os.environ, 'GHOST_LAB_ORIGINAL_MAP': str(ORIGINAL)})
            try:
                link = server.stdout.readline().strip().split()[-1] + '/'
                assert link.startswith('http://127.0.0.1:')
                live_test(browser, link)
            finally:
                server.terminate()
                server.wait(timeout=10)
        finally:
            browser.close()
            if errors:
                raise AssertionError(errors)
