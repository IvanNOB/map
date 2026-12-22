# Ghost Map 3.0 LAB

Central de despacho de prueba para Cartagena del Chairá. El mapa privado aporta el terreno, las calles, las restricciones de circulación, los sectores, las tarifas y las vistas 3D. El laboratorio de Fleet Tracker gestiona los pedidos y turnos ficticios con SQLite. La aplicación comercial, el rastreo operativo y los despliegues quedan fuera de este ensayo.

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

Instala las dependencias ya fijadas en el repositorio para disponer de `sql.js`. Elige un nombre de salida nuevo fuera del repositorio.

```powershell
npm ci --ignore-scripts
node lab/portable.js $env:GHOST_LAB_ORIGINAL_MAP "$env:USERPROFILE\Downloads\Ghost_Map_3_LAB.html"
```

Abre el HTML descargado en un navegador Chromium con JavaScript habilitado. El archivo contiene la cartografía privada y el motor de datos de ensayo. No lo publiques ni lo agregues al repositorio. Cada apertura tiene su propia base en memoria, aislada del servidor y de otras pestañas. Al recargar se restauran los dos pedidos de ejemplo. Las opciones de mapa pueden conservarse en el almacenamiento local del navegador.

## Verificación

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
