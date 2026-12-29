import {
  Activity,
  BarChart3,
  CreditCard,
  Home,
  Newspaper,
  Radio,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: '/dashboard' | '/report' | '/briefing' | '/spend' | '/cards' | '/news';
  label: string;
  icon: LucideIcon;
}

/** Shared between BottomNav (mobile) and SidebarNav (desktop) so the two never drift. */
export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/spend', label: 'Activity', icon: Activity },
  { href: '/cards', label: 'Cards', icon: CreditCard },
  { href: '/news', label: 'News', icon: Newspaper },
  { href: '/report', label: 'Reports', icon: BarChart3 },
  { href: '/briefing', label: 'Briefing', icon: Radio },
];
