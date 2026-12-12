import type { StudioReviewClient } from "../lib/studio/review";
import type { Mission, MyMission } from "../lib/queries/kocmax";

// Kept in the isolated preview entry. No account records or live actions.
export const sampleMissions = [
  {id:"cafe",slug:"cafe",title:"咖啡店探訪 · Café visit",description:"用一段 30 秒短片記錄店內的手沖體驗。",category:"美食",platforms:["Instagram Reels"],points_reward:200,required_level:"L0",mission_type:"ugc",status:"active",quota:20,filled:5,my_status:"joined"},
  {id:"product",slug:"product",title:"新品試用 · Product review",description:"分享一次真實的開箱體驗，附上三張產品相片。",category:"生活",platforms:["Instagram"],points_reward:150,required_level:"L0",mission_type:"ugc",status:"active",quota:25,filled:8},
  {id:"weekend",slug:"weekend",title:"週末散步 · City walk",description:"介紹你最喜歡的社區小店和一條散步路線。",category:"旅遊",platforms:["Threads","Instagram"],points_reward:320,required_level:"L1",mission_type:"ugc",status:"active",quota:15,filled:3},
] satisfies Mission[];

export const sampleWork: MyMission[] = [
  {id:"submission-cafe",status:"joined",missions:sampleMissions[0],points_awarded:0,created_at:"2026-12-10T08:00:00Z",content_urls:[]},
  {id:"submission-food",status:"approved",missions:{slug:"tasting",title:"試飲日記 · Tasting notes",points_reward:100,mission_type:"ugc"},points_awarded:100,created_at:"2026-12-06T08:00:00Z",content_urls:[]},
];

export const reviewExamples: StudioReviewClient["examples"] = {
  "/creator/campaigns": {
    items:[{title:["七天創作挑戰","Seven-day challenge"],body:["用同一個主題，試拍三種不同的開場。","Explore three different openings for one subject this week."]}],
    prompt:["幫我為七天創作挑戰安排三種開場。","Plan three openings for my seven-day challenge."],
  },
  "/creator/match": {
    items:[{title:["生活與美食","Food and lifestyle"],body:["試試從咖啡店探訪開始，展示你如何把日常體驗寫成品牌故事。","Use a café visit to show how you turn everyday moments into brand stories."]}],
    prompt:["幫我寫一段咖啡品牌合作自薦文案。","Draft a pitch for a coffee brand."],
  },
  "/creator/wallet": {
    items:[
      {title:["可用積分 · 200","Available points · 200"],body:["示例帳戶，沒有可提取的收益。","Sample account. There are no withdrawable earnings."]},
      {title:["試飲日記 +100","Tasting notes +100"],body:["任務獎賞","Mission reward"]},
      {title:["迎新獎賞 +100","Welcome bonus +100"],body:["完成新手設定","Onboarding complete"]},
    ],
  },
  "/creator/academy": {
    items:[
      {title:["開場的三秒","The opening three seconds"],body:["先拍結果，讓觀眾看到值得繼續看的細節，再交代拍攝背景。","Show the result first. Hold on a detail that makes viewers curious, then add context."]},
      {title:["交稿前檢查","Before submission"],body:["核對平台、長度、必須標籤和合作披露，再檢查引用資料的分享權。","Check the platform, duration, required tags, disclosures and permissions for sources."]},
    ],
    prompt:["幫我試寫三個短片開場。","Write three opening lines for a short video."],
  },
  "/creator/explore": {
    items:[{title:["跟着光線走","Follow the light"],body:["在同一個位置，拍下早上、午後和黃昏的變化。","Film one location in the morning, afternoon and at sunset."]}],
    prompt:["將早、午、晚的光線變化寫成 30 秒腳本。","Make a 30-second script about changing light throughout the day."],
  },
  "/creator/news": {
    items:[{title:["工作室更新","Studio update"],body:["現在可以在對話中整理來源、編輯簡報，並在作品庫重開已儲存的版本。","Collect sources, edit briefs in the conversation and reopen saved versions from your library."]}],
  },
  "/creator/passport": {
    items:[{title:["KOC 新手 · 800 XP","KOC starter · 800 XP"],body:["已完成 1 個示例任務，獲得首個任務徽章。","One sample mission completed. First mission badge earned."]}],
    prompt:["幫我整理一段美食創作者的作品集簡介。","Draft a portfolio introduction for a food creator."],
  },
  "/creator/connections": {
    items:[{title:["Instagram · Google Drive","Instagram · Google Drive"],body:["預覽不連接外部帳戶。你可以先用手動描述整理貼文。","External accounts are disconnected in this preview. Try describing a post manually."]}],
    prompt:["幫我檢討一篇貼文，先問我有哪些數據。","Review my post. Ask me which metrics I have."],
  },
  "/creator/profile": {
    items:[{title:["預覽帳戶","Preview account"],body:["這裡不會變更個人資料或公開內容。重新整理會清除所有示例對話和偏好。","This preview cannot change your profile or publish content. Refresh to reset all sample chats and preferences."]}],
  },
};
