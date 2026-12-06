import {
  Ambulance,
  CarFront,
  Construction,
  Droplets,
  Flame,
  Lightbulb,
  MapPin,
  ShieldExclamationPoint,
  Trash2,
  TriangleExclamationPoint,
  Waves,
  type LucideIcon,
} from 'lucide-react'
import type { ReportCategory } from '../../lib/reports/types'

/** One lucide icon per report category (no emojis in the UI). */
export const CATEGORY_ICONS: Record<ReportCategory, LucideIcon> = {
  fire: Flame,
  flood: Waves,
  medical: Ambulance,
  accident: CarFront,
  crime: ShieldExclamationPoint,
  other_emergency: TriangleExclamationPoint,
  road: Construction,
  utilities: Lightbulb,
  waste: Trash2,
  health_sanitation: Droplets,
  other_issue: MapPin,
}
