# Imperium Updates

Actualizaciones firmadas de los programas de **Imperium T/A Syndicate** (Genesis Dominium, Luxurious Designs, EIDRON AI…).

Aquí no hay código: solo **versiones** (pestaña *Releases*). Cada versión trae su paquete y, cuando el editor la aprueba, su
`<paquete>.firma.json`. Los programas buscan aquí sus versiones nuevas y **solo instalan las que vienen firmadas** por el editor
(Ed25519, línea `IMPERIUM-ACTUALIZACION-1`); si el paquete bajado no coincide con lo firmado, lo borran.

## Para el editor

1. **Publicar:** se empuja una rama `publicar/<nombre>` con `paquete.json` (`producto`, `etiqueta`, `version`, `archivo`, `nombre`,
   `notas`), el paquete y, si se quiere, `notas.md`. El flujo *Publicar paquete* crea la versión `<etiqueta><version>` con el
   paquete y `pedido-<etiqueta><version>.json`, y borra la rama.
2. **Firmar:** en la PC del editor se firma el pedido con el firmador (la clave privada y su frase nunca salen de esa PC).
3. **Subir la firma:** se adjunta `<paquete>.firma.json` a la versión (editar la versión en GitHub), o se empuja una rama
   `firma/<nombre>` con el archivo: el flujo *Subir firma* revisa la firma y el SHA-256 del paquete y la sube.
