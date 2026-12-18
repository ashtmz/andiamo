import {
  Bath,
  Compass,
  Landmark,
  MapPin,
  Mountain,
  ShoppingBag,
  Utensils,
} from 'lucide-react';
import type { SpotCategory } from '../types';

export function CategoryIcon({ category, size = 16 }: { category: SpotCategory; size?: number }) {
  switch (category) {
    case 'gourmet':
      return <Utensils size={size} />;
    case 'scenic':
      return <Mountain size={size} />;
    case 'culture':
      return <Landmark size={size} />;
    case 'stay':
      return <Bath size={size} />;
    case 'shopping':
      return <ShoppingBag size={size} />;
    case 'activity':
      return <Compass size={size} />;
    default:
      return <MapPin size={size} />;
  }
}
