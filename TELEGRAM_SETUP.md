# Telegram Bot Setup

The Work Tracker has a Telegram bot that lets you and your team view and update tasks without opening the web app.

## What you can do in Telegram

| Command | What it does |
|---|---|
| `/today` | All tasks due today (grouped by person), with carry-over from earlier days |
| `/mine` | Only your tasks for today |
| `/week` | Tasks for the next 7 days |
| `/overdue` | Tasks past their due date that are still open |
| `/add <task>` | Add a new task for yourself, due today |
| `/help` | List all commands |

**Tap any numbered button** on a task list to open an action menu for that task. From there you can:
- Cycle to the next status, or pick any status from a list
- Reassign the task to someone else
- Change the priority (High / Medium / Low)
- Change the due date (pick from the next 7 days, or type any `YYYY-MM-DD`)

**When a task is marked Done**, everyone in the group chat and the assignee's private chat receives a notification automatically.

**Every morning at 9:00 AM IST** the bot sends today's open tasks (including any carry-over) to every linked chat.

---

## Step 1 — Create the bot

1. Open Telegram and search for **@BotFather**.
2. Send `/newbot` and follow the prompts (choose any name and username).
3. Copy the **Bot Token** BotFather gives you. It looks like `123456789:ABCdef...`

---

## Step 2 — Add the token to your environment

Open (or create) `backend/.env` and add:

```
TELEGRAM_BOT_TOKEN=paste_your_token_here
```

Optionally, if you want shared reminders and completion notices to go to a **group chat**, add the group's chat ID too:

```
TELEGRAM_GROUP_ID=-100123456789
```

To find a group's ID: add `@userinfobot` to the group, it will print the ID.

---

## Step 3 — Restart the backend

```
cd backend
node server.js
```

You should see `[Telegram] Bot started (polling).` in the console.

---

## Step 4 — Each person links their name once

Each team member opens a private chat with the bot and sends:

```
/start
```

The bot will show three buttons — tap your name (Shruti, Sim, or Rashmi). That's it. The mapping is saved permanently in `backend/data/telegramUsers.json`.

You can also link by typing: `/start Shruti`

---

## Step 5 — Optional: add the bot to a group

1. Create a Telegram group (or use an existing one).
2. Add your bot to the group.
3. Copy the group's chat ID into `TELEGRAM_GROUP_ID` in `backend/.env`.

With a group ID set, daily reminders and task-completion notices go to the group **and** to the individual's private chat.

---

## How the daily reminder works

At 9:00 AM IST the bot sends a message to every linked private chat (and the group, if configured) listing all tasks where:
- `date` = today, **or**
- `date` < today and status ≠ Done (carried over from an earlier day)

If there are no such tasks, nothing is sent.

---

## Troubleshooting

**"Bot not responding"** — Check that `TELEGRAM_BOT_TOKEN` is set in `backend/.env` and the backend server is running. The console should show `[Telegram] Bot started (polling).`

**"I don't get the daily reminder"** — Run `/start` in a private chat with the bot to link your name. The reminder only goes to linked chats.

**"Task update worked in Telegram but I don't see it in the web app"** — The web app refreshes every 20 seconds, or immediately when you switch back to the browser tab.

**"Polling error in console"** — Usually a bad token. Double-check the value in `backend/.env`.
