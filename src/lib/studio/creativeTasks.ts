// Shared by the composer, disconnected preview and assistant. Only these fixed
// labels may enter a routing hint. The creator's message remains authoritative.
export type CreativeTask = "caption" | "script" | "shot list" | "hooks" | "carousel";
const formats: [CreativeTask, RegExp][] = [
  ["caption", /文案|貼文開場|\b(?:captions?|post copy|opening lines)\b/i],
  ["script", /腳本|分鏡稿|\b(?:scripts?|screenplays?)\b/i],
  ["shot list", /拍攝清單|鏡頭清單|\b(?:shot lists?|plan the shots)\b/i],
  ["hooks", /開場白|開場句|\bhooks?\b/i],
  ["carousel", /輪播|\bcarousels?\b/i],
];

export function creativeTasks(message: string): CreativeTask[] {
  // A comparison, exclusion or transformation may mention inputs the user
  // does not want as outputs. Leave these to the conversational model.
  if (/[?？]|不要|不用|不想|唔好|唔使|只要|只需|或者|還是|定係|而非|而不是|\b(?:no|not|never|without|only|instead|or|versus|vs|don['’]t|skip|exclude|compare)\b/i.test(message)) return [];
  const found = formats.map(([task, re]) => ({ task, index: message.search(re) }))
    .filter(item => item.index >= 0).sort((a, b) => a.index - b.index);
  if (found.length > 1) {
    for (let i = 1; i < found.length; i++) {
      const between = message.slice(found[i-1].index, found[i].index);
      if (/改成|改為|轉成|轉為|\b(?:into|from)\b/i.test(between)) return [];
      if (!/[\n,+&、，；;]|同|和|及|再|並|還有|加上|\b(?:and|then|plus|also)\b/i.test(between)) return [];
    }
  }
  return found.map(item => item.task);
}
