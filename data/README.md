# Datos del reto

La sección «Data del reto» de https://hackcis.lat/tracks/energia solo se muestra con sesión iniciada y es **confidencial** («solo para tu equipo y solo para este reto»). Los archivos originales están en `data/raw/` (ignorado por git) y **no** se suben al repositorio.

## Qué contiene (sin datos confidenciales)
- **Diagrama unifilar** (DWG y una extracción en texto): árbol eléctrico de la sede (media tensión, 2 transformadores, generador, tableros, equipos).
- **CSV de consumo**: 4,5 M de filas, 1 lectura por minuto, abril–setiembre de 2026, 18 puntos de medición (4 tableros). Columnas: fecha, hora, tablero, punto de medición, dispositivo, potencias activa y reactiva, 4 contadores de energía, voltajes, corrientes y distorsión armónica (solo en un punto).
- **6 recibos** mensuales de la concesionaria (PDF).

## Cómo se usan
`pipeline/` los convierte en JSON (`cd pipeline && uv run build.py`):
- `data/processed/` → datos reales derivados (**ignorado por git**; tiene prioridad en el servidor y en la web).
- `data/sample/` → versión **anonimizada** (`uv run build.py --anonymize`): nombre genérico, magnitudes escaladas, sin identificadores del cliente. Es lo único con datos que va al repo MIT y lo que se usa en capturas públicas.
- `entrega-real/` (ignorado por git) → video, láminas y capturas de la **demo para el jurado**, grabados con `data/processed` (decisión del equipo, 2026-12-05: la demo muestra los datos reales de la tienda piloto, no simulados). Se generan con `scripts/demo/` (ver `docs/09`). Nunca se commitean.

Metodología, escalas, definición de hora punta, precios y supuestos: `docs/08-datos-y-metodologia.md`.
