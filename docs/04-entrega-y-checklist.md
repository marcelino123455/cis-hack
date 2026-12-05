# Entrega y checklist

> Los requisitos salen de `/bases` (ver `02-bases-y-reglas.md`). La columna «Qué cuida» y las notas de enfoque son **análisis propio** (mapeo de la rúbrica oficial), no texto de la web.

## Qué hay que entregar (hasta mié 2 dic 4:00 p. m., hora de Lima)
Se entrega en https://hackcis.lat/equipos/mi-equipo (requiere login y tener equipo):

- [ ] **Repositorio** (solo cuentan commits dentro del plazo: desde sáb 28 nov 00:00 hasta mié 2 dic 16:00). Licencia **MIT** con el nombre del equipo.
- [ ] **Video demo de máximo 1 minuto.**
- [ ] **Láminas en PDF, máximo 7 de contenido.** La portada y la lámina de cierre no cuentan (aclaración de la organización): se pueden entregar hasta 9 en total (portada + 7 + cierre). El PDF público (`docs/entrega/laminas.pdf`, con la muestra anonimizada) tiene 8 páginas; el del jurado (`entrega-real/laminas/laminas.pdf`, con los datos reales) tiene 9 (portada + 7 de contenido + cierre).

## Pasos previos
- [ ] Tener equipo (2–4 inscritos) antes del sáb 28 nov 11:59 p. m.
- [ ] El líder elige el track **Energía** antes del dom 29 nov 12:00 m.
- [ ] Verificar el código de inscripción en Discord → «Obtener mi Track» en `#info-tracks`.
- [ ] Descargar la «Data del reto» desde la página del track (login) → `data/raw/` (ignorada por git).

## Mapeo rúbrica (100 pts) → qué mostrar
| Criterio (pts) | Qué debería verse en la entrega |
|---|---|
| Problema y reto (20) | Problema de la gerencia multisede: pérdidas de hasta USD 50 000/año por desconocer su infraestructura energética; usuario = gerencia general sin conocimientos técnicos |
| Prototipo funcionando (25) | Web/chatbot que realmente lee el unifilar + CSV (6 meses) + recibos y devuelve recomendaciones. Lo del video debe estar en el repo. **Es el primer desempate.** |
| Uso de agentes de IA (20) | Explicar qué hace el agente, qué herramientas/modelos usa y por qué la solución lo necesita. Se demuestra con la voz (cámara 3D + gráficos), el razonamiento sobre el unifilar, el pronóstico con prueba retroactiva y que las cifras se verifican contra la base (`verify-figures`, `verify-chat`) |
| Viabilidad técnica y de negocio (20) | Costos, tecnología y siguiente paso realistas (pilotaje con Zeia). **Segundo desempate.** |
| Presentación de la entrega (15) | Video, láminas y README claros y fáciles de revisar |

**Gerencias con varias sedes.** Construido. El mapa reúne 11 tiendas Oechsle. Diez tienen cifras de demostración (así rotuladas) y la piloto usa los datos reales conectados (la muestra anonimizada solo en el repo público).

**Demo, láminas y documentación (2026-12-05).** **Las bases piden un video de máximo 1 minuto: el corte oficial para subir al formulario debe durar ≤ 60 s** (ver `docs/09` §2). El video completo (con y sin audio, ≈ 4 min 46 s, para el pitch y como respaldo: se pasa del minuto para mostrar lo agéntico: voz con cámara 3D, tablero con IA acotada, pronóstico con fuentes y verificación de cifras) y las láminas se generan con `scripts/demo/` y van a `entrega-real/` (no versionado). Ver `docs/09` §1–3.

## Para la Gran Final (si se llega)
Pesos: Impacto en el negocio 50% · Viabilidad y prototipo 20% · Creatividad 20% · Uso de agentes 5% · Pitch 5%.
- [ ] Pitch de 4 min + 2 min de preguntas.
- [ ] Mínimo de personas presentes en la sala (equipo de 4 → 2; de 2–3 → 1).
- [ ] Criterio del sponsor Zeia: «claridad de las recomendaciones para alguien sin conocimientos técnicos».
