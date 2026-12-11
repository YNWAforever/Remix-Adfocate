import {
  Banknote, Book, BookOpen, Camera, CircleCheck, Clapperboard, ClipboardList, Coins, CreditCard, Fish, Folder,
  Gift, IdCard, Landmark, Leaf, Mic, NotebookPen, Plane, ShoppingBag, Smartphone, Soup, Sparkles, Sprout, Star,
  Target, TrendingUp, Upload, User, Wallet, type LucideIcon,
} from "lucide-react";

// Academy rows keep an "emoji" field that staff fill in the admin. The app shows a
// matching lucide icon instead of the emoji itself; anything unmapped gets BookOpen.
const ICONS: Record<string, LucideIcon> = {
  "⭐": Star, "🎁": Gift, "🎯": Target, "👤": User, "💰": Wallet, "📤": Upload, "🪙": Coins, "🪪": IdCard,
  "✈": Plane, "🌿": Leaf, "🍜": Soup, "💄": Sparkles, "💳": CreditCard, "🛍": ShoppingBag,
  "✅": CircleCheck, "🎙": Mic, "🎣": Fish, "💵": Banknote, "📁": Folder, "📈": TrendingUp, "📝": NotebookPen,
  "📸": Camera, "🌱": Sprout, "🎬": Clapperboard, "🏦": Landmark, "📋": ClipboardList, "📕": Book, "📱": Smartphone,
};

/** Strips emoji variation selectors and spaces so "✈️" and "✈" match the same icon. */
function normalize(emoji: string | null | undefined): string {
  return (emoji ?? "").replace(/[︎️\s]/g, "");
}

export function academyIconFor(emoji: string | null | undefined): LucideIcon {
  return ICONS[normalize(emoji)] ?? BookOpen;
}

/** Decorative icon for an Academy item, chosen from its emoji field. */
export function AcademyIcon({ emoji, size = 22, className }: { emoji: string | null | undefined; size?: number; className?: string }) {
  const Icon = academyIconFor(emoji);
  return <Icon size={size} aria-hidden className={className ?? "shrink-0 text-[var(--a-magenta,#C4007A)]"} />;
}
