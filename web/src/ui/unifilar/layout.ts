import type { Topology, TopologyNode } from '@shared/types'

export const NODE_W = 152
export const NODE_H = 54
const COL_GAP = 54
export const COL_STEP = NODE_W + COL_GAP
const ROW_STEP = 68
/** Una rama con al menos tantas hojas se reparte en dos sub-columnas «en ladrillo» para que el plano quepa sin encogerse. */
const SPLIT_MIN_LEAVES = 4
const PAD_X = 34
const PAD_TOP = 54
const PAD_BOTTOM = 30

export interface LayoutNode {
  node: TopologyNode
  colIndex: number
  /** 0 = columna normal; 1 = segunda sub-columna (desfasada medio paso, sus conexiones pasan por el hueco de la primera). */
  sub: number
  x: number
  y: number
  cx: number
  cy: number
  width: number
  height: number
}

export interface LayoutEdge {
  id: string
  from: string
  to: string
  path: string
  fromNode: LayoutNode
  toNode: LayoutNode
}

export interface LayoutColumn {
  level: number
  colIndex: number
  x: number
  cx: number
  label: string
  /** Cuántas columnas físicas ocupa el nivel (2 si alguna rama se reparte en sub-columnas). */
  span: number
}

export interface UnifilarLayout {
  width: number
  height: number
  nodes: LayoutNode[]
  nodeById: Record<string, LayoutNode>
  edges: LayoutEdge[]
  columns: LayoutColumn[]
}

const LEVEL_LABELS: Record<number, string> = {
  0: 'Red',
  1: 'Celda MT',
  2: 'Trafos · Gen.',
  3: 'Tableros',
  4: 'Equipos · TGE',
  5: 'Circuitos',
}

function buildOrthogonalPath(
  from: LayoutNode,
  to: LayoutNode,
  busX: number,
): string {
  const x1 = from.x + from.width
  const y1 = from.cy
  const x2 = to.x
  const y2 = to.cy

  // Conexión horizontal directa cuando padre e hijo comparten altura
  if (Math.abs(y2 - y1) < 0.5) {
    return `M ${x1} ${y1} L ${x2} ${y2}`
  }

  // Si el objetivo estuviera a la izquierda (caso atípico), usar curva suave
  if (x2 <= x1 + 8) {
    const midX = (x1 + x2) / 2
    return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
  }

  const clampedBusX = Math.max(x1 + 10, Math.min(x2 - 10, busX))
  const dy = y2 - y1
  const sign = dy > 0 ? 1 : -1
  const r = Math.min(
    10,
    Math.abs(dy) / 2,
    Math.abs(clampedBusX - x1),
    Math.abs(x2 - clampedBusX),
  )

  return [
    `M ${x1} ${y1}`,
    `L ${clampedBusX - r} ${y1}`,
    `Q ${clampedBusX} ${y1} ${clampedBusX} ${y1 + sign * r}`,
    `L ${clampedBusX} ${y2 - sign * r}`,
    `Q ${clampedBusX} ${y2} ${clampedBusX + r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ')
}

/**
 * Calcula un layout ortogonal estable por columnas (`level`) para el diagrama unifilar:
 * - Las hojas se distribuyen verticalmente en orden estable con separación sutil entre ramas.
 * - Cada nodo padre se centra verticalmente respecto a sus hijos.
 * - Tolera múltiples raíces (p. ej. Red + Grupo electrógeno) y aristas que saltan niveles.
 */
export function computeUnifilarLayout(topology: Topology): UnifilarLayout {
  if (topology.nodes.length === 0) {
    return { width: 800, height: 480, nodes: [], nodeById: {}, edges: [], columns: [] }
  }

  const nodeMap = new Map<string, TopologyNode>()
  const orderMap = new Map<string, number>()
  topology.nodes.forEach((n, idx) => {
    nodeMap.set(n.id, n)
    orderMap.set(n.id, idx)
  })

  // Columnas ordenadas por nivel
  const levels = Array.from(new Set(topology.nodes.map((n) => n.level))).sort((a, b) => a - b)
  const levelToCol = new Map<number, number>()
  levels.forEach((lvl, idx) => levelToCol.set(lvl, idx))

  // Árbol de cobertura (padre principal único por nodo para posicionamiento vertical estable)
  const primaryParent = new Map<string, string>()
  const treeChildren = new Map<string, string[]>()

  for (const edge of topology.edges) {
    const parent = nodeMap.get(edge.from)
    const child = nodeMap.get(edge.to)
    if (!parent || !child || edge.from === edge.to) continue
    if (!primaryParent.has(edge.to)) {
      primaryParent.set(edge.to, edge.from)
      const list = treeChildren.get(edge.from) ?? []
      list.push(edge.to)
      treeChildren.set(edge.from, list)
    }
  }

  // Preservar el orden original del catálogo dentro de cada padre
  for (const [, children] of treeChildren) {
    children.sort((a, b) => (orderMap.get(a) ?? 0) - (orderMap.get(b) ?? 0))
  }

  // Raíces: nodos sin padre principal, ordenados por nivel y orden original
  const roots = topology.nodes
    .filter((n) => !primaryParent.has(n.id))
    .sort((a, b) => a.level - b.level || (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0))

  const rowOf = new Map<string, number>()
  const subOf = new Map<string, number>()
  const visited = new Set<string>()
  let nextRow = 0

  function placeSubtree(nodeId: string, depth: number): number {
    if (visited.has(nodeId)) {
      return rowOf.get(nodeId) ?? nextRow
    }
    visited.add(nodeId)

    const children = (treeChildren.get(nodeId) ?? []).filter((cid) => !visited.has(cid))
    if (children.length === 0) {
      const assigned = nextRow
      rowOf.set(nodeId, assigned)
      nextRow += 1
      return assigned
    }

    // Rama de solo hojas y numerosa: dos sub-columnas, la segunda desfasada medio paso.
    if (children.length >= SPLIT_MIN_LEAVES && children.every((cid) => (treeChildren.get(cid) ?? []).length === 0)) {
      const base = nextRow
      const perCol = Math.ceil(children.length / 2)
      let lastRow = base
      children.forEach((childId, idx) => {
        visited.add(childId)
        const second = idx >= perCol
        const row = second ? base + 0.5 + (idx - perCol) : base + idx
        rowOf.set(childId, row)
        subOf.set(childId, second ? 1 : 0)
        lastRow = Math.max(lastRow, row)
      })
      nextRow = base + perCol
      const centerRow = (base + lastRow) / 2
      rowOf.set(nodeId, centerRow)
      return centerRow
    }

    const childRows: number[] = []
    children.forEach((childId, idx) => {
      // Pequeña separación visual entre subramas principales (ej. TR-1 vs TR-2)
      if (idx > 0 && depth === 1) {
        nextRow += 0.35
      }
      childRows.push(placeSubtree(childId, depth + 1))
    })

    const centerRow = (childRows[0] + childRows[childRows.length - 1]) / 2
    rowOf.set(nodeId, centerRow)
    return centerRow
  }

  roots.forEach((root, idx) => {
    if (idx > 0) {
      nextRow += 0.5
    }
    placeSubtree(root.id, 0)
  })

  // Cualquier nodo desconectado que quedase fuera
  for (const n of topology.nodes) {
    if (!visited.has(n.id)) {
      placeSubtree(n.id, 0)
    }
  }

  const maxRow = Math.max(0, ...Array.from(rowOf.values()))

  // Columnas físicas: cada nivel con sub-columnas ocupa dos y empuja a los siguientes.
  const splitCols = new Set<number>()
  for (const n of topology.nodes) if ((subOf.get(n.id) ?? 0) === 1) splitCols.add(levelToCol.get(n.level) ?? 0)
  const shiftOf = (col: number) => Array.from(splitCols).filter((c) => c < col).length
  const physCol = (col: number, sub: number) => col + shiftOf(col) + sub

  const layoutNodes: LayoutNode[] = topology.nodes.map((node) => {
    const colIndex = levelToCol.get(node.level) ?? 0
    const row = rowOf.get(node.id) ?? 0
    const sub = subOf.get(node.id) ?? 0
    const x = PAD_X + physCol(colIndex, sub) * COL_STEP
    const y = PAD_TOP + row * ROW_STEP
    return {
      node,
      colIndex,
      sub,
      x,
      y,
      cx: x + NODE_W / 2,
      cy: y + NODE_H / 2,
      width: NODE_W,
      height: NODE_H,
    }
  })

  const nodeById: Record<string, LayoutNode> = Object.fromEntries(
    layoutNodes.map((ln) => [ln.node.id, ln]),
  )

  const layoutEdges: LayoutEdge[] = []
  for (const edge of topology.edges) {
    const fromNode = nodeById[edge.from]
    const toNode = nodeById[edge.to]
    if (!fromNode || !toNode) continue
    // Barra vertical compartida a la derecha del nodo padre para un trazado limpio tipo plano eléctrico
    const busX = fromNode.x + fromNode.width + COL_GAP * 0.52
    layoutEdges.push({
      id: `${edge.from}->${edge.to}`,
      from: edge.from,
      to: edge.to,
      path: buildOrthogonalPath(fromNode, toNode, busX),
      fromNode,
      toNode,
    })
  }

  const columns: LayoutColumn[] = levels.map((level, colIndex) => {
    const x = PAD_X + physCol(colIndex, 0) * COL_STEP
    const span = splitCols.has(colIndex) ? 2 : 1
    return {
      level,
      colIndex,
      x,
      span,
      cx: x + ((span - 1) * COL_STEP + NODE_W) / 2,
      label: LEVEL_LABELS[level] ?? `Nivel ${level}`,
    }
  })

  const totalCols = Math.max(1, levels.length + splitCols.size)
  const width = PAD_X * 2 + totalCols * NODE_W + Math.max(0, totalCols - 1) * COL_GAP
  const height = PAD_TOP + maxRow * ROW_STEP + NODE_H + PAD_BOTTOM

  return {
    width,
    height,
    nodes: layoutNodes,
    nodeById,
    edges: layoutEdges,
    columns,
  }
}
