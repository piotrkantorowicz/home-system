import {
  Baby,
  Book,
  Briefcase,
  Bus,
  Car,
  Coffee,
  Dumbbell,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Leaf,
  Music,
  PawPrint,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  Scissors,
  Shield,
  Shirt,
  ShoppingCart,
  Smartphone,
  Sofa,
  Sun,
  Tv,
  Utensils,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import type { Category } from '../types';

/** The names of the server's fixed lists, in its order; a test compares the two. */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  home: Home,
  zap: Zap,
  car: Car,
  'heart-pulse': HeartPulse,
  sun: Sun,
  'graduation-cap': GraduationCap,
  receipt: Receipt,
  utensils: Utensils,
  coffee: Coffee,
  shirt: Shirt,
  baby: Baby,
  'paw-print': PawPrint,
  gift: Gift,
  plane: Plane,
  bus: Bus,
  fuel: Fuel,
  wrench: Wrench,
  sofa: Sofa,
  smartphone: Smartphone,
  tv: Tv,
  music: Music,
  book: Book,
  dumbbell: Dumbbell,
  scissors: Scissors,
  pill: Pill,
  'piggy-bank': PiggyBank,
  briefcase: Briefcase,
  leaf: Leaf,
  shield: Shield,
};

/** Written out in full, because Tailwind reads the class names from the source. */
export const CATEGORY_COLOURS: Record<string, { tile: string; fill: string }> = {
  red: { tile: 'bg-category-red/12 text-category-red', fill: 'bg-category-red' },
  orange: { tile: 'bg-category-orange/12 text-category-orange', fill: 'bg-category-orange' },
  yellow: { tile: 'bg-category-yellow/12 text-category-yellow', fill: 'bg-category-yellow' },
  green: { tile: 'bg-category-green/12 text-category-green', fill: 'bg-category-green' },
  teal: { tile: 'bg-category-teal/12 text-category-teal', fill: 'bg-category-teal' },
  blue: { tile: 'bg-category-blue/12 text-category-blue', fill: 'bg-category-blue' },
  purple: { tile: 'bg-category-purple/12 text-category-purple', fill: 'bg-category-purple' },
  pink: { tile: 'bg-category-pink/12 text-category-pink', fill: 'bg-category-pink' },
  brown: { tile: 'bg-category-brown/12 text-category-brown', fill: 'bg-category-brown' },
  grey: { tile: 'bg-category-grey/12 text-category-grey', fill: 'bg-category-grey' },
};

const GREY = { tile: 'bg-category-grey/12 text-category-grey', fill: 'bg-category-grey' };

export const categoryIcon = (icon: string | undefined) => CATEGORY_ICONS[icon ?? ''] ?? Receipt;

export const categoryColour = (colour: string | undefined) =>
  CATEGORY_COLOURS[colour ?? ''] ?? GREY;

const builtIn = (code: string, icon: string, colour: string): Category => ({
  code,
  name: null,
  icon,
  colour,
  isArchived: false,
  revision: 0,
});

/** What a budget has before anybody changes a category; it stands in while the list is not there. */
export const BUILT_IN_CATEGORIES: Category[] = [
  builtIn('Groceries', 'shopping-cart', 'green'),
  builtIn('Housing', 'home', 'brown'),
  builtIn('Utilities', 'zap', 'yellow'),
  builtIn('Transport', 'car', 'blue'),
  builtIn('Health', 'heart-pulse', 'red'),
  builtIn('Leisure', 'sun', 'orange'),
  builtIn('Education', 'graduation-cap', 'purple'),
  builtIn('Other', 'receipt', 'grey'),
];

export const isBuiltIn = (code: string) => BUILT_IN_CATEGORIES.some((c) => c.code === code);

/** The category that is always there: the import falls back to it, so it cannot be archived. */
export const OTHER_CATEGORY = 'Other';

/** Where a new expense starts, unless the household archived it. */
export const DEFAULT_CATEGORY = 'Groceries';
