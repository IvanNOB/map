"""Integration checks. The two private sources stay outside this repository."""
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import expect, sync_playwright
from browser import ROOT, ORIGINAL, open_view, action, click, errors


def submit(tab, shop, item, scenario='personal'):
    frame = tab.frame_locator('#labStore iframe')
    frame.locator('.card[data-rest="'+shop+'"]').click()
    frame.locator('button[data-item="'+item+'"]').click()
    frame.locator('[data-opc-add]').click()
    frame.locator('#cartBar').click()
    frame.locator('#deliveryDemo').select_option(scenario)
    expect(frame.locator('#submitDemo')).to_be_visible()
    assert frame.locator('body').evaluate('b=>b.scrollWidth<=innerWidth')
    frame.locator('#submitDemo').click()
    expect(tab.locator('#labStore')).to_be_hidden()
    expect(action(tab, 'prepare')).to_be_visible()


def private_file(browser, url):
    ctx = browser.new_context(offline=True, timezone_id='America/Bogota', has_touch=True)
    tab = open_view(ctx, url, 360, 740)
    expect(tab.locator('#labStore iframe')).to_have_attribute('sandbox', 'allow-scripts')
    expect(tab.locator('#labOrder')).to_have_count(0)
    submit(tab, 'brasa', 'burger')
    expect(tab.locator('#labBody')).to_contain_text('Hamburguesa clásica')
    expect(tab.locator('.lab-phase')).to_have_text('Recibido')
    expect(tab.locator('.lab-pin.home')).to_be_visible()
    click(tab, 'prepare')
    expect(tab.locator('.lab-phase')).to_have_text('En preparación')
    click(tab, 'prepare')
    expect(action(tab, 'recommend')).to_contain_text('Sol')
    expect(tab.locator('#labBody')).to_contain_text('284 m')
    for step in ['recommend', 'riderView', 'decline']:
        click(tab, step)
    expect(action(tab, 'recommend')).to_contain_text('Luna')
    expect(tab.locator('#labNav b')).to_have_count(0)
    for step in ['recommend', 'riderView', 'accept', 'drive']:
        click(tab, step)
    expect(action(tab, 'collect')).to_be_visible(timeout=16000)
    for step in ['collect', 'depart', 'drive', 'track']:
        click(tab, step)
    expect(tab.locator('[aria-current=step]')).to_contain_text('En camino')
    expect(tab.locator('.lab-pin.rider')).to_contain_text('Llegó', timeout=20000)
    for step in ['riderView', 'deliver', 'track']:
        click(tab, step)
    expect(tab.locator('[aria-current=step]')).to_have_text('Entregado')
    expect(tab.locator('.lab-pin.rider')).to_have_count(0)
    click(tab, 'store')
    expect(tab.locator('#shopStatus')).to_contain_text('LAB-0001 · Entregado')
    submit(tab, 'miga', 'ham', 'recoger')
    expect(tab.locator('.lab-pin.home')).to_have_count(0)
    for step in ['prepare', 'prepare', 'pickup', 'track']:
        click(tab, step)
    expect(tab.locator('[aria-current=step]')).to_contain_text('Retirado')
    tab.reload()
    expect(tab.locator('#shopStatus')).to_be_hidden()
    expect(tab.locator('#labOrder')).to_have_count(0)
    ctx.close()
    print('Tienda sin red, devolución, segunda opción, ruta, seguimiento, retiro y reinicio correctos', flush=True)


def local_tabs(browser, url):
    ctx = browser.new_context(timezone_id='America/Bogota')
    desk = open_view(ctx, url, 1440, 900)
    driver = open_view(ctx, url+'?repartidor=2')
    expect(driver.locator('#labStore')).to_have_count(0)
    submit(desk, 'brasa', 'burger')
    customer = open_view(ctx, url+'?seguir=LAB-0001', 360, 740)
    expect(customer.locator('#labStore')).to_have_count(0)
    expect(customer.locator('#labBody')).to_contain_text('Recibido')
    click(desk, 'prepare')
    expect(customer.locator('#labBody')).to_contain_text('En preparación', timeout=8500)
    click(desk, 'prepare')
    click(desk, 'recommend')
    expect(action(driver, 'accept')).to_be_visible(timeout=8500)
    expect(driver.locator('#labBody')).not_to_contain_text('Casa de prueba')
    click(driver, 'accept')
    expect(driver.locator('#labBody')).to_contain_text('Casa de prueba')
    click(driver, 'drive')
    expect(customer.locator('.lab-pin.rider')).to_be_visible(timeout=8500)
    expect(action(driver, 'collect')).to_be_visible(timeout=15000)
    for step in ['collect', 'depart', 'drive']:
        click(driver, step)
    expect(customer.locator('[aria-current=step]')).to_contain_text('En camino', timeout=8500)
    expect(action(driver, 'deliver')).to_be_visible(timeout=20000)
    click(driver, 'deliver')
    expect(customer.locator('#labBody')).to_contain_text('Entrega completada', timeout=8500)
    expect(customer.locator('.lab-pin.rider')).to_have_count(0)
    desk.locator('#toStore').click()
    expect(desk.locator('#shopStatus')).to_contain_text('LAB-0001 · Entregado', timeout=8500)
    ctx.close()
    print('Tienda, cocina, Ghosty, reparto y seguimiento local sincronizados en tres pestañas', flush=True)


if __name__ == '__main__':
    if not os.environ.get('GHOST_LAB_SHOP'):
        raise ValueError('Indica la carpeta de ensayo en GHOST_LAB_SHOP.')
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        portable = Path(tmp)/'demo.html'
        subprocess.run(['node', 'lab/portable.js', ORIGINAL, portable], cwd=ROOT, check=True)
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        try:
            private_file(browser, portable.as_uri())
            server = subprocess.Popen(['node', 'lab/server.js', '--memory', '--port=0'], cwd=ROOT,
                                      stdout=subprocess.PIPE, text=True, encoding='utf-8')
            try:
                address = server.stdout.readline().strip().split()[-1]+'/'
                assert address.startswith('http://127.0.0.1:')
                local_tabs(browser, address)
            finally:
                server.terminate()
                server.wait(timeout=10)
            assert not errors, errors
        finally:
            browser.close()
