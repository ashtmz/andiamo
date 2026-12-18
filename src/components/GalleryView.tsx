import { useMemo, useState } from 'react';
import { Camera } from 'lucide-react';
import { STATUS_LABELS } from '../lib/constants';
import { usePhotoSrc } from '../lib/photoUrl';
import type { Spot, SpotPhoto, SpotStatus } from '../types';

interface GalleryViewProps {
  spots: Spot[];
  onSelectSpot: (spot: Spot) => void;
}

interface FlattenedPhoto {
  spot: Spot;
  photo: SpotPhoto;
}

function GalleryThumb({
  item,
  onOpen,
}: {
  item: FlattenedPhoto;
  onOpen: () => void;
}) {
  const src = usePhotoSrc(item.photo, 512);
  return (
    <div className="gallery-item" onClick={onOpen}>
      {src ? (
        <img src={src} alt={item.photo.caption || item.spot.name} loading="lazy" />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--text-light)',
            fontSize: '0.8rem',
          }}
        >
          画像を読み込めません
        </div>
      )}
      <div className="gallery-caption">
        <strong>{item.spot.name}</strong>
        <span>
          {item.spot.area || STATUS_LABELS[item.spot.status]}
          {item.photo.caption ? `・${item.photo.caption}` : ''}
        </span>
      </div>
    </div>
  );
}

function GalleryLightbox({
  item,
  onClose,
  onOpenSpot,
}: {
  item: FlattenedPhoto;
  onClose: () => void;
  onOpenSpot: () => void;
}) {
  const src = usePhotoSrc(item.photo, 1920);
  return (
    <div className="lightbox-backdrop" onClick={onClose}>
      <div
        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
        onClick={(e) => e.stopPropagation()}
      >
        {src && <img className="lightbox-img" src={src} alt={item.photo.caption || item.spot.name} />}
        <div className="lightbox-bar">
          <strong>{item.spot.name}</strong>
          {item.photo.caption && <span>{item.photo.caption}</span>}
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSpot}>
            スポット詳細を開く
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

export function GalleryView({ spots, onSelectSpot }: GalleryViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SpotStatus>('all');
  const [activeItem, setActiveItem] = useState<FlattenedPhoto | null>(null);

  const photos = useMemo(() => {
    const items: FlattenedPhoto[] = [];
    for (const spot of spots) {
      if (statusFilter !== 'all' && spot.status !== statusFilter) continue;
      for (const photo of spot.photos) {
        items.push({ spot, photo });
      }
    }
    return items.sort((a, b) => b.photo.createdAt.localeCompare(a.photo.createdAt));
  }, [spots, statusFilter]);

  return (
    <div>
      <div className="summary-strip">
        <div className="stat-chips">
          <button
            type="button"
            className={`stat-chip ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            すべて ({spots.reduce((acc, s) => acc + s.photos.length, 0)}枚)
          </button>
          <button
            type="button"
            className={`stat-chip visited ${statusFilter === 'visited' ? 'active' : ''}`}
            onClick={() => setStatusFilter('visited')}
          >
            行ったスポット
          </button>
          <button
            type="button"
            className={`stat-chip want ${statusFilter === 'want' ? 'active' : ''}`}
            onClick={() => setStatusFilter('want')}
          >
            行きたいスポット
          </button>
        </div>
      </div>

      {photos.length === 0 ? (
        <div className="empty-state">
          <Camera size={36} color="var(--text-light)" />
          <h3>写真がまだありません</h3>
          <p>
            スポット詳細画面から旅先の写真やお店の写真を添付すると、ここに一覧表示されます。
          </p>
        </div>
      ) : (
        <div className="gallery-grid">
          {photos.map((item) => (
            <GalleryThumb
              key={`${item.spot.id}_${item.photo.id}`}
              item={item}
              onOpen={() => setActiveItem(item)}
            />
          ))}
        </div>
      )}

      {activeItem && (
        <GalleryLightbox
          item={activeItem}
          onClose={() => setActiveItem(null)}
          onOpenSpot={() => {
            const target = activeItem.spot;
            setActiveItem(null);
            onSelectSpot(target);
          }}
        />
      )}
    </div>
  );
}
