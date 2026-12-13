# Profiles: see and post to all your accounts

The **Profiles** tab in 2nd Renaissance shows your YouTube, TikTok, Instagram, Facebook Page
and X accounts in one place (followers, latest posts, views, and YouTube earnings) and lets
you post one finished video to any of them at once.

Every platform signs you in on **its own website**. 2nd Renaissance never sees your
passwords. It keeps only the keys each platform hands back, stored on this PC alongside your
other 2nd Renaissance keys, and you can disconnect any account at any time.

## Before you start

Each platform needs a free "developer app" registered once. That's a settings page on
the platform's developer site that gives 2nd Renaissance permission to post for you. Plan
on about 10 minutes per platform. You only do this once.

Do them in any order. Connect one, check it works, then do the next.

---

## YouTube (about 10 minutes)

1. Go to **console.cloud.google.com** and sign in with the Google account that owns your channel.
2. In the top bar, click the project picker, then **New project**. Name it `2nd Renaissance`, click **Create**, and make sure it's selected.
3. Open the menu (☰) and go to **APIs & Services > Library**. Search for and **Enable** both:
   - **YouTube Data API v3**
   - **YouTube Analytics API** (this is what shows views and earnings)
4. Go to **APIs & Services > OAuth consent screen** (it may be called **Google Auth Platform**).
   - Click **Get started**. App name: `2nd Renaissance`. Support email: yours.
   - Audience: **External**. Contact email: yours. Agree and **Create**.
   - Open **Audience**, and under **Test users** click **Add users** and add your own Google address.
5. Go to **Credentials** (or **Clients**) and click **Create credentials > OAuth client ID**.
   - Application type: **Desktop app**. Name: `2nd Renaissance`. Click **Create**.
6. A box shows **Client ID** and **Client secret**. Copy each into the YouTube card in the Profiles tab, click **Save**, then **Connect**.
7. Your browser opens Google's sign-in. Pick your channel's account. Google will say the app
   "hasn't been verified". That's expected for your own private app, so click **Continue**. Tick all the boxes and continue.
8. The page says **Connected**. Go back to 2nd Renaissance and your channel appears.

**Good to know**
- Earnings show only if your channel is in the YouTube Partner Program. Otherwise you'll see views and watch time.
- Google's free daily allowance covers roughly 6 uploads a day, plenty for one channel.
- While the app is in "Testing", Google may ask you to sign in again about once a week. To stop that, go to **Audience** and click **Publish app**. You don't need Google's review for your own use.

---

## TikTok (about 10 minutes, plus TikTok's review if you want public direct posts)

1. Go to **developers.tiktok.com**, log in with your TikTok account, and accept the developer terms.
2. Click **Manage apps > Connect an app**. Name it `2nd Renaissance`.
3. Fill in the basics (icon, category, description). TikTok asks for a terms and privacy link. You can use your YouTube channel's About page or any page you own.
4. Under **Products**, add **Login Kit** and **Content Posting API**.
   - In **Content Posting API**, turn on **Direct Post**.
   - In **Login Kit**, choose platform **Desktop** and add this redirect URI exactly:
     `http://127.0.0.1:*/callback/`
5. Under **Scopes**, make sure these are added: `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`, `video.upload`, `video.publish`.
6. Open **Sandbox**, create a sandbox, and add your own TikTok account as a **target user**. This lets you use the app right away.
7. Copy the **Client key** and **Client secret** into the TikTok card, click **Save**, then **Connect**, and approve in the browser.

**Posting options**
- **Send to my TikTok inbox** (the default, works right away): the video lands in your TikTok
  notifications. Open TikTok on your phone, tap the notification, add sounds or effects, and post it publicly.
- **Post now**: posts straight to your profile. Until TikTok reviews and approves your app
  (submit it under **App review**), TikTok only allows these to be **private (only me)**.

---

## Instagram (about 10 minutes)

Instagram must be a **professional** account (Creator or Business). No Facebook Page is needed.

1. In the Instagram app: **Settings > Account type and tools > Switch to professional account**. Creator is fine.
2. Go to **developers.facebook.com**, log in, and click **My Apps > Create app**.
3. Choose the use case **Manage messaging & content on Instagram**, then finish creating the app.
4. In the app, open **Instagram > API setup with Instagram login**.
5. Under **Generate access tokens**, click **Add account** and log in to your Instagram.
6. Click **Generate token** next to your account, accept, and **copy** the token.
7. Paste it into the Instagram card and click **Connect**. 2nd Renaissance renews the token automatically before it expires (about 60 days).

**How Instagram posting works**
Instagram doesn't accept a file from your PC. It downloads the video from a public web link.
The easiest way:
1. Put the video in Dropbox, click **Share > Copy link**.
2. Change the end of the link from `?dl=0` to `?dl=1`.
3. Paste it in **Public video link** when you post.

Videos are posted as Reels. Instagram allows up to 100 API posts per day.

---

## Facebook Page (about 10 minutes)

This posts to a Facebook **Page** you manage. Meta doesn't allow apps to post to personal profiles.

1. Go to **developers.facebook.com > My Apps > Create app**. Choose the use case **Manage everything on your Page**.
2. Copy the **App ID** (top of the app dashboard) into the Facebook card.
3. Go to **App settings > Basic**, click **Show** next to **App secret**, and copy it into the card.
4. Open **Tools > Graph API Explorer**.
   - **Meta App**: pick your app. **User or Page**: **User Token**.
   - Under **Permissions**, add `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`.
   - Click **Generate Access Token**, log in, and when asked, **tick the Page** you want to post to.
5. Copy the token, paste it in the card, and click **Connect**.
   2nd Renaissance trades it for a permanent Page key and does not store the token you pasted.
6. If you manage several Pages, type the Page's ID or exact name in the last box before connecting.

---

## X (about 10 minutes, small pay-as-you-go cost)

X charges per request (pay-per-use). A video post costs about 1.5¢, and refreshing your X
stats costs about 3¢. To keep costs down, 2nd Renaissance refreshes X at most every 6 hours
unless you press **Refresh**. Check current prices at developer.x.com.

1. Go to **developer.x.com**, sign in with your X account, and open the **Developer Console**.
2. Add a small amount of credit under **Billing** (for example $5).
3. Create a **Project** and an **App** inside it.
4. In the app, open **User authentication settings > Set up**:
   - App permissions: **Read and write**
   - Type of App: **Native App**
   - Callback URI: `http://127.0.0.1:47321/callback/`
   - Website URL: any link of yours. Click **Save**.
5. Open **Keys and tokens**. Under **OAuth 2.0 Client ID and Client Secret**, copy the **Client ID**
   (and the Client Secret if one is shown) into the X card. Click **Save**, then **Connect**, and approve on X.

Posts are limited to 280 characters, so the title and description are trimmed to fit.

---

## Posting a video

1. Export the finished video from Cinematic Lab as **MP4**.
2. In **Profiles > Post a video**, click **Choose File** and pick it. Wait for "ready".
3. Fill in the title and description. YouTube and Facebook use the title. TikTok, Instagram and X use the description as the caption.
4. Tick the platforms and choose each one's visibility.
5. Click **Post**. Each platform shows its own progress bar, and a link to the post when it's done.
   If one platform fails, the others still finish, and the error says what to fix.

The video is copied to a temporary folder while it uploads and deleted afterwards. It's
read in small pieces, so even long videos don't strain a 4 GB PC.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Fill in … first" | Paste the keys from the setup steps and click **Save**. |
| Browser didn't open | Click **open the sign-in page** under the card. |
| "sign-in expired" | Click **Reconnect** on that platform. |
| Google: "Access blocked" | Add your Google address as a **Test user** (YouTube step 4). |
| TikTok: "isn't allowed for this account" | Use **Send to my TikTok inbox**, or get the app approved by TikTok. |
| Instagram: "couldn't process the video" | Make sure the link downloads the file directly (Dropbox `?dl=1`). |
| X: 402 or "credits" error | Add credit under Billing on developer.x.com. |

## For developers

- Module contract: see `renaissance/README.md`. Routes live under `/api/profiles`, and the panel is `panel.js`.
- `service.js` holds sign-in (OAuth 2.0 + PKCE on a one-shot 127.0.0.1 listener), token refresh, overview cache, and upload jobs.
  `providers/<id>.js` holds one file per platform with `authUrl/exchange/refresh` (or `tokenFromPaste`), `profile`, and `upload`.
- Keys and tokens are stored only through `ctx.secrets` (`profiles.<id>.config`, `profiles.<id>.tokens`) and never sent back to the UI.
- Events: `profiles.upload` (job progress), `profiles.connected`, `profiles.error`.
- Tests: `node --test modules/profiles/test/*.test.js` (no network, platforms are mocked).
