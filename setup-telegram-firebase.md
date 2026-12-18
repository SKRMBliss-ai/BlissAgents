# Telegram Bot Setup for Firebase Deployment

Your app is deployed on Firebase, so the bot will run on **Google Cloud Functions** (serverless, always on).

## Step 1: Set Firebase environment variables

Run these commands from your project root:

```bash
firebase functions:secrets:set TELEGRAM_BOT_TOKEN
# When prompted, paste: 8607783867:AAGPFk8TmLRk8SdqxF8TWYqFCAa6kf0Pm6o

firebase functions:secrets:set TELEGRAM_GROUP_ID
# When prompted, paste: -5395317662
```

## Step 2: Deploy the functions

```bash
firebase deploy --only functions
```

This will deploy:
- `api` function (your existing backend with webhook endpoint at `/api/telegram/webhook`)
- `telegramDailyReminder` function (runs at 9 AM IST every day)

After deployment, you'll see a URL like:
```
https://YOUR-PROJECT.cloudfunctions.net/api
```

or

```
https://YOUR-PROJECT.web.app/api
```

## Step 3: Set the Telegram webhook

Once deployed, tell Telegram where to send updates:

```bash
curl "https://api.telegram.org/bot8607783867:AAGPFk8TmLRk8SdqxF8TWYqFCAa6kf0Pm6o/setWebhook?url=https://YOUR-PROJECT.web.app/api/telegram/webhook"
```

**Replace `YOUR-PROJECT.web.app` with your actual Firebase Hosting URL.**

You should get this response:
```json
{
  "ok": true,
  "result": true,
  "description": "Webhook was set"
}
```

## Step 4: Test it

1. Open Telegram
2. Search for your bot
3. Send `/start`
4. Tap your name
5. Send `/today`

The bot responds instantly — it's now running on Firebase! 🎉

## Daily reminder

The daily reminder runs automatically at 9:00 AM IST via Cloud Scheduler. You don't need to do anything — Firebase handles it.

## Important notes

✅ **Always on** — The bot stays online 24/7, even when your machine is off  
✅ **Serverless** — No server to maintain, Firebase scales automatically  
✅ **Free tier** — Firebase free tier includes Cloud Functions (125K invocations/month)

## Troubleshooting

**Bot doesn't respond:**
1. Check webhook is set: `curl "https://api.telegram.org/bot8607783867:AAGPFk8TmLRk8SdqxF8TWYqFCAa6kf0Pm6o/getWebhookInfo"`
2. Check Firebase console logs: `firebase functions:log`
3. Make sure secrets are set: `firebase functions:secrets:list`

**Daily reminder doesn't send:**
- Check Cloud Scheduler in Firebase console: Functions → Dashboard
- The `telegramDailyReminder` function should show up with schedule `0 9 * * *`

## Alternative: Quick test commands

```bash
# Check webhook status
curl "https://api.telegram.org/bot8607783867:AAGPFk8TmLRk8SdqxF8TWYqFCAa6kf0Pm6o/getWebhookInfo"

# Delete webhook (if you need to switch back to polling)
curl "https://api.telegram.org/bot8607783867:AAGPFk8TmLRk8SdqxF8TWYqFCAa6kf0Pm6o/deleteWebhook"

# View Firebase logs
firebase functions:log --only api

# View only Telegram-related logs
firebase functions:log | Select-String Telegram
```
