// Registers the Telegram webhook with the secret header the server expects.
// Usage: TELEGRAM_BOT_TOKEN=... node set-webhook.js https://your-project.web.app
const { webhookSecret } = require('./telegramBot');

const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const site = (process.argv[2] || '').replace(/\/+$/, '');
if (!token || !site.startsWith('https://')) {
  console.error('Set TELEGRAM_BOT_TOKEN and pass the site address, e.g. https://your-project.web.app');
  process.exit(1);
}

fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: `${site}/api/telegram/webhook`, secret_token: webhookSecret(token) }),
}).then(r => r.json()).then(result => {
  console.log(result);
  if (!result.ok) process.exitCode = 1;
});
