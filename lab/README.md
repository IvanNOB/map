# Ghost Map 3.0 LAB

Entorno de ensayo de la central logística, construido sobre el esquema, las transiciones de pedidos y el cálculo de distancias de Fleet Tracker. Tiene almacenamiento propio, ofertas persistentes y cuatro vistas: central, repartidor, seguimiento y comandos de Ghosty.

## Ejecutar localmente

Requiere Node.js 24 o superior. No requiere instalar dependencias del laboratorio.

```bash
npm run lab -- --memory
```

Abrir http://127.0.0.1:4317/ en el navegador del mismo equipo. La opción `--memory` reinicia los datos ficticios al detener el servicio. Para conservar los ensayos, ejecutar `npm run lab` (base propia en `lab/.local/ghost-map-v3.sqlite`). Para utilizar otro puerto, añadir `--port=4318`.

## Recorrido de prueba

1. En Central, crear un pedido personal, de regalo, con referencia manual, de varios locales o para retirar en el local.
2. Marcarlo listo. Ofrecerlo al repartidor elegible más cercano según distancia en línea recta y GPS fresco. Los turnos y cargas se tienen en cuenta.
3. Abrir Repartidor y elegir el perfil de ensayo que recibió la oferta. Aceptar, confirmar cada recogida, iniciar entrega, simular GPS y confirmar entrega.
4. Abrir Seguimiento y elegir el código. También existe una API de consulta por código de prueba.
5. En Ghosty IA escribir «Z resumen», «Z quién puede recoger LAB-0001», «Z ofrece LAB-0001 a Luna» o «Z estado de LAB-0001». Son comandos deterministas locales, sin modelo de IA ni voz.

Las ofertas duran 90 segundos. Un GPS de más de cinco minutos deja de ser elegible. Todos los lugares, identidades y pedidos son ficticios. El mapa comparte Leaflet, OpenStreetMap y la capa Ortoimagen IGAC 2024 con el panel original. Las coordenadas son de ensayo en Cartagena del Chairá. Las líneas indican distancia directa, no rutas viales calculadas.

## Verificación

```bash
npm run test:lab
```

Las pruebas cubren idempotencia de entrada, permisos por sesión, ofertas exclusivas, aceptación concurrente, varios locales, recogida personal, regalo, referencia manual, vencimiento, GPS antiguo, Ghosty y persistencia. El inicio local de perfiles es únicamente para simulación y no sustituye autenticación de producción.

## Límites

El servidor escucha solo en 127.0.0.1. El navegador solicita recursos cartográficos públicos de Leaflet, OSM e IGAC. No hay conexión con APIs operativas externas, WhatsApp, push real, rastreo físico ni conexión a Servicios Ghost. No se usa la base de producción. El código del servidor y los datos del laboratorio no deben desplegarse como servicio público. Antes de una futura integración se requieren autenticación real, controles de acceso, consentimiento GPS, contrato de pedidos, pruebas móviles y un plan de despliegue aprobado. La versión anterior puede utilizarse desde su rama original.

## Mapa original de Cartagena del Chairá (integración optativa)

La cartografía original se conserva exactamente en el archivo del usuario
`Mapa-Cartagena-del-Chaira.html` (8.200.261 bytes). No se incluye en Git.
En PowerShell, desde la raíz del repositorio:

```powershell
$env:GHOST_LAB_ORIGINAL_MAP = 'C:\Users\PC\Downloads\Mapa-Cartagena-del-Chaira.html'
node lab/server.js --memory --port=4321
```

Abrir http://127.0.0.1:4321/original-map y el panel de despacho en
http://127.0.0.1:4321/. La vista original recibe exclusivamente la proyección
de datos ficticios desde `/api/lab/cartography` cada tres segundos. Usa el
motor de coordenadas y el grafo vial del HTML original; las rutas se dibujan
solo cuando el motor encuentra un camino. El HTML fuente no se reescribe y
se verifica su SHA-256 antes de aplicar el adaptador en memoria. El botón
Operación del mapa original sigue siendo local y no actualiza el backend
LAB; los cambios de estado del ensayo se hacen desde el panel de despacho.
El mapa original no utiliza GPS real ni pedidos de producción en esta vista.
