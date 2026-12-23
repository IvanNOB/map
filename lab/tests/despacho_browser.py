"""Central en vivo contra un Supabase falso (datos inventados): pedidos, equipo,
invitaciones y ofertas pasan por sg_despacho. Revisa también el tamaño de celular.

Uso: GHOST_LAB_ORIGINAL_MAP=<mapa> CHROMIUM_PATH=<chrome> python3 lab/tests/despacho_browser.py [carpeta-capturas]
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, os, re, subprocess, sys, tempfile, threading
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SUPA = 'https://pljbshoffskusdvjmidv.supabase.co'
PEDIDO = '11111111-1111-4111-8111-111111111111'
CLIENTES = [{
    'codigo': 'GH-PRUEBA1', 'estado': 'preparando', 'total': 24000, 'creado_en': '2099-01-01T00:00:00Z',
    'cliente': {'modo': 'personal', 'pago': 'Transferencia', 'nombre': 'Cliente Uno', 'telefono': '3000000000',
                'barrio': 'Antioquia', 'direccion': 'Casa de rejas verdes', 'domicilio': 3000},
    'items': [{'plato': 'Hamburguesa doble', 'cantidad': 1, 'restaurante': 'Local de Prueba', 'restaurante_id': 'local-de-prueba'}],
}]
s = {'activo': True, 'punto': None, 'estado': 'preparando', 'servicio': None, 'equipo': [], 'llamadas': []}


def panel():
    return {
        'inicio': '2099-01-01T00:00:00Z', 'activo': s['activo'], 'ahora': '2099-01-01T00:10:00Z', 'entregados': 0,
        'locales': [{'id': 'local-de-prueba', 'nombre': 'Local de Prueba', 'punto': s['punto']}],
        'equipo': s['equipo'],
        'pedidos': [{'id': PEDIDO, 'codigo': 'GH-PRUEBA1', 'estado': s['estado'], 'fecha': '2099-01-01T00:00:00Z',
                     'destino': {'tipo': 'personal', 'referencia': 'Antioquia · Casa de rejas verdes'},
                     'paradas': [{'id': 'local-de-prueba', 'nombre': 'Local de Prueba', 'punto': s['punto']}],
                     'importe': 24000, 'domicilio': 3000, 'servicio': s['servicio'], 'devueltos': []}],
    }


def despacho(op, d):
    s['llamadas'].append(op)
    if op == 'panel':
        return panel()
    if op == 'local':
        s['punto'] = {'lat': d['lat'], 'lng': d['lng']}
    elif op in ('invitar', 'renovar'):
        if op == 'invitar':
            s['equipo'].append({'id': f'2222222{len(s["equipo"])}-2222-4222-8222-222222222222', 'nombre': d['alias'],
                                'vinculado': False, 'turno': False, 'avisos': False, 'punto': None, 'vence': None})
            nombre = d['alias']
        else:
            nombre = next(a['nombre'] for a in s['equipo'] if a['id'] == d['rider'])
        return {'nombre': nombre, 'clave': 'a' * 64}
    elif op == 'revocar':
        s['equipo'] = [a for a in s['equipo'] if a['id'] != d['rider']]
    elif op == 'pausa':
        s['activo'] = d['enabled']
    elif op == 'preparar':
        s['estado'] = 'preparando'
    elif op == 'listo':
        assert s['estado'] == 'preparando'
        s['estado'] = 'listo'
    elif op == 'ofrecer':
        assert s['estado'] == 'listo' and s['punto']
        s['servicio'] = {'id': '33333333-3333-4333-8333-333333333333', 'etapa': 'oferta', 'repartidor': d['rider'],
                         'vence': '2099-01-01T00:11:00Z', 'recogidas': 0, 'aviso': None}
        return {'oferta': s['servicio']['id']}
    elif op == 'retirar':
        assert d['job'] == s['servicio']['id']
        s['servicio'] = None
    return {'ok': True}


def responder(route):
    req = route.request
    url = req.url
    if '/rpc/sg_despacho' in url:
        body = json.loads(req.post_data)
        return route.fulfill(json=despacho(body['op'], body['d']))
    if '/central_ubicaciones' in url and req.method == 'GET':
        return route.fulfill(json=[{'shop': 'local-de-prueba', 'lat': 1.3355, 'lng': -74.8445}])
    if '/central_ubicaciones' in url:
        return route.fulfill(status=201, body='')
    if '/rest/v1/pedidos' in url:
        assert req.method == 'GET'
        return route.fulfill(json=CLIENTES)
    return route.fulfill(status=404, body='{}')


class Archivo(BaseHTTPRequestHandler):
    html = b''

    def do_GET(self):
        self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.end_headers()
        self.wfile.write(Archivo.html)

    def log_message(self, *a):
        pass


def revisar_celular(tab, nombre, capturas):
    ancho = tab.evaluate('document.documentElement.scrollWidth')
    assert ancho <= 360, f'{nombre}: se desborda ({ancho}px)'
    bajos = tab.evaluate("""[...document.querySelectorAll('#labDesk button,#labDesk a,#labDesk input')]
      .filter(e=>e.offsetParent&&e.getBoundingClientRect().height<44).map(e=>e.outerHTML.slice(0,80))""")
    assert not bajos, f'{nombre}: controles de menos de 44 px: {bajos}'
    if capturas:
        tab.screenshot(path=f'{capturas}/despacho-{nombre}.png')


def main():
    capturas = sys.argv[1] if len(sys.argv) > 1 else None
    salida = Path(tempfile.mkdtemp()) / 'central.html'
    subprocess.run(['node', '-e', "import('./lab/cloud.js').then(m=>process.stdout.write(m.buildCloud(process.env.GHOST_LAB_ORIGINAL_MAP)))"],
                   cwd=ROOT, check=True, stdout=open(salida, 'w'))
    Archivo.html = salida.read_bytes()
    web = ThreadingHTTPServer(('127.0.0.1', 0), Archivo)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        tab = browser.new_page(viewport={'width': 360, 'height': 780})
        errores = []
        tab.on('pageerror', lambda e: errores.append(str(e)))
        tab.add_init_script(f"window.ghostCentral={{url:'{SUPA}',anon:'publica',token:async()=>'sesion',salir:m=>{{throw Error(m)}}}}")
        tab.route(SUPA + '/**', responder)
        tab.goto(f'http://127.0.0.1:{web.server_port}/')
        expect(tab.locator('#labMode')).to_have_text('En vivo', timeout=20000)
        expect(tab.locator('#labOrder')).to_contain_text('GH-PRUEBA1', timeout=20000)
        assert 'local' in s['llamadas'], 'el local ubicado antes debe pasar al despacho compartido'
        body = tab.locator('#labBody')
        expect(body).to_contain_text('Cliente Uno')
        expect(body).not_to_contain_text('Falta ubicar')
        expect(tab.locator('#labNav')).to_have_text(re.compile('Central.*Equipo'))
        expect(tab.locator('[data-lab="new"]')).to_have_count(0)
        expect(body).to_contain_text('Nadie en turno')
        revisar_celular(tab, 'central-sin-equipo', capturas)

        tab.click('#labNav [data-lab="equipo"]')
        expect(tab.locator('#labHead h2')).to_have_text('Equipo')
        tab.fill('#labEquipo input', 'Repartidor Uno')
        tab.click('#labEquipo button')
        enlace = tab.locator('.lab-enlace input')
        expect(enlace).to_have_value('https://servicioghost.es/reparto/#alta=' + 'a' * 64)
        expect(tab.locator('#labBody')).to_contain_text('Sin entrar todavía')
        revisar_celular(tab, 'equipo-invitacion', capturas)

        # El repartidor entra en turno con GPS desde su celular.
        s['equipo'][0].update(vinculado=True, turno=True, punto={'lat': 1.3361, 'lng': -74.8437, 'hora': '2099-01-01T00:06:00Z'})
        tab.click('[data-lab="equipoCopiar"]')
        expect(tab.locator('#labBody')).to_contain_text('En turno · Ubicación de hace 4 min', timeout=8000)
        expect(tab.locator('.lab-pin.alt')).to_contain_text('Repartidor Uno')
        expect(tab.locator('.lab-pin.alt')).to_be_visible()
        revisar_celular(tab, 'equipo-ubicacion', capturas)
        tab.click('#labNav [data-lab="central"]')
        elegir = body.locator('[data-lab="choose"]')
        expect(elegir).to_contain_text('Repartidor Uno', timeout=8000)
        tab.click('#labAct [data-lab="readyOffer"]')
        expect(tab.locator('#labAct')).to_contain_text('Retirar oferta a Repartidor Uno', timeout=8000)
        assert s['llamadas'].count('listo') == 1 and 'ofrecer' in s['llamadas']
        revisar_celular(tab, 'oferta', capturas)
        tab.click('#labAct [data-lab="retirarOferta"]')
        expect(tab.locator('#labAct')).not_to_contain_text('Retirar oferta', timeout=8000)
        assert s['servicio'] is None

        tab.click('#labNav [data-lab="equipo"]')
        tab.click('[data-lab="equipoPausa"]')
        expect(tab.locator('[data-lab="equipoPausa"]')).to_have_text('Reanudar ofertas')
        tab.click('[data-lab="equipoRetirar"]')
        expect(tab.locator('[data-lab="equipoRetirar"]')).to_have_text('Confirmar retiro')
        tab.click('[data-lab="equipoRetirar"]')
        expect(tab.locator('#labBody')).to_contain_text('Todavía no hay repartidores')
        assert not errores, errores
        browser.close()
    web.shutdown()
    print('despacho_browser: ok')


if __name__ == '__main__':
    main()
