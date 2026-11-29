# Despacho de Servicio Ghost

Capturas tomadas en Edge con una base SQLite temporal, un restaurante, un repartidor y pedidos de prueba. La vista móvil del navegador tiene 390 × 844 píxeles. Las imágenes de referencia del encargo son diseños ilustrativos.

| Pantalla | Captura |
| --- | --- |
| Despacho | [Pedidos, mapa y comunicación](01-despacho.png) |
| Crear pedido | [Formulario de despacho](02-nuevo-pedido.png) |
| Repartidores | [Disponibilidad e historial GPS](03-flota.png) |
| Reportes | [Tarifas y entregas](04-reportes.png) |
| Restaurantes | [Tablero por establecimiento](05-restaurantes.png) |
| Administración móvil | [Vista de despacho en el celular](06-admin-movil.png) |
| Repartidor | [Turno y consentimiento](07-repartidor.png) |

## Verificación

Ejecutar `npm ci` y `npm test` con Node 22 o posterior en una copia de pruebas. La suite ejecuta los casos de protocolo y persistencia GPS, el recorrido HTTP de un pedido y la restauración con Firestore simulado. GitHub Actions repite el recorrido con un servicio PostgreSQL 16 temporal. Para repetir el recorrido visual, definir `GHOST_QA_BROWSER` con la ruta al ejecutable de Edge o Chromium, `GHOST_QA_PLAYWRIGHT` con la ruta absoluta al módulo index.mjs de playwright-core y `GHOST_QA_SCREENSHOTS` con la carpeta de salida. Ejecutar `node tests/operations-e2e.mjs`.

En los reportes el día empieza a medianoche en Colombia. El filtro se aplica a la creación del pedido. Las tarifas corresponden a los pedidos entregados del período. El cierre de caja tiene su propio selector de fecha. La clasificación de zonas usa el destino geolocalizado y, cuando se superponen áreas, asigna la zona de menor radio. El historial GPS permite reproducir hasta 1.000 capturas de las últimas 24 horas. Las líneas unen mediciones y los tramos entre ellas pueden diferir de la vía recorrida.

Los horarios, productos, promociones y estados que administra el tablero pertenecen al despacho. La imagen opcional se incorpora mediante un enlace HTTPS. El catálogo comercial se gestiona en su propia aplicación.

## Android de pruebas

La ejecución «APK de pruebas de despacho» entrega dos archivos ZIP con APK de depuración firmadas. Los identificadores de paquete terminan en `.qa`. El servidor de pruebas se alcanza en `localhost:39854` desde el teléfono mediante `adb reverse tcp:39854 tcp:39854`. El servidor que atiende ese puerto debe ser una instancia aislada con SQLite temporal y cuentas sintéticas. Las compilaciones habituales conservan su configuración. La prueba física pendiente requiere consentimiento, permiso de ubicación, un recorrido con pantalla bloqueada, desconexión y reconexión de datos, control de consumo y verificación de que al cerrar el turno cesan los envíos.

## Windows y publicación

La tarea opcional de Windows inicia Node al entrar a la sesión del operador y lo reinicia si termina con error. Requiere que esa cuenta tenga acceso a las variables persistentes de la instancia, a Node y a la carpeta de operación. La revisión `scripts/register-windows-task.ps1 -WhatIf` muestra la acción sin registrarla. El PC debe estar encendido y con sesión iniciada.

Para publicar, verificar el respaldo y su restauración en pruebas, registrar el SHA desplegado y validar la resolución, certificado HTTPS, salud y conexión de Socket.IO del subdominio de mapas. Revisar las credenciales de producción con el responsable antes de exponer la instancia. Coordinar la ventana de cambio y la sustitución del proceso que escucha en el puerto operativo. Las migraciones crean tablas e índices. Para volver a la versión anterior, desplegar el SHA registrado y conservar las tablas añadidas para mantener los datos nuevos. Si se habilitó el inicio automático, deshabilitar la tarea «Servicio Ghost - mapa» antes de volver al arranque manual.

En PostgreSQL se puede aplicar el esquema con una cuenta de despliegue y ejecutar el servidor con permisos de lectura y escritura en las tablas de despacho. Configurar `DB_SCHEMA_MANAGED_EXTERNALLY=true` despu?s de aplicar las migraciones. En ese modo el arranque comprueba las tablas y columnas requeridas antes de aceptar conexiones.
