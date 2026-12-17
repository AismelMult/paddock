## Resumen · Summary

<!-- Qué cambia y por qué · What changed and why -->

## Tipo de cambio · Type of change

- [ ] Corrección de bug · Bug fix
- [ ] Nueva función o mejora · New feature or improvement
- [ ] Documentación / traducciones · Docs / translations
- [ ] Catálogo de ports o mods · Port or mod catalog

## Pruebas realizadas · Tests run

- [ ] `npm test` (en `windows/`)
- [ ] `npm run test:i18n` (si cambia la interfaz o los idiomas)
- [ ] `node scripts/e2e.js` (si cambia el flujo de la app de escritorio)
- [ ] `python3 -m unittest discover -s tests -v` (si cambia el núcleo Linux)
- [ ] Prueba manual en Windows · Manual test on Windows — versión · version:

## Capturas (si cambia la interfaz) · Screenshots (if UI changed)

<!-- Adjunta antes/después en inglés y español · Attach before/after in English and Spanish -->

## Checklist

- [ ] El cambio respeta las reglas de `CONTRIBUTING.md` (sin archivos de juego, claves ni piratería).
- [ ] Si añadí o cambié textos visibles, actualicé la traducción inglesa en `windows/renderer/i18n-data.js` (y el español sigue funcionando).
- [ ] No incluí datos personales, rutas privadas ni archivos generados innecesarios (`.shots/`, `Paddock-win/`, `node_modules/`).
- [ ] Actualicé la documentación, capturas o `CHANGELOG.md` si corresponde.
<!-- The change follows CONTRIBUTING.md (no game files, keys or piracy). UI strings keep English + Spanish working. No personal data or stray generated files. -->
