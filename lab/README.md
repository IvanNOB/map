# Ghost Map 3.0 LAB

Central de despacho de prueba para Cartagena del Chairá. El mapa privado aporta el terreno, las calles, las restricciones de circulación, los sectores, las tarifas y las vistas 3D. El laboratorio de Fleet Tracker gestiona los pedidos y turnos ficticios con SQLite. La aplicación comercial, el rastreo operativo y los despliegues quedan fuera de este ensayo.

## Probar Servicios Ghost con el mapa y Ghosty

Este modo abre la tienda con la carta, el detalle de producto y el carrito de la vista de laboratorio de Servicios Ghost. La copia de la tienda se lee desde otra carpeta. El adaptador comprueba su contenido y el del mapa antes de iniciar. Carga ocho productos con fotos de la tienda, dos locales ficticios y un formulario de entrega que solo acepta escenarios de ensayo.

Con Node.js 24 o superior, usa una copia local de `IvanNOB/servicios-ghost` en la revisión `142f4db6a08b6b4d98278e7efea1e41f7b61be74`. Define su ubicación en la segunda variable. Desde la raíz de `IvanNOB/map`, en PowerShell, ejecuta estos comandos.

```powershell
$env:GHOST_LAB_ORIGINAL_MAP = Join-Path $env:USERPROFILE 'Downloads\Mapa-Cartagena-del-Chaira.html'
$env:GHOST_LAB_SHOP = Join-Path $env:TEMP 'GhostShop-Source-142f4db'
node lab/server.js --memory --port=4331
```

Abre [la tienda local](http://127.0.0.1:4331/). El modo tienda empieza con la bandeja vacía. Usa una base nueva en memoria incluso si se omite `--memory`. Las pestañas del mismo servidor comparten los pedidos mientras el proceso esté activo. En el HTML portátil, cada pestaña tiene su propia sesión y recargarla borra el ensayo.

1. En **Cocina Brasa**, agrega una hamburguesa, abre **Tu pedido** y confirma. Con **Para mí**, el destino ficticio se adjunta automáticamente. El mapa devuelve la tarifa del sector o explica por qué queda pendiente. También puedes probar regalo, referencia sin GPS y retiro en local.
2. En **Local**, acepta el pedido y pulsa **Ya está listo**. Si hay dos establecimientos, cada uno debe completar su preparación. La vista del local y la de cliente del operador son simulaciones dentro de la central.
3. **Ghosty** compara las rutas disponibles hasta la primera recogida. Pulsa **Ofrecer a…** para autorizar una oferta de 90 segundos. El rechazo o el vencimiento excluyen a ese candidato de la siguiente sugerencia. No se reenvía automáticamente.
4. En **Reparto**, acepta la oferta y pulsa **Ir al local**. Confirma cada recogida e inicia la entrega. Con **Ir a la entrega**, la moto avanza en pasos de hasta 100 metros por las vías del mapa. **Ver como cliente** muestra el recorrido mientras avanza. **Vista previa** solo reproduce la ruta.
5. Vuelve al reparto y confirma la entrega. La moto queda disponible, el seguimiento deja de mostrarla y la tienda indica **Entregado** con el mismo código. La recogida en local omite el reparto.

Para probar tres pestañas, abre [la bandeja de Sol](http://127.0.0.1:4331/?repartidor=2) y, una vez creado el primer pedido, [el seguimiento del cliente](http://127.0.0.1:4331/?seguir=LAB-0001). Estas ventanas reciben una respuesta limitada a su perfil. La tienda aislada intercambia solo el carrito, un identificador de ensayo, el escenario y la cotización con la central. El servidor valida productos, cantidades y transiciones. No se incluyen el catálogo comercial, las credenciales, los teléfonos ni los servicios de pago.

Para volver al laboratorio sin tienda, detén el servidor y ejecuta `Remove-Item Env:GHOST_LAB_SHOP` en esa consola.

## Central en el navegador (servicioghost.es/central)

Funciona sin computador prendido: se abre en el celular con la cuenta de administrador de la tienda.
`node lab/cloud.js <mapa.html> central.enc` (con `GHOST_CENTRAL_LLAVE`) arma la central con el mapa privado y la cifra.
El archivo cifrado va en `servicios-ghost/central/central.enc`; la llave está en la tabla `central_llave`, que solo leen
administradores, y nunca en el repositorio. Las ubicaciones de los locales se guardan en `central_ubicaciones`.
Cada celular guarda su propia copia del despacho. Los enlaces cortos de Google Maps (maps.app.goo.gl) no se pueden
leer desde el navegador: se toca el punto en el mapa o se pega el enlace largo.

## Central con pedidos reales (copia)

En Windows basta con abrir **Abrir central.bat** (en la raíz). La primera vez pide la clave secreta de Supabase y la guarda cifrada con tu usuario de Windows en `lab/.local/`. Para cambiarla: `"Abrir central.bat" -nuevaclave`.

La central puede leer los pedidos activos de la tienda (recibido, preparando y listo, de las últimas 48 horas) cada 20 segundos. Solo lee: ofrecer, recoger y entregar quedan en la copia de este computador y nunca cambian nada en la tienda. Los repartidores siguen siendo los de prueba hasta conectar la app real.

```powershell
$env:GHOST_LAB_ORIGINAL_MAP = Join-Path $env:USERPROFILE 'Downloads\Mapa-Cartagena-del-Chaira.html'
$env:GHOST_REAL_URL = 'https://pljbshoffskusdvjmidv.supabase.co'
$env:GHOST_REAL_KEY = '<clave secreta de Supabase: Project Settings > API Keys>'
node lab/server.js --port=4327
```

- Sin `--memory` la copia se guarda en `lab/.local/ghost-map-v3-real.sqlite`, así los locales ubicados no se pierden al reiniciar.
- La clave solo va en esa consola. No la escribas en archivos del repositorio ni la compartas.
- Los locales con ficha en Google Maps ya vienen ubicados desde `lab/locales.json` (13 de 23 el 23 de diciembre). Un punto ajustado a mano en la central no se pisa.
- Para los demás, pega el enlace de Google Maps del local (Compartir en su ficha) y toca **Usar enlace**. Solo se aceptan enlaces de Google.
- Un local que todavía no está en el mapa aparece con **Ubicar**: tócalo y luego toca el punto del local. Queda guardado para los próximos pedidos.
- La entrega se ubica en el centro del barrio que escribió el cliente cuando coincide con un barrio del mapa, marcada como aproximada. Si no coincide, se usa la dirección escrita.
- Un pedido que deja de estar activo en la tienda se cierra en la copia si nadie lo había tomado.
- Prueba: `python3 lab/tests/real_browser.py` usa una tienda falsa con datos inventados y comprueba que la tienda solo recibe lecturas.

## Abrir la central con el mapa original

Usa Node.js 24 o superior. En PowerShell, desde la raíz del repositorio, ejecuta lo siguiente.

```powershell
$env:GHOST_LAB_ORIGINAL_MAP = Join-Path $env:USERPROFILE 'Downloads\Mapa-Cartagena-del-Chaira.html'
node lab/server.js --memory --port=4327
```

Abre [la central](http://127.0.0.1:4327/) en el mismo equipo. Funciona sin instalar dependencias adicionales. Puedes abrir [la bandeja de Sol](http://127.0.0.1:4327/?repartidor=2) y [el seguimiento de LAB-0001](http://127.0.0.1:4327/?seguir=LAB-0001) en otras ventanas del mismo navegador. El perfil de seguimiento recibe el estado y la moto asignada mientras dure la entrega. Los cambios aparecen en las vistas abiertas y visibles tras una consulta periódica de unos dos segundos. Activa el altavoz del repartidor para un aviso sonoro dentro de la aplicación.

El servidor verifica el SHA-256 del HTML privado antes de adaptar una copia en memoria. El original permanece intacto y se excluye del repositorio. Las preferencias locales del mapa de prueba usan claves separadas. `/original-map` abre la misma vista y `/panel` conserva el panel anterior. Sin `GHOST_LAB_ORIGINAL_MAP`, el inicio abre ese panel alternativo de Leaflet. Solo ese panel necesita recursos externos de unpkg, OSM e IGAC y calcula la proximidad en línea recta.

Con `--memory` la sesión dura hasta detener el proceso. Sin esa opción el servidor conserva los ensayos en `lab/.local/ghost-map-v3.sqlite`. El servidor solo escucha en la dirección de bucle local y rechaza el entorno `production`.

## Ensayar una entrega

1. En **Central**, selecciona LAB-0001 o crea un pedido personal, un regalo, dos recogidas, una referencia manual sin GPS o un retiro en el local. El destino procede del escenario elegido. Un retiro en local se completa en la central.
2. Revisa la ruta, el tiempo estimado y la tarifa del sector. El mapa ordena los repartidores elegibles por coste de la ruta hasta la recogida. La lista tiene en cuenta las calles y los cierres guardados en esta copia. No incluye tráfico real. Puedes escoger otro repartidor.
3. Pulsa **Ofrecer** o **Listo y ofrecer**. La segunda opción confirma la preparación y crea la oferta en una sola transacción. Si falla la oferta, se conserva el estado anterior. La oferta caduca a los 90 segundos. Una señal de más de cinco minutos queda fuera de las sugerencias hasta renovarla.
4. En **Repartidor**, acepta o devuelve la oferta. La dirección de entrega aparece solo al aceptar y se oculta al finalizar. Confirma cada recogida antes de iniciar la entrega. **Avanzar** mueve la moto simulada hasta 100 metros por la ruta de la vista original. **Confirmar entrega** cierra el pedido y deja al repartidor disponible.
5. **Simular ruta** permite pausar y recorrer el trazado sin modificar el pedido. **Moto 3D** usa el visor nativo para un tramo. La cámara y los avisos son independientes del estado de entrega.
6. En **Seguimiento** consulta el progreso. En **Ghosty** prueba «Z resumen», «Z quién puede recoger LAB-0001», «Z estado de LAB-0001» o «Z ofrece LAB-0001 a Sol». El despacho cartográfico usa la ruta vial al resolver una oferta sin nombre. Los comandos son locales y deterministas.

## Generar el HTML portátil

Con `GHOST_LAB_SHOP` definida, el mismo generador incluye la tienda en el HTML. Usa un nombre nuevo como `Ghost_Servicios_LAB.html` para conservar la versión anterior.

Instala las dependencias ya fijadas en el repositorio para disponer de `sql.js`. Elige un nombre de salida nuevo fuera del repositorio.

```powershell
npm ci --ignore-scripts
node lab/portable.js $env:GHOST_LAB_ORIGINAL_MAP "$env:USERPROFILE\Downloads\Ghost_Map_3_LAB.html"
```

Abre el HTML descargado en un navegador Chromium con JavaScript habilitado. El archivo contiene la cartografía privada y el motor de datos de ensayo. No lo publiques ni lo agregues al repositorio. Cada apertura tiene su propia base en memoria, aislada del servidor y de otras pestañas. Al recargar se restauran los dos pedidos de ejemplo. Las opciones de mapa pueden conservarse en el almacenamiento local del navegador.

## Verificación

Para comprobar la integración con la tienda, conserva ambas variables, instala Playwright para Python y usa Chromium. La prueba opcional del generador se activa al definir `GHOST_LAB_SHOP`. La prueba de navegador de la tienda usa la versión sin conexión y tres pestañas locales.

```bash
npm run test:lab
python lab/tests/shop_browser.py
```

Para el modo sin tienda, quita la variable `GHOST_LAB_SHOP`.

```bash
npm run test:lab
```

Las pruebas automatizadas cubren idempotencia, permisos, concurrencia, turnos, vencimientos, pasos simulados, retorno de ofertas, tipos de pedido, seguimiento, comandos y persistencia. El ensayo adicional en navegador requiere el HTML original, `sql.js`, Playwright para Python y Chromium. Se puede especificar `CHROMIUM_PATH` si el navegador ya está instalado.

```bash
python lab/tests/browser.py
```

La prueba genera un archivo temporal, abre las vistas sin conexión, comprueba la llegada a cero metros y usa un servidor local efímero para validar tres pestañas sincronizadas. No se incluyen pedidos ni teléfonos reales.

## Límites

Los perfiles se seleccionan libremente para ensayar. Las sesiones restringen los datos devueltos por perfil y no acreditan la identidad de un usuario real. Se deshabilitan la geolocalización física y las conexiones entre dispositivos en el mapa adaptado. No hay notificaciones push, voz, modelo generativo, WhatsApp ni intercambio de pedidos con la web comercial. No expongas el servidor ni el HTML privado a Internet.
