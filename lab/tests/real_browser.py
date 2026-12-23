"""Central con pedidos reales en modo copia, contra una tienda falsa (datos inventados).

Uso: GHOST_LAB_ORIGINAL_MAP=<mapa> CHROMIUM_PATH=<chrome> python3 lab/tests/real_browser.py
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, os, subprocess, tempfile, threading, time, urllib.request
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PEDIDOS = [{
    'codigo': 'GH-PRUEBA1', 'estado': 'listo', 'total': 24000, 'creado_en': '2099-01-01T00:00:00Z',
    'cliente': {'modo': 'personal', 'pago': 'Transferencia', 'nombre': 'Cliente Uno', 'telefono': '3000000000',
                'barrio': 'Barrio Antioquia', 'direccion': 'Casa de rejas verdes', 'domicilio': 3000, 'notas': 'Sin cebolla'},
    'items': [{'plato': 'Hamburguesa doble', 'cantidad': 1, 'restaurante': 'Local de Prueba', 'restaurante_id': 'local-de-prueba'}],
}]
metodos = []


class Tienda(BaseHTTPRequestHandler):
    def do_GET(self):
        metodos.append('GET')
        body = json.dumps(PEDIDOS).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)

    def do_POST(self):
        metodos.append('POST'); self.send_response(405); self.end_headers()
    do_PATCH = do_DELETE = do_PUT = do_POST

    def log_message(self, *a):
        pass


def main():
    tienda = ThreadingHTTPServer(('127.0.0.1', 0), Tienda)
    threading.Thread(target=tienda.serve_forever, daemon=True).start()
    datos = tempfile.mkdtemp()
    env = {**os.environ, 'GHOST_REAL_URL': f'http://127.0.0.1:{tienda.server_port}', 'GHOST_REAL_KEY': 'falsa'}
    env.pop('GHOST_LAB_SHOP', None)
    server = subprocess.Popen(['node', 'lab/server.js', '--memory', '--port=4341'], cwd=ROOT, env=env,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen('http://127.0.0.1:4341/'); break
            except Exception:
                time.sleep(0.2)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
            tab = browser.new_page(viewport={'width': 360, 'height': 780})
            errores = []
            tab.on('pageerror', lambda e: errores.append(str(e)))
            tab.goto('http://127.0.0.1:4341/')
            expect(tab.locator('#labHead h2')).to_have_text('Despacho', timeout=20000)
            expect(tab.locator('#labOrder')).to_contain_text('GH-PRUEBA1', timeout=20000)
            body = tab.locator('#labBody')
            expect(body).to_contain_text('Falta ubicar en el mapa: Local de Prueba')
            expect(body.locator('input[name=gmaps]')).to_be_visible()
            assert body.locator('input[name=gmaps]').bounding_box()['height'] >= 44
            expect(body).to_contain_text('Cliente Uno')
            expect(body.locator('a[href="tel:+573000000000"]')).to_be_visible()
            expect(body.locator('a[href^="https://wa.me/573000000000"]')).to_be_visible()
            expect(body).to_contain_text('$24.000')
            boton = tab.locator('#labAct [data-lab=pin]')
            expect(boton).to_have_text('Ubicar Local de Prueba')
            assert boton.bounding_box()['height'] >= 44
            boton.click()
            expect(tab.locator('#guide')).to_contain_text('Toca dónde queda Local de Prueba')
            caja = tab.locator('#map').bounding_box()
            tab.mouse.click(caja['x'] + caja['width'] * 0.5, caja['y'] + caja['height'] * 0.45)
            expect(body).not_to_contain_text('Falta ubicar', timeout=10000)
            expect(body).to_contain_text('Recogida')
            expect(tab.locator('#labAct')).to_contain_text('Ofrecer a', timeout=10000)
            assert tab.evaluate('document.documentElement.scrollWidth') <= 362
            assert not errores, errores
            browser.close()
        assert metodos and set(metodos) == {'GET'}, metodos
        print('Pedidos reales en copia: datos del cliente, ubicar local, ruta y oferta correctos; la tienda solo recibió lecturas')
    finally:
        server.terminate(); tienda.shutdown()


if __name__ == '__main__':
    main()
