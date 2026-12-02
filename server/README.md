# Servidor de Vatio

Desde la raíz, con Node 22 o superior:

```sh
cp server/.env.example server/.env
npm run dev -w server
npm run typecheck -w server
npm test -w server
```

El servidor abre el puerto 8787 por defecto. Para una prueba aislada, usa `PORT=8788 VATIO_OFFLINE=1 npm run start -w server`. Si el puerto está ocupado, el proceso termina. Vite apunta al puerto 8787 en el flujo normal del equipo.

| Variable | Función |
| --- | --- |
| `PORT` | Puerto HTTP. Por defecto usa 8787. |
| `VATIO_DATA_DIR` | Ruta del conjunto de datos, relativa al directorio de ejecución o absoluta. Por defecto se busca en `data/processed` y luego en `data/sample`. Usa `../data/sample` con `npm run start -w server` para una demo pública. |
| `VATIO_OFFLINE` | Con `1`, el planificador local atiende las consultas. |
| `ANTHROPIC_API_KEY` | Activa el agente en línea. Sin clave funciona en modo offline. El agente en línea envía a Anthropic la conversación y los resultados derivados de las herramientas. Usa el conjunto de muestra cuando compartas la demo fuera del equipo. |
| `VATIO_MODEL` | Modelo de Anthropic. Por defecto usa `claude-sonnet-5-5`. |
| `NODE_ENV` | Con `production` se desactiva el CORS abierto de desarrollo. |

## Datos y chat

`GET /api/health` devuelve el modo del agente y el origen de los datos. `GET /api/data/{catalog,summary,hourly,profiles,monthly,bills,findings,topology}` sirve los JSON de un mismo conjunto cargado en memoria. El servidor recarga el conjunto cuando cambia la fecha de modificación de `summary.json`, que la tubería publica al final.

```sh
curl http://localhost:8788/api/health
curl -N http://localhost:8788/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Explícame el Chiller 1"}]}'
```

El chat devuelve eventos `tool_start` y `tool_end`, fragmentos `text`, acciones `ui`, preguntas `suggestions` y un evento `done`. Cancelar el flujo cancela también la solicitud en línea. El modelo puede hacer hasta ocho iteraciones y tiene 18 segundos por respuesta. Si el servicio falla antes de enviar texto, Vatio responde con el planificador local y mantiene ese modo durante 30 segundos. Si la respuesta ya empezó, el cliente recibe un evento `error` y el cierre.

| Herramientas | Qué consultan o muestran |
| --- | --- |
| `get_installation`, `get_summary` | Equipos, conexiones y capacidades del unifilar. Consumo, gasto, demanda y cobertura de la tienda. |
| `get_equipment`, `get_profile`, `compare_equipment` | Consumo, costo variable y perfil horario de los equipos. |
| `get_bill` | Recibos de un mes o de todo el periodo, con cargos y observaciones. |
| `list_findings`, `get_finding` | Oportunidades de ahorro ordenadas y sus evidencias, supuestos y niveles de confianza. |
| `simulate_saving`, `query_period` | Ahorro en soles bajo un supuesto, o consumo y potencia observados para un equipo y un tramo en hora de Lima. |
| `focus_equipment`, `highlight_equipment`, `open_finding`, `set_hour` | Cámara, resaltado, ficha de un hallazgo y reloj de la maqueta. |

## Simulaciones

```sh
curl http://localhost:8788/api/simulate \
  -H 'Content-Type: application/json' \
  -d '{"action":"chiller_late_start","params":{"hours":1.5}}'
```

| Acción | Parámetros | Qué estima |
| --- | --- | --- |
| `chiller_late_start` | `hours` entre 0 y 24 | Ahorro al retrasar cada enfriador desde su primera hora con consumo. |
| `chiller_early_stop` | `hours` entre 0 y 24 | Ahorro de apagar los enfriadores ese número de horas antes del cierre. |
| `lights_off_hours` | `hours` entre 0 y 24 | Consumo de iluminación desde el cierre adelantado hasta la apertura. Con 0 se evalúa solo el tramo normal con el local cerrado. |
| `night_baseload_cut` | `percent` entre 0 y 100 | Recorte de las tres cabeceras con la tienda cerrada. También acepta `pct`. |
| `peak_shave` | `kw` mayor o igual que 0 | Recorte de demanda, limitado al mayor promedio horario medido. El cálculo supone que ese recorte se sostiene en el máximo facturable de cada mes. |
| `power_factor_fix` | `{}` | Recargos por exceso de energía reactiva que se evitarían en un año. |

Los cálculos de energía usan fracciones de hora, omiten huecos y proyectan el periodo a 365 días. El resultado trae los supuestos de cada escenario y usa los precios sin IGV. Los cambios de horario valoran el ahorro de energía. El recorte de demanda considera el cargo mensual por kW. Los valores son estimaciones para evaluar una prueba operativa.
