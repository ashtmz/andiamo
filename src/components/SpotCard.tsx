import { Bookmark, Camera, CheckCircle2, MapPin, Star } from 'lucide-react';
import { CATEGORY_MAP, PRIORITY_LABELS, STATUS_LABELS } from '../lib/constants';
import { usePhotoSrc } from '../lib/photoUrl';
import type { Community, Spot } from '../types';
import { CategoryIcon } from './CategoryIcon';

interface SpotCardProps {
  spot: Spot;
  community?: Community;
  onSelect: (spot: Spot) => void;
  onQuickVisit: (spot: Spot) => void;
}

export function SpotCard({ spot, community, onSelect, onQuickVisit }: SpotCardProps) {
  const category = CATEGORY_MAP[spot.category] || CATEGORY_MAP.other;
  const coverPhoto = spot.photos[0];
  const coverSrc = usePhotoSrc(coverPhoto, 512);

  const latestVisit =
    spot.visits.length > 0
      ? [...spot.visits].sort((a, b) => b.date.localeCompare(a.date))[0]
      : null;

  return (
    <article className="spot-card" onClick={() => onSelect(spot)}>
      <div className="spot-cover">
        {coverSrc ? (
          <img src={coverSrc} alt={spot.name} loading="lazy" />
        ) : (
          <div
            className="spot-cover-placeholder"
            style={{ backgroundColor: category.bgColor, color: category.color }}
          >
            <CategoryIcon category={spot.category} size={32} />
            <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>{category.label}</span>
          </div>
        )}

        <span className={`status-badge ${spot.status}`}>
          {spot.status === 'want' ? <Bookmark size={12} /> : <CheckCircle2 size={12} />}
          {STATUS_LABELS[spot.status]}
        </span>

        {spot.photos.length > 0 && (
          <span className="photo-count-badge">
            <Camera size={12} />
            {spot.photos.length}
          </span>
        )}
      </div>

      <div className="spot-body">
        <div className="spot-meta-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span
              className="category-tag"
              style={{ backgroundColor: category.bgColor, color: category.color }}
            >
              <CategoryIcon category={spot.category} size={12} />
              {category.label}
            </span>
            {community && (
              <span className="community-badge">
                <span className="community-dot sm" style={{ backgroundColor: community.color }} />
                {community.name}
              </span>
            )}
          </div>
          {spot.area && (
            <span className="area-text">
              <MapPin size={12} />
              {spot.area}
            </span>
          )}
        </div>

        <h3 className="spot-title">{spot.name}</h3>

        {spot.memo && <p className="spot-memo">{spot.memo}</p>}

        {spot.tags.length > 0 && (
          <div className="spot-tags">
            {spot.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="tag-chip">
                #{tag}
              </span>
            ))}
          </div>
        )}

        <div className="spot-footer">
          {spot.status === 'visited' && latestVisit ? (
            <>
              <span className="rating-stars" aria-label={`評価 ${latestVisit.rating} / 5`}>
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    size={13}
                    fill={idx < latestVisit.rating ? '#f59e0b' : 'none'}
                    color={idx < latestVisit.rating ? '#f59e0b' : '#cbd5e1'}
                  />
                ))}
              </span>
              <span>
                {latestVisit.date}
                {spot.visits.length > 1 ? `（計${spot.visits.length}回）` : ''}
              </span>
            </>
          ) : (
            <>
              <span>{spot.priority ? PRIORITY_LABELS[spot.priority] : '行きたいリスト'}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickVisit(spot);
                }}
              >
                <CheckCircle2 size={13} />
                行った記録
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
