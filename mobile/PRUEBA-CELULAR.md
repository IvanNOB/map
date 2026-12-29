# Prueba en el celular del repartidor

La app abre `https://mapa.servicioghost.es/driver.html`, es decir, el servidor real.
Haz la prueba con un usuario de repartidor de prueba y un pedido de prueba, fuera
de la hora de domicilios, y bórralo al terminar.

## Instalar
1. Desinstala la APK anterior (solo esta vez, por el cambio de llave).
2. Instala la nueva. En Ajustes → Apps → Ghost Repartidor revisa que diga la versión de `version.json`.
3. Permisos: Ubicación → **Permitir todo el tiempo** y **Ubicación precisa**. Notificaciones → permitir.
4. Batería → **Sin restricciones** (en Xiaomi, Samsung y Huawei también "Inicio automático").

## GPS con la pantalla bloqueada
1. Entra con el usuario de prueba y activa el GPS. Debe salir la notificación fija
   "Compartiendo tu ubicacion con la central".
2. Bloquea la pantalla y camina o anda en moto 5 minutos.
3. En la central, la moto debe moverse durante ese tiempo, no solo al desbloquear.

## Avisos con la pantalla bloqueada
1. Con la pantalla bloqueada, asigna el pedido de prueba a ese repartidor.
2. Debe sonar y aparecer el aviso. Anota cuántos segundos tarda.

## Sin señal
1. Con el GPS activo, pon el modo avión 2 minutos mientras te mueves.
2. Quita el modo avión. El recorrido de esos 2 minutos debe llegar a la central
   y la moto no debe saltar hacia atrás.
3. El pedido debe seguir siendo uno solo, sin repetidos.

## Cerrar la app
1. Saca la app de las recientes con el GPS activo y espera 2 minutos.
2. Anota si la central sigue recibiendo la ubicación.
3. Pulsa "Detener GPS": la notificación fija debe desaparecer.

Anota el modelo del celular y la versión de Android en cada prueba.
