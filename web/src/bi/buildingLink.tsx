import { ArrowUpRight } from 'lucide-react'
import type { BiChart } from '@shared/bi'
import { monthShortLabel } from '@shared/months'
import { hrefToBuilding, type NavContext } from '../nav'

export const highlightFor = (month: string | null) =>
  month ? `${monthShortLabel(month)} ${month.slice(2, 4)}` : undefined

export function chartBuildingHref(chart: BiChart, context: NavContext, rowEquipment?: string) {
  const { spec } = chart
  const top = spec.groupBy === 'equipment'
    ? chart.totals.reduce<(typeof chart.totals)[number] | undefined>((best, row) => !best || row.value > best.value ? row : best, undefined)
    : undefined
  const equipmentId = rowEquipment ?? top?.id ?? spec.equipmentIds[0]
  let hour: number | undefined
  if (spec.groupBy === 'hourOfDay') {
    let peak = -Infinity
    const selectedSeries = chart.series.find((series) => series.id === equipmentId && series.values.some((value) => value != null))
    for (const series of selectedSeries ? [selectedSeries] : chart.series) {
      series.values.forEach((value, index) => {
        if (value != null && value > peak) {
          peak = value
          hour = Number.parseInt(chart.labels[index], 10)
        }
      })
    }
  }
  const chartMonth = spec.startDate?.slice(0, 7)
  const fixedMonth = chartMonth === spec.endDate?.slice(0, 7) ? chartMonth : undefined
  return hrefToBuilding({
    month: fixedMonth ?? context.month,
    equipmentId,
    hour,
    dayType: !spec.days || spec.days === 'all' ? context.dayType : spec.days,
  })
}

export function BuildingLink({ chart, context }: { chart: BiChart; context: NavContext }) {
  return (
    <a href={chartBuildingHref(chart, context)} className="bi-building-link">
      Ver en el edificio <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  )
}
