# Llave fija de la APK del repartidor

Hasta ahora cada APK salía firmada con una llave de prueba nueva, creada en cada
compilación. Por eso Android no deja instalar una APK nueva encima de la anterior:
para él es otra app con el mismo nombre. Con una llave fija, esto pasa una sola vez.

## 1. Crear la llave (una vez, en tu computador)

`keytool` viene con Android Studio. En PowerShell:

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
  -keystore "$env:USERPROFILE\Documents\ghost-repartidor.jks" `
  -alias repartidor -keyalg RSA -keysize 4096 -validity 10000
```

Te pide una contraseña y unos datos. Guarda el archivo `.jks` y la contraseña en
dos lugares seguros. **Si se pierden, ninguna APK futura podrá actualizar a las
instaladas.** No lo subas al repositorio.

## 2. Guardarla en GitHub

En PowerShell, copia la llave en base64:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\Documents\ghost-repartidor.jks")) | Set-Clipboard
```

En GitHub: IvanNOB/map → Settings → Secrets and variables → Actions → New repository secret.

| Nombre | Valor |
|---|---|
| `ANDROID_KEYSTORE_B64` | lo que quedó copiado |
| `ANDROID_KEYSTORE_PASSWORD` | la contraseña de la llave |
| `ANDROID_KEY_ALIAS` | `repartidor` |
| `ANDROID_KEY_PASSWORD` | la misma contraseña (si usaste otra para el alias, esa) |

Sin estos secretos la compilación se detiene con un aviso, en vez de publicar una
APK con otra firma.

## 3. El cambio de llave

Las APK que ya tienen los repartidores tienen otra firma. La primera APK con la
llave fija exige desinstalar la anterior una vez. Desde ahí, cada versión nueva se
instala encima.

Antes de publicar, sube `version` y `versionCode` en `public/apk/version.json`
(por ejemplo `1.2.0` y `4`). El `versionCode` siempre debe ser mayor que el anterior.
