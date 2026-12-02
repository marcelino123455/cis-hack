import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSentenceSplitter, toSpeech } from '../../shared/speech.js'

const recommendation = 'Claro, vamos al chiller. **El chiller 1** consume unos 89 kW ahora, ≈ S/ 28 por hora. Si lo apagas de noche podrías ahorrar S/ 17 900 al año (HP). ¿Quieres verlo?'

function assertSpeech(input: string, expected: string) {
  const spoken = toSpeech(input)
  assert.equal(spoken, expected, input)
  assert.equal(toSpeech(spoken), spoken, `Idempotencia de ${input}`)
}

test('toSpeech prepara una recomendación de Vatio y conserva el español', () => {
  assertSpeech(recommendation,
    'Claro, vamos al chiller. El chiller 1 consume unos 89 kilovatios ahora, unos 28 soles por hora. Si lo apagas de noche podrías ahorrar 17 900 soles al año. ¿Quieres verlo?')
  assertSpeech('¡Sí! El área de frío está en el sótano. ¿Qué sucursal sigue?',
    '¡Sí! El área de frío está en el sótano. ¿Qué sucursal sigue?')
})

test('toSpeech quita encabezados, énfasis, código, citas y marcadores de lista', () => {
  assertSpeech([
    '# Ahorro nocturno #',
    '> Revisa el **tablero** y el `TG_TR1`',
    '- Apaga las *luces*',
    '* Programa el _chiller_ ya.',
    '1. ¿Validamos el cambio?',
    '2. ¡Avisa a la sede!',
    '> - Confirma el turno',
  ].join('\n'),
  'Ahorro nocturno. Revisa el tablero y el TG_TR1. Apaga las luces. Programa el chiller ya. ¿Validamos el cambio? ¡Avisa a la sede! Confirma el turno.')
  assertSpeech('**Confirma _el horario_** y `la tarifa`.', 'Confirma el horario y la tarifa.')
})

test('toSpeech deja el texto de los enlaces y limpia las tablas y URLs sueltas', () => {
  assertSpeech([
    '[Detalle **mensual**](https://ejemplo.pe/reporte(frio))',
    '---',
    '| Equipo | Potencia |',
    '| :--- | ---: |',
    '| Chiller | 89 kW |',
    'Consulta https://ejemplo.pe/reporte?mes=6.',
    '<https://ejemplo.pe> www.ejemplo.pe',
  ].join('\n'), 'Detalle mensual. Equipo Potencia. Chiller 89 kilovatios. Consulta.')
})

test('toSpeech elimina emojis compuestos, selectores y todo el seguimiento', () => {
  assertSpeech('⚡️ **✅** ¡Listo! 👩🏽‍🔧 🇵🇪 1️⃣ Revisa😃ahora.\uFE0E [[SEGUIMIENTO]]\nApaga todo.', '¡Listo! Revisa ahora.')
  assertSpeech('✅\n[[SEGUIMIENTO]] ¿Qué más?', '')
  assertSpeech('', '')
})

test('toSpeech omite siglas aisladas entre paréntesis y lee los otros incisos con pausas', () => {
  assertSpeech('Demanda (kW) y consumo (kWh) en punta (HP) y fuera de punta (HFP), con impuestos (IGV).',
    'Demanda y consumo en punta y fuera de punta, con impuestos.')
  assertSpeech('mañana (después del cierre) apaga', 'mañana, después del cierre, apaga')
  assertSpeech('Apaga (HOY). Mide ((HP)).', 'Apaga, HOY. Mide.')
})

test('toSpeech lee soles y dólares con miles, decimales y millones', () => {
  const amounts = [
    ['S/ 18 450', '18 450 soles'],
    ['S/18450', '18 450 soles'],
    ['S/ 18.450', '18 450 soles'],
    ['S/ 18\u202f450', '18 450 soles'],
    ['S/ 18\u2009450', '18 450 soles'],
    ['S/\u00a018\u00a0450,50', '18 450,50 soles'],
    ['S/ 44 mil', '44 mil soles'],
    ['S/ 1,3 M', '1,3 millones de soles'],
    ['S/ 1,3 millones', '1,3 millones de soles'],
    ['S/ 1 millón', '1 millón de soles'],
    ['S/. 1', '1 sol'],
    ['S/ 1', '1 sol'],
    ['S/ 0,24', '0,24 soles'],
    ['US$ 1 200', '1 200 dólares'],
    ['USD 1 200', '1 200 dólares'],
    ['US$ 1', '1 dólar'],
  ]
  for (const [written, spoken] of amounts) assertSpeech(`Ahorro de ${written}.`, `Ahorro de ${spoken}.`)
  assertSpeech('Ahorro de 1,3 M de soles.', 'Ahorro de 1,3 millones de soles.')
  assertSpeech('Pagó S/ 1 m de cable.', 'Pagó 1 sol m de cable.')
})

test('toSpeech distingue las unidades y usa el singular solo con la cifra 1', () => {
  const units = [
    ['kWh', 'kilovatio hora', 'kilovatios hora'],
    ['MWh', 'megavatio hora', 'megavatios hora'],
    ['kW', 'kilovatio', 'kilovatios'],
    ['MW', 'megavatio', 'megavatios'],
    ['kVA', 'kilovoltamperio', 'kilovoltamperios'],
    ['kVAr', 'kilovar', 'kilovares'],
    ['kVArh', 'kilovar hora', 'kilovares hora'],
  ]
  for (const [unit, singular, plural] of units) {
    assertSpeech(`Mide ${unit}.`, `Mide ${plural}.`)
    assertSpeech(`Mide 1 ${unit}.`, `Mide 1 ${singular}.`)
    assertSpeech(`Mide 1${unit}.`, `Mide 1 ${singular}.`)
    assertSpeech(`Mide 21 ${unit}.`, `Mide 21 ${plural}.`)
    assertSpeech(`Mide 1,0 ${unit}.`, `Mide 1,0 ${plural}.`)
    assertSpeech(`Mide 77,5 ${unit}.`, `Mide 77,5 ${plural}.`)
  }
  assertSpeech('Registra 1\u202f001 kWh y 3.5 kW.', 'Registra 1 001 kilovatios hora y 3.5 kilovatios.')
  assertSpeech('La potencia neta es -1 kW.', 'La potencia neta es -1 kilovatios.')
})

test('toSpeech lee porcentajes, horarios, periodos tarifarios y símbolos', () => {
  assertSpeech('De HP a HFP: 12% y 12 %, desde las 18:00 h.',
    'De hora punta a fuera de hora punta: 12 por ciento y 12 por ciento, desde las 18:00 horas.')
  assertSpeech('≈10 × 2 → ~20 — meta – ahorro · en revisión…', 'unos 10 por 2, unos 20, meta, ahorro, en revisión.')
  assertSpeech('HPF, THP, hp, HP_2, kWhmetro, 18:00 hábil y 18:00.', 'HPF, THP, hp, HP_2, kWhmetro, 18:00 hábil y 18:00.')
})

test('toSpeech colapsa espacios y saltos con pausa al final de cada línea', () => {
  assertSpeech('\n  Saldo\t de  18\u2009450\r\n\r\nAtención:\n¡Responde!\n¿Sí?\nAhorro;\nAnótalo.\nListo\n',
    'Saldo de 18 450. Atención: ¡Responde! ¿Sí? Ahorro; Anótalo. Listo')
})

test('el segmentador espera el carácter siguiente y devuelve el texto original', () => {
  const splitter = createSentenceSplitter()
  assert.deepEqual(splitter.push(' Claro.'), [])
  assert.deepEqual(splitter.push(' **El chiller** mide 3.'), ['Claro.'])
  assert.deepEqual(splitter.push('5 kW y costaría S/ 28 por hora.'), [])
  assert.deepEqual(splitter.push(' ¿Te sirve?'), ['**El chiller** mide 3.5 kW y costaría S/ 28 por hora.'])
  assert.deepEqual(splitter.push(' '), ['¿Te sirve?'])
  assert.deepEqual(splitter.push('¡Perfecto! Ahorra más de noche…\n Fin'), ['¡Perfecto! Ahorra más de noche…'])
  assert.deepEqual(splitter.flush(), ['Fin'])
  assert.deepEqual(splitter.flush(), [])
  assert.deepEqual(splitter.push('Sí. '), ['Sí.'])
  assert.deepEqual(splitter.flush(), [])
})

test('el segmentador conserva decimales, miles, abreviaturas y numeración de lista', () => {
  const splitter = createSentenceSplitter({ softMin: 1 })
  assert.deepEqual(splitter.push(' Mide 3.5 kW, 77,5 kWh o 18.450 kWh. Cuesta S/. 18 450.'),
    ['Mide 3.5 kW, 77,5 kWh o 18.450 kWh.'])
  assert.deepEqual(splitter.push('\r\n  1. Revisa, p. ej. con el Sr. Pérez o la Sra. Muñoz.\n'),
    ['Cuesta S/. 18 450.', '1. Revisa, p. ej. con el Sr. Pérez o la Sra. Muñoz.'])
  assert.deepEqual(splitter.push('2. El Dr. Ríos revisa a las 8 a. m. y la Dra. Luján a las 3 p. m. aprox.\n'),
    ['2. El Dr. Ríos revisa a las 8 a. m. y la Dra. Luján a las 3 p. m. aprox.'])
  assert.deepEqual(splitter.push('Trae recibos, CSV, etc. antes de la visita. Variable p. Otra. '),
    ['Trae recibos, CSV, etc. antes de la visita.', 'Variable p.', 'Otra.'])
  assert.deepEqual(splitter.push('Dijo 1. Luego siguió.'), ['Dijo 1.'])
  assert.deepEqual(splitter.flush(), ['Luego siguió.'])
})

test('el segmentador une frases cortas y conserva preguntas y líneas con dos puntos', () => {
  const splitter = createSentenceSplitter({ firstMin: 10, softMin: 24 })
  assert.deepEqual(splitter.push('Sí. Vamos al chiller. '), ['Sí. Vamos al chiller.'])
  assert.deepEqual(splitter.push('Listo. ¿Y la luz? Nota:\n'), ['Listo. ¿Y la luz?', 'Nota:'])
  assert.deepEqual(splitter.push('Piso 1\nRevisa el horario nocturno sin prisa. '),
    ['Piso 1\nRevisa el horario nocturno sin prisa.'])
  assert.deepEqual(splitter.push('Pausa: sigue. '), [])
  assert.deepEqual(splitter.flush(), ['Pausa: sigue.'])
  assert.deepEqual(splitter.push('Sí. '), [])
  assert.deepEqual(splitter.flush(), ['Sí.'])
})

test('el segmentador elige la última pausa útil antes del límite', () => {
  const first = 'Para reducir la demanda durante las horas de mayor costo revisa el encendido de las bombas'
  const last = 'el tablero indica que todavía falta apagar los equipos de la tienda.'
  for (const separator of [', ', '; ', ' y ', ' pero ', ' porque ']) {
    const middle = ', revisa las luces'
    const prefix = first + middle
    const splitter = createSentenceSplitter({ max: prefix.length + separator.length + 18 })
    const punctuation = /^[,;]/u.test(separator)
    assert.deepEqual(splitter.push(prefix + separator + last), [prefix + (punctuation ? separator.trim() : '')])
    assert.deepEqual(splitter.flush(), [(punctuation ? '' : `${separator.trim()} `) + last])
  }
  const splitter = createSentenceSplitter({ max: 20, softMin: 1 })
  assert.deepEqual(splitter.push('Norte, revisa luces y bombas de noche.'), ['Norte, revisa luces'])
  assert.deepEqual(splitter.flush(), ['y bombas de noche.'])
})

test('el segmentador respeta el límite por defecto y corta texto sin espacios', () => {
  const phrase = 'A'.repeat(259) + '.'
  const splitter = createSentenceSplitter()
  assert.deepEqual(splitter.push(phrase), [])
  assert.deepEqual(splitter.push(' '), [phrase])
  assert.deepEqual(splitter.push('b'.repeat(261)), ['b'.repeat(260)])
  assert.deepEqual(splitter.flush(), ['b'])

  const tight = createSentenceSplitter({ max: 2 })
  assert.deepEqual(tight.push('a⚡🧰b'), ['a⚡', '🧰'])
  assert.deepEqual(tight.flush(), ['b'])
  const atSurrogate = createSentenceSplitter({ max: 2 })
  assert.deepEqual(atSurrogate.push('a🧰b'), ['a', '🧰'])
  assert.deepEqual(atSurrogate.flush(), ['b'])
})

test('la segmentación es idéntica con cortes fijos, aleatorios y en cualquier punto individual', () => {
  const samples = [
    recommendation,
    'Hola?sin espacio. ¿Listo?! Sí… Después.\r\n1. Mide 3.5 a las 8 a. m.\n2. Paga S/. 18.450 p. ej. al Sr. Ríos. ¿Ya? 🧰',
    'Va. Variable a. Otra.\r\nNota:\nEl ajuste debe hacerse con la sede cerrada, con el tablero a la vista y con el personal avisado porque el arranque será temprano. Fin.',
    'abc p.     ej. Avisa a las 8 a. m.\nabcde🧰fg. Sin punto final',
  ]
  let seed = 20261202
  const randomWidth = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return 1 + seed % 17
  }

  for (const sample of samples) {
    for (const options of [undefined, { firstMin: 18, softMin: 10, max: 95 }, { softMin: 1, max: 6 }]) {
      const split = (deltas: string[]) => {
        const splitter = createSentenceSplitter(options)
        return [...deltas.flatMap((delta) => splitter.push(delta)), ...splitter.flush()]
      }
      const expected = split([sample])
      for (const width of [() => 1, () => 3, randomWidth, randomWidth, randomWidth]) {
        const deltas = ['']
        for (let start = 0; start < sample.length;) {
          const end = start + width()
          deltas.push(sample.slice(start, end))
          start = end
        }
        assert.deepEqual(split(deltas), expected)
      }
      for (let cut = 0; cut <= sample.length; cut++) {
        assert.deepEqual(split([sample.slice(0, cut), sample.slice(cut)]), expected, `Corte en ${cut}`)
      }
    }
  }
})
