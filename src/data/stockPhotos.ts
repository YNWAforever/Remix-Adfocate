/**
 * Illustrative photos for the public site. They show a mood, not a member: the people are not
 * Adfocate creators. Never caption one with a name, handle, quote or result, and keep
 * <StockNote/> on any page that uses them (Brand Guideline v1.5 p.20 and p.23).
 *
 * The current files are plain grey placeholders. Replace each with a licensed or authorised photo
 * of the same name in public/stock (864 and 432 px wide, 3:4) before release, then check its focus
 * point below. If a photo is ever AI-made, StockNote must say so.
 */
export const STOCK_PHOTOS = {
  "egg-tarts": "50% 18%",
  harbourfront: "30% 42%",
  "skincare-camera": "62% 28%",
  "home-filming": "56% 30%",
  street: "46% 16%",
  "desk-earbuds": "50% 22%",
  "cafe-phone": "56% 24%",
  "sofa-notes": "42% 18%",
} as const satisfies Record<string, string>;
export type StockPhotoId = keyof typeof STOCK_PHOTOS;
