import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { feature } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import medTopo from '../data/geo/med-countries.json'
import { placeById } from '../data'
import type { Sailing } from '../types'

export interface MapRoute {
  sailing: Sailing
  color: string
  /** independent ground legs, e.g. airport → Amalfi base → ship */
  ground?: { from: string; to: string; label: string }[]
  extensionBase?: string // place id of an Amalfi-coast hotel base
}

interface Props {
  routes: MapRoute[]
  selectedPortId?: string | null
  onSelectPort?: (portId: string, sailingId: string) => void
  height?: string
  showTiles?: boolean
  fitTo?: 'routes' | 'amalfi'
  ariaLabel: string
  /** standalone labelled places (used by the Amalfi Coast explainer) */
  extraPlaces?: string[]
}

// Offline land/borders (Natural Earth, public domain) shown beneath the map tiles.
// If the tile server is unreachable the map still shows a clean coastline.
const topo = medTopo as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>
const landGeo = feature(topo, topo.objects.land)
const countriesGeo = feature(topo, topo.objects.countries)

// Hand-placed label directions for the crowded Amalfi Coast map
const LABEL_DIR: Record<string, 'right' | 'left' | 'top' | 'bottom'> = {
  positano: 'bottom', amalfi: 'bottom', ravello: 'top', maiori: 'right', salerno: 'right', sorrento: 'left', naples: 'left', capri: 'left', 'naples-airport': 'right',
}
const LABEL_OFFSET: Record<string, [number, number]> = { right: [10, 0], left: [-10, 0], top: [0, -10], bottom: [0, 10] }

function numberIcon(n: string, color: string, selected: boolean) {
  const size = selected ? 38 : 30
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${selected ? '#9a7634' : color};color:#fff;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:700 ${selected ? 15 : 13}px 'Source Sans 3 Variable',system-ui,sans-serif">${n}</div>`,
  })
}
function baseIcon() {
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<div style="width:34px;height:34px;border-radius:10px;background:#a9532f;color:#fff;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:700 16px system-ui">⌂</div>`,
  })
}

export function RouteMap({ routes, selectedPortId, onSelectPort, height = '520px', showTiles = true, fitTo = 'routes', ariaLabel, extraPlaces }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const cb = useRef(onSelectPort)
  cb.current = onSelectPort

  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
      minZoom: 4,
      maxZoom: 13,
      worldCopyJump: false,
    })
    m.createPane('land')
    m.getPane('land')!.style.zIndex = '150'
    L.geoJSON(landGeo as never, { pane: 'land', style: { color: '#c9bba4', weight: 1, fillColor: '#f1e9da', fillOpacity: 1 }, interactive: false }).addTo(m)
    L.geoJSON(countriesGeo as never, { pane: 'land', style: { color: '#cdbfa6', weight: 0.8, fill: false, dashArray: '2 3' }, interactive: false }).addTo(m)
    if (showTiles) {
      // OpenStreetMap standard tiles (free with attribution); softened with a CSS filter to suit the palette.
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 18,
        className: 'osm-soft',
      }).addTo(m)
    } else {
      m.attributionControl.addAttribution('Coastline: Natural Earth')
    }
    m.setView([40.5, 16], 5)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    // Allow scroll-zoom only after the map is clicked/focused, so the page still scrolls normally.
    m.on('focus click', () => m.scrollWheelZoom.enable())
    m.on('blur mouseout', () => m.scrollWheelZoom.disable())
    return () => {
      m.remove()
      map.current = null
    }
  }, [showTiles])

  useEffect(() => {
    const m = map.current
    const g = layer.current
    if (!m || !g) return
    g.clearLayers()
    const bounds = L.latLngBounds([])
    routes.forEach((r) => {
      const stops = r.sailing.itinerary.filter((d) => d.portId && placeById[d.portId])
      const latlngs = stops.map((d) => {
        const p = placeById[d.portId!]
        return L.latLng(p.lat, p.lng)
      })
      latlngs.forEach((ll) => bounds.extend(ll))
      // Schematic cruise route: straight dashed segments between ports (not the ship’s real track)
      L.polyline(latlngs, { color: r.color, weight: 3.5, opacity: 0.9, dashArray: '10 8', lineCap: 'round' }).addTo(g)

      // Ground legs (independent travel)
      ;(r.ground ?? []).forEach((leg) => {
        const a = placeById[leg.from]
        const b = placeById[leg.to]
        if (!a || !b) return
        L.polyline(
          [
            [a.lat, a.lng],
            [b.lat, b.lng],
          ],
          { color: '#a9532f', weight: 3, opacity: 0.95, dashArray: '2 7', lineCap: 'round' },
        )
          .bindTooltip(leg.label, { sticky: true })
          .addTo(g)
        bounds.extend([a.lat, a.lng])
        bounds.extend([b.lat, b.lng])
      })
      if (r.extensionBase && placeById[r.extensionBase]) {
        const b = placeById[r.extensionBase]
        L.marker([b.lat, b.lng], { icon: baseIcon(), title: `Optional Amalfi Coast stay: ${b.name}`, keyboard: true })
          .bindTooltip(`Optional stay: ${b.name}`, { direction: 'top', offset: [0, -16], className: 'port-label' })
          .on('click', () => cb.current?.(b.id, r.sailing.id))
          .addTo(g)
      }

      // Numbered port markers (group repeat visits to the same port)
      const seen = new Map<string, number[]>()
      stops.forEach((d) => {
        const arr = seen.get(d.portId!) ?? []
        arr.push(d.day)
        seen.set(d.portId!, arr)
      })
      let n = 0
      seen.forEach((days, pid) => {
        const p = placeById[pid]
        const dir = n++ % 2 === 0 ? 'right' : 'left'
        const selected = selectedPortId === pid
        const label = days.length > 1 ? `${days[0]}/${days[days.length - 1]}` : String(days[0])
        L.marker([p.lat, p.lng], { icon: numberIcon(label, r.color, selected), title: `Day ${days.join(' & ')}: ${p.name}`, keyboard: true, riseOnHover: true, zIndexOffset: selected ? 1000 : 0 })
          .bindTooltip(p.name, { direction: dir, offset: [dir === 'right' ? 14 : -14, 0], className: 'port-label', permanent: routes.length === 1 })
          .on('click', () => cb.current?.(pid, r.sailing.id))
          .addTo(g)
      })
    })
    ;(extraPlaces ?? []).forEach((pid) => {
      const p = placeById[pid]
      if (!p) return
      const selected = selectedPortId === pid
      L.circleMarker([p.lat, p.lng], { radius: selected ? 11 : 8, color: '#fff', weight: 3, fillColor: selected ? '#9a7634' : '#a9532f', fillOpacity: 1 })
        .bindTooltip(p.name, { direction: LABEL_DIR[pid] ?? 'right', offset: LABEL_OFFSET[LABEL_DIR[pid] ?? 'right'], className: 'port-label', permanent: true })
        .on('click', () => cb.current?.(pid, ''))
        .addTo(g)
      bounds.extend([p.lat, p.lng])
    })
    if (fitTo === 'amalfi') {
      m.fitBounds(
        L.latLngBounds(
          [40.45, 14.15],
          [40.85, 14.95],
        ),
        { padding: [20, 20] },
      )
    } else if (bounds.isValid()) {
      m.fitBounds(bounds, { padding: [36, 36], maxZoom: 8 })
    }
  }, [routes, selectedPortId, fitTo, extraPlaces])

  return <div ref={el} style={{ height }} className="w-full overflow-hidden rounded-[var(--radius-card)] border border-line" role="region" aria-label={ariaLabel} data-testid="route-map" />
}

export function MapLegend() {
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink" aria-label="Map legend">
      <li className="flex items-center gap-2">
        <svg width="36" height="8" aria-hidden="true">
          <line x1="0" y1="4" x2="36" y2="4" stroke="#24507a" strokeWidth="3.5" strokeDasharray="10 8" />
        </svg>
        Cruise route (schematic — straight lines between ports, not the ship’s actual course)
      </li>
      <li className="flex items-center gap-2">
        <svg width="36" height="8" aria-hidden="true">
          <line x1="0" y1="4" x2="36" y2="4" stroke="#a9532f" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" />
        </svg>
        Our own travel by car / ferry
      </li>
      <li className="flex items-center gap-2">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-terracotta text-[11px] font-bold text-white">⌂</span>
        Optional Amalfi Coast hotel stay
      </li>
    </ul>
  )
}
