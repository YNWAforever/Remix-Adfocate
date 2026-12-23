import type { LocalizedText } from "./legacyAdfocateContent";
import type { StockPhotoId } from "./stockPhotos";

/** The seven content categories creators choose in KOCmax onboarding (OnboardingSteps.tsx). */
export const COMMUNITY_CATEGORIES = ["餐飲", "旅遊", "美容", "生活", "科技", "媽媽", "寵物"] as const;
export type CommunityCategory = (typeof COMMUNITY_CATEGORIES)[number];

export type CommunityIdea = {
  id: string;
  category: CommunityCategory;
  format: "Reel" | "Shorts" | "YouTube" | "Threads" | "Carousel" | "Story";
  title: LocalizedText;
  shots: [LocalizedText, LocalizedText, LocalizedText];
  /** Illustrative photo; ideas without one have a drawing in CommunityArt.tsx. */
  photo?: StockPhotoId;
  /** Crop for the photo when it should differ from the default. */
  focus?: string;
};

/**
 * Starter ideas written by the Adfocate team. They are prompts, not posts: never add a creator
 * name, a handle, a quote or a result here. Real creator work needs its owner's authorisation.
 */
export const communityIdeas: CommunityIdea[] = [
  { id: "first-bite", category: "餐飲", format: "Reel", photo: "egg-tarts",
    title: { en: "Cha chaan teng tea set, starting from the first bite", zh: "茶餐廳下午茶，由第一口開始拍" },
    shots: [
      { en: "Open on the bite, sound on", zh: "第一個鏡頭就是咬下去，保留現場聲音" },
      { en: "Pull back to show the whole table", zh: "拉遠，看到整張枱" },
      { en: "Say who you would bring here", zh: "說說你會帶誰來" },
    ] },
  { id: "ferry-timetable", category: "旅遊", format: "Carousel", photo: "harbourfront",
    title: { en: "An outlying island, planned around the ferry", zh: "跟着渡輪班次，玩一個離島" },
    shots: [
      { en: "Start with the timetable", zh: "第一頁放船期" },
      { en: "One stop per slide", zh: "每頁一個地點" },
      { en: "Last slide: the ferry you should not miss", zh: "最後一頁：不可錯過的尾班船" },
    ] },
  { id: "one-tram-line", category: "旅遊", format: "Shorts", photo: "street",
    title: { en: "One tram line, three stops, one view", zh: "一條電車線，三個站，一個風景" },
    shots: [
      { en: "Front seat, upper deck", zh: "上層第一排座位" },
      { en: "One small detail at each stop", zh: "每個站只拍一個小細節" },
      { en: "End where the street opens up", zh: "在街景開闊起來的地方收尾" },
    ] },
  { id: "texture-first", category: "美容", format: "Reel", photo: "skincare-camera",
    title: { en: "Skincare: texture first, face second", zh: "護膚品，先拍質地，再拍塗上後的樣子" },
    shots: [
      { en: "One drop, close up, by a window", zh: "窗邊特寫，只拍一滴" },
      { en: "How it sits on skin, no filter", zh: "塗上之後的樣子，不加濾鏡" },
      { en: "Say who it suits and who it doesn’t", zh: "說說適合誰，不適合誰" },
    ] },
  { id: "one-corner", category: "生活", format: "Reel", photo: "home-filming",
    title: { en: "One corner of a small flat, before and after", zh: "小小家居一角，整理前後" },
    shots: [
      { en: "Leave the mess in the first shot", zh: "第一個鏡頭，凌亂照拍" },
      { en: "Keep the camera in one spot", zh: "鏡頭位置固定不動" },
      { en: "Show what you decided not to buy", zh: "說說你決定不買甚麼" },
    ] },
  { id: "mtr-test", category: "科技", format: "Shorts", photo: "desk-earbuds",
    title: { en: "Take noise-cancelling earbuds on the MTR", zh: "把降噪耳機帶到港鐵試用" },
    shots: [
      { en: "Record the platform without them", zh: "先錄下月台的聲音" },
      { en: "Same spot, earbuds in", zh: "同一位置，戴上耳機" },
      { en: "Name one thing you would change", zh: "說一個你想改善的地方" },
    ] },
  { id: "school-bag", category: "媽媽", format: "Reel",
    title: { en: "Pack a school bag in thirty seconds", zh: "三十秒收拾好書包" },
    shots: [
      { en: "Lay everything out from above", zh: "由上而下，拍齊所有物品" },
      { en: "Pack it in one take", zh: "一鏡到底收拾好" },
      { en: "Finish on the thing you always forget", zh: "最後拍那件總是忘記的東西" },
    ] },
  { id: "shop-cat", category: "寵物", format: "Shorts",
    title: { en: "A shop cat’s working day", zh: "店舖貓的一天" },
    shots: [
      { en: "Ask the shop owner first", zh: "先徵求店主同意" },
      { en: "Film at cat height", zh: "用貓的高度拍攝" },
      { en: "Let the cat decide the ending", zh: "結局由貓決定" },
    ] },
  { id: "warm-egg-tart", category: "餐飲", format: "Threads", photo: "cafe-phone",
    title: { en: "Which bakery still has warm egg tarts at four?", zh: "下午四時，哪間餅店的蛋撻仍然是熱的？" },
    shots: [
      { en: "Post the question with one photo", zh: "一條問題，配一張相" },
      { en: "Reply to every answer", zh: "回覆每一個答案" },
      { en: "Come back with your own pick", zh: "再分享你自己的首選" },
    ] },
  { id: "seven-days", category: "美容", format: "Carousel", photo: "skincare-camera", focus: "50% 96%",
    title: { en: "Day one and day seven, same angle", zh: "第一日與第七日，同一角度" },
    shots: [
      { en: "Same light, no filter", zh: "同一光線，不加濾鏡" },
      { en: "Note what you used and how often", zh: "寫下用量和次數" },
      { en: "Say what did not change", zh: "也說說沒有改變的地方" },
    ] },
  { id: "typhoon-day", category: "生活", format: "Story",
    title: { en: "What a typhoon day at home looks like", zh: "颱風日，在家怎樣過" },
    shots: [
      { en: "The view from your window", zh: "窗外的景象" },
      { en: "What you cooked with what you had", zh: "用家中現有材料煮了甚麼" },
      { en: "Ask followers for theirs", zh: "問問大家的颱風日" },
    ] },
  { id: "one-week-verdict", category: "科技", format: "YouTube", photo: "sofa-notes",
    title: { en: "One gadget, one week, one honest verdict", zh: "一件新工具，用足一星期再講真話" },
    shots: [
      { en: "Unbox it, then stop filming", zh: "開箱之後，先停止拍攝" },
      { en: "One clip a day of real use", zh: "每天拍一段真實使用片段" },
      { en: "Say who should skip it", zh: "說明哪些人不適合" },
    ] },
  { id: "rainy-saturday", category: "媽媽", format: "Carousel",
    title: { en: "Rainy Saturday, three things to do indoors", zh: "下雨的星期六，三個室內活動" },
    shots: [
      { en: "What you need, in one photo", zh: "一張相拍齊所需物品" },
      { en: "How long each one really lasts", zh: "每個活動真正能玩多久" },
      { en: "Keep children’s faces out of frame", zh: "不拍小朋友的樣貌" },
    ] },
  { id: "new-toy", category: "寵物", format: "Reel",
    title: { en: "New toy, first five minutes, no script", zh: "新玩具，最初五分鐘，沒有劇本" },
    shots: [
      { en: "Set the phone down and wait", zh: "放好手機，等牠自己來" },
      { en: "Keep the part where nothing happens", zh: "保留甚麼都沒發生的一段" },
      { en: "Show the toy a week later", zh: "一星期後再拍那件玩具" },
    ] },
];
