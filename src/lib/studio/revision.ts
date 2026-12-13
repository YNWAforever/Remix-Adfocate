export const revisionOptions = [
  { key: "short", label: ["精簡一點", "Shorter"], instruction: ["精簡內容", "make it shorter"] },
  { key: "natural", label: ["更口語", "More conversational"], instruction: ["改用口語", "use a conversational tone"] },
  { key: "hook", label: ["加強開場", "Stronger opening"], instruction: ["加強開場", "strengthen the opening"] },
  { key: "question", label: ["用問題收尾", "End with a question"], instruction: ["用問題收尾", "end with a question"] },
] as const;

export type Revision = typeof revisionOptions[number]["key"];
type Localize = (zh: string, en: string) => string;

// Reference the last reply through the existing thread. Never copy model output
// into a new user instruction or treat a one-off tone change as brand memory.
export function revisionRequest(selected: readonly Revision[], tx: Localize) {
  const parts = selected.map(key => {
    const {instruction} = revisionOptions.find(option => option.key === key)!;
    return tx(instruction[0], instruction[1]);
  });
  const instructions = parts.length > 2 ? parts.slice(0, -1).join(", ") + ", and " + parts.at(-1) : parts.join(" and ");
  return tx(
    `請調整上一則回覆，${parts.join("、")}。保留已確認的事實，不要新增產品聲稱或優惠。`,
    `Revise the previous reply. Please ${instructions}. Keep confirmed facts and add no product claims or offers.`,
  );
}
