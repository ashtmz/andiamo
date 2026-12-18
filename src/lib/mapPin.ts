import L from 'leaflet';
import { CATEGORY_MAP } from './constants';
import type { SpotCategory, SpotStatus } from '../types';

export function createSpotDivIcon(status: SpotStatus): L.DivIcon {
  const color = status === 'want' ? '#0d9488' : '#d97706';
  const html = `
    <div style="display:flex;align-items:center;justify-content:center;width:30px;height:36px;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.35));">
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 0C6.268 0 0 6.268 0 14C0 24.5 14 36 14 36C14 36 28 24.5 28 14C28 6.268 21.732 0 14 0Z" fill="${color}"/>
        <circle cx="14" cy="14" r="6" fill="#ffffff"/>
      </svg>
    </div>
  `;
  return L.divIcon({
    className: 'andiamo-pin-wrapper',
    html,
    iconSize: [30, 36],
    iconAnchor: [15, 36],
    popupAnchor: [0, -34],
  });
}

export function createDraftPinIcon(status: SpotStatus): L.DivIcon {
  const color = status === 'want' ? '#0d9488' : '#d97706';
  const ringColor = status === 'want' ? 'rgba(13,148,136,0.28)' : 'rgba(217,119,6,0.28)';
  const html = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:44px;cursor:grab;">
      <span class="andiamo-draft-pulse" style="background:${ringColor};"></span>
      <svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:relative;z-index:2;filter:drop-shadow(0 3px 6px rgba(15,23,42,0.4));">
        <path d="M16 1C7.716 1 1 7.716 1 16C1 27.5 16 39 16 39C16 39 31 27.5 31 16C31 7.716 24.284 1 16 1Z" fill="${color}" stroke="#ffffff" stroke-width="2.5"/>
        <circle cx="16" cy="16" r="5.5" fill="#ffffff"/>
      </svg>
    </div>
  `;
  return L.divIcon({
    className: 'andiamo-pin-wrapper',
    html,
    iconSize: [38, 44],
    iconAnchor: [19, 41],
  });
}

export function createPoiDivIcon(category: SpotCategory): L.DivIcon {
  const color = CATEGORY_MAP[category]?.color || '#475569';
  const html = `
    <div class="andiamo-poi-dot" style="background:${color};">
      <span></span>
    </div>
  `;
  return L.divIcon({
    className: 'andiamo-pin-wrapper',
    html,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}
