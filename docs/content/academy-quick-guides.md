# Academy: Quick Guides content

The eight Quick Guides at the top of the Academy page had Chinese bodies only, so English readers
saw Chinese. Several also no longer matched the studio: the Account guide said WhatsApp was the
only way to sign in, the Levels guide left out XP from joining and submitting and the
verification rule for L2 and above, and the Chinese text was in spoken Cantonese.

Each guide below has a Chinese body (body_zh) and an English body (body_en). A platform admin
opens the guide in the admin Academy editor (`/admin/academy`, kind "Guide doc"), pastes both
bodies into their fields and saves.

The copy describes only what the studio does today and leaves out features that have not
launched. Level names and XP thresholds come from `src/lib/levels.ts`; the L2 verification rule
from `server/lib/trust.ts`. `src/components/AcademyQuickGuides.test.ts` checks both.

## account

### body_zh

````markdown
你可以用以下方式登入：

- **電郵及密碼**：用註冊時設定的電郵及密碼登入。忘記密碼時，按「忘記密碼？」重設。
- **一次性登入連結**：輸入電郵，我們會寄出登入連結，毋須密碼。
- 登入頁如顯示 **Google** 或 **WhatsApp** 選項，亦可用這些方式登入。

首次登入後，入門引導會協助你選擇內容範疇及完善帳戶資料。

如需登出，請到「個人檔案」頁面按「登出」。收不到登入連結或驗證碼時，請檢查電郵或號碼是否正確，稍等片刻再試。
````

### body_en

````markdown
You can sign in with:

- **Email and password**: the email and password you signed up with. If you forget your password, choose "Forgot your password?" to reset it.
- **A one-time sign-in link**: enter your email and we send you a link, so no password is needed.
- **Google** or **WhatsApp**, when the sign-in page shows those options.

After your first sign-in, a short setup helps you choose your content categories and complete your account details.

To sign out, open your Profile and choose Sign Out. If a sign-in link or code does not arrive, check that the email or number is right, wait a moment and try again.
````

## leveling

### body_zh

````markdown
**經驗值**決定你的等級。作品通過審核會增加經驗值；部分任務在加入及提交時亦會給予經驗值，先交草稿的任務則不會在加入時給予。經驗值達到門檻後會自動升級。

| 等級 | 名稱 | 所需經驗值 |
| --- | --- | --- |
| L0 | 新加入創作者 | 0 |
| L1 | KOC 新手 | 500 |
| L2 | 信譽 KOC | 2,000 |
| L3 | 微型創作者 | 6,000 |
| L4 | 微網紅 | 15,000 |
| L5 | 網紅 | 40,000 |
| L6 | 創作者企業家 | 100,000 |

**L2 或以上需要驗證帳號**。未驗證擁有權的社交帳號時，等級最多顯示為 L1。要解鎖 L2 或以上的任務及課程，你需要足夠經驗值，以及最少一個已驗證擁有權的社交帳號。

你的等級及經驗值進度會顯示在個人檔案及創作者護照，部分任務及課程只開放給指定等級。
````

### body_en

````markdown
**XP** sets your level. Approved work adds XP. Some missions also add XP when you join and submit; draft-first missions add none for joining. Once your XP reaches a threshold, you level up automatically.

| Level | Name | XP needed |
| --- | --- | --- |
| L0 | Newcomer | 0 |
| L1 | KOC Starter | 500 |
| L2 | Trusted KOC | 2,000 |
| L3 | Nano Creator | 6,000 |
| L4 | Micro-Influencer | 15,000 |
| L5 | Influencer | 40,000 |
| L6 | Creator Entrepreneur | 100,000 |

**L2 and above need a verified account.** Without a social account whose ownership is verified, your level shows as L1 at most. To unlock L2+ missions and courses you need the XP and at least one social account with verified ownership.

Your level and XP progress show on your Profile and creator passport, and some missions and courses are open to certain levels only.
````

## missions

### body_zh

````markdown
任務有兩種參加方式，任務頁會顯示是哪一種：

- **公開**：按「加入任務」即可開始，毋須等候審批。
- **申請**：按「申請任務」提交申請，團隊接受後才可開始。

加入前，請在任務頁看清楚交付內容、注意事項、發佈平台、名額及資格。名額有限，部分任務只開放給指定等級。

任務的完成方式亦分兩種：

- **先發佈後提交**：發佈內容後，提交帖子連結供審核。
- **先交草稿**：先在任務工作區提交草稿；草稿獲批後才發佈，再提交發佈證明。

你可以在「我的任務」查看每個任務的進度及下一步。
````

### body_en

````markdown
You take part in a mission in one of two ways, and the mission page shows which:

- **Open**: press Join Mission to start straight away, with no approval needed.
- **Application**: press Apply for Mission. You can start once the team accepts you.

Before you join, check the mission page for the deliverables, requirements, platforms, places and eligibility. Places are limited, and some missions are open to certain levels only.

Missions are also completed in one of two ways:

- **Publish, then submit**: post your content, then submit the link for review.
- **Draft first**: submit a draft in the mission workspace. Publish only after the draft is approved, then submit proof of publication.

You can follow every mission's progress and next step under My work.
````

## submission

### body_zh

````markdown
加入任務後，按任務要求創作內容，然後提交：

- **先發佈後提交的任務**：貼上已發佈內容的完整連結，以 `https://` 開頭，每行一條。
- **先交草稿的任務**：先提交草稿；草稿獲批後才發佈，再按工作區指示提交發佈證明。草稿未獲批前，請不要發佈。

提交後，狀態會顯示為「已提交」或「審批中」。團隊審核後：

- **通過**：積分及經驗值會加到你的帳戶。
- **要求修改**：按指示修改後再提交。
- **拒絕**：會列明原因，該次提交不會獲得積分。

發佈後請按任務要求保留帖子，不要提早刪除。你可以在「我的任務」隨時查看最新狀態。
````

### body_en

````markdown
After you join a mission, create your content as the brief asks, then submit it:

- **Publish-then-submit missions**: paste the full link to your published content, starting with `https://`, one link per line.
- **Draft-first missions**: submit a draft first. Publish only after the draft is approved, then submit proof of publication as the workspace asks. Do not publish before the draft is approved.

Your submission then shows as Submitted or Under review. Once the team reviews it:

- **Approved**: points and XP are added to your account.
- **Changes requested**: make the changes and submit again.
- **Rejected**: the reason is shown, and that submission earns no points.

Keep the post up for as long as the brief asks. You can check the latest status at any time under My work.
````

## points

### body_zh

````markdown
**積分**在作品通過審核後加到你的帳戶，部分活動（例如迎新及挑戰）亦會給予積分。被拒絕的提交不會獲得積分。

積分可在「積分兌換」換領禮品或優惠碼。你可以在「錢包」查看積分餘額及每一筆積分記錄；如積分設有到期日，錢包亦會顯示。
````

### body_en

````markdown
**Points** are added to your account when your work is approved. Some activities, such as the welcome bonus and challenges, also award points. A rejected submission earns no points.

Spend points under Rewards on gifts or discount codes. The Wallet shows your points balance and every points entry, and any expiry date that applies.
````

## redemption

### body_zh

````markdown
累積足夠積分後，可在「積分兌換」換領禮品或優惠碼。每份獎賞都標明所需積分；只有你確認兌換後，積分才會扣除。

- 標示「已換罄」的獎賞暫時不能兌換。
- 如獎賞在你確認時剛好換罄，或積分不足，兌換不會完成，亦不會扣除積分。

已換領的禮品及優惠碼可在「兌換記錄」查看。兌換完成後積分不會退回，換領前請確認選擇正確。
````

### body_en

````markdown
Once you have enough points, redeem them under Rewards for gifts or discount codes. Every reward shows its points cost, and points are only deducted after you confirm.

- A reward marked Sold Out cannot be redeemed for now.
- If a reward sells out as you confirm, or you do not have enough points, the redemption does not go through and no points are used.

Your gifts and codes are listed under Redemption History. Points are not returned once a redemption is complete, so check your choice before you confirm.
````

## wallet

### body_zh

````markdown
錢包分為兩部分，分開計算：

- **積分**：用來兌換禮品或優惠碼。這裏會顯示積分餘額、每一筆積分記錄，以及適用的到期日。
- **現金獎賞**：只會在任務註明有現金獎賞時出現，並另行發放。「處理中的獎賞」不是付款，亦不能提取。

現金獎賞不能用來兌換禮品，積分亦不能換成現金。
````

### body_en

````markdown
The Wallet has two separate parts:

- **Points**: for redeeming gifts or discount codes. It shows your points balance, every points entry and any expiry date that applies.
- **Cash credits**: only for missions that list a cash reward, and paid separately. A pending reward is not a payment and cannot be withdrawn.

Cash credits cannot be spent on gifts, and points cannot be exchanged for cash.
````

## profile

### body_zh

````markdown
個人檔案讓品牌認識你：

- **顯示名稱及頭像**：方便品牌一眼認出你。
- **內容範疇**：例如美容、餐飲或旅遊，幫助配對合適的任務。
- **社交帳號**：例如 Instagram、TikTok、YouTube 或小紅書。自行填寫、已同步資料及已驗證擁有權是不同狀態，檔案會分別標示。

**創作者護照**會按你的檔案及任務記錄，顯示你的等級、各項分數及已獲得的徽章。你可以決定是否建立護照的公開連結，亦可隨時撤銷。

資料愈完整，愈容易配對到適合你的任務。
````

### body_en

````markdown
Your profile helps brands get to know you:

- **Display name and photo**: so brands recognise you at a glance.
- **Content categories**: such as beauty, food or travel, to match you with the right missions.
- **Social accounts**: such as Instagram, TikTok, YouTube or Xiaohongshu. Self-reported details, synced data and verified ownership are different states, and your profile labels each one.

Your **creator passport** shows your level, scores and badges, based on your profile and mission history. You decide whether to create its public link, and you can revoke it at any time.

The more complete your profile, the easier it is to match you with missions that suit you.
````
