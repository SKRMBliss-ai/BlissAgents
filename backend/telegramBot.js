/**
 * Telegram bot for the Work Tracker.
 *
 * What it does:
 *   /today        — show all tasks due today (grouped by person)
 *   /mine         — show only your tasks due today
 *   /add <text>   — add a daily task assigned to you, due today
 *   /week         — tasks for the next 7 days
 *   /overdue      — tasks past due that are still open
 *
 * Inline buttons let you:
 *   • cycle through statuses on a task  (tick → Done, or pick a status)
 *   • assign/reassign a task
 *   • change priority
 *   • change the due date
 *
 * On task completion the bot sends a "✅ Done!" message to the group.
 * Every day at 9 AM IST it broadcasts today's open tasks.
 *
 * WHO IS WHO
 *   Each team member links their Telegram chat-ID to their name once
 *   by sending /start to the bot.  The mapping is saved in
 *   backend/data/telegramUsers.json  so it survives restarts.
 *   Until someone is linked, actions show "Unknown user".
 *
 * SETUP
 *   TELEGRAM_BOT_TOKEN   — the token from @BotFather
 *   TELEGRAM_GROUP_ID    — optional group chat ID; if set, reminders go
 *                          there in addition to the person's private chat
 */

'use strict';

const TelegramBot = require('node-telegram-bot-api');
const fs          = require('fs');
const path        = require('path');
const store       = require('./trackerStore');

// ─── constants mirrored from trackerRoutes ──────────────────────────────────
const PEOPLE   = ['Shruti', 'Sim', 'Rashmi'];
const STATUSES = ['Not started', 'In progress', 'Review needed', 'Reviewed', 'Done'];
const PRIORITIES = ['High', 'Medium', 'Low'];

// ─── user mapping ────────────────────────────────────────────────────────────
const USERS_PATH = path.join(__dirname, 'data', 'telegramUsers.json');

const loadUsers = () => {
  try { return JSON.parse(fs.readFileSync(USERS_PATH, 'utf8')); } catch { return {}; }
};
const saveUsers = (u) => {
  fs.mkdirSync(path.dirname(USERS_PATH), { recursive: true });
  fs.writeFileSync(USERS_PATH, JSON.stringify(u, null, 2));
};

// { "chatId": "Shruti", ... }
let userMap = loadUsers();
const nameOf  = (chatId) => userMap[String(chatId)] || null;
const chatOf  = (name)   => Object.entries(userMap).find(([, n]) => n === name)?.[0] || null;

// ─── date helpers ────────────────────────────────────────────────────────────
const toDay  = (d = new Date()) => d.toLocaleDateString('en-CA');       // YYYY-MM-DD
const today  = () => toDay();
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toDay(d); };

// ─── data helpers ────────────────────────────────────────────────────────────
/** Flatten store into task records with ideaId, ideaTitle, isDaily attached. */
const allTasks = async () => {
  const ideas = await store.list();
  return ideas.flatMap(idea =>
    (idea.subtasks || []).map(t => ({
      ...t,
      ideaId:     idea.id,
      ideaTitle:  idea.studio
        ? `${idea.studio}`
        : idea.daily ? '' : idea.title,
      isDaily:    Boolean(idea.daily),
    }))
  );
};

const tasksDueOn = async (date) =>
  (await allTasks()).filter(t => t.date === date && t.status !== 'Done');

const tasksDueInRange = async (from, to) =>
  (await allTasks()).filter(t => t.date >= from && t.date <= to && t.status !== 'Done');

const overdueTasks = async () => {
  const td = today();
  return (await allTasks()).filter(t => t.date && t.date < td && t.status !== 'Done');
};

/** Update a subtask in-place. Returns the updated idea or null. */
const patchTask = (ideaId, taskId, patch) =>
  store.mutate(ideaId, idea => ({
    ...idea,
    subtasks: idea.subtasks.map(s => s.id === taskId ? { ...s, ...patch } : s),
  }));

/** Create a daily task for a person. */
const addDailyTask = async (title, assignee, date, createdBy) => {
  const crypto = require('crypto');
  return store.create({
    title,
    studio: '',
    daily: true,
    createdBy: createdBy || assignee,
    createdAt: new Date().toISOString(),
    subtasks: [{
      id: crypto.randomUUID(),
      title,
      assignee,
      date,
      priority: 'Medium',
      status: 'Not started',
      tags: [],
    }],
  });
};

// ─── formatting helpers ──────────────────────────────────────────────────────
const PRIORITY_ICON = { High: '🔴', Medium: '🟡', Low: '🟢' };
const STATUS_ICON = {
  'Not started':   '⬜',
  'In progress':   '🔄',
  'Review needed': '👀',
  'Reviewed':      '✅',
  'Done':          '✅',
};

const fmtTask = (t, index) => {
  const icon     = STATUS_ICON[t.status] || '⬜';
  const pri      = PRIORITY_ICON[t.priority] || '';
  const assignee = t.assignee || 'Unassigned';
  const context  = t.ideaTitle ? ` _(${t.ideaTitle})_` : '';
  const done     = t.status === 'Done';
  const title    = done ? `~${t.title}~` : t.title;
  return `${index}\\. ${icon} ${pri} ${escMd(title)}${context}\n   👤 ${escMd(assignee)}  📅 ${t.date || '—'}`;
};

/** Escape MarkdownV2 special characters. */
const escMd = (s = '') =>
  String(s).replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');

const groupByAssignee = (tasks) => {
  const map = {};
  for (const t of tasks) {
    const key = t.assignee || 'Unassigned';
    (map[key] = map[key] || []).push(t);
  }
  // own person first, then others alphabetically
  return Object.entries(map).sort(([a], [b]) => {
    const order = [...PEOPLE, 'Unassigned'];
    return (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99);
  });
};

const renderTaskList = (tasks, header) => {
  if (!tasks.length) return `${header}\n\n_No tasks here\\._`;
  const groups = groupByAssignee(tasks);
  let idx = 1;
  let out = header + '\n';
  for (const [person, pts] of groups) {
    out += `\n*${escMd(person)}*\n`;
    for (const t of pts) {
      out += fmtTask(t, idx++) + '\n';
    }
  }
  return out;
};

// ─── inline keyboard builders ────────────────────────────────────────────────
/**
 * Task action keyboard.  `prefix` is a short string identifying the callbackData
 * namespace so buttons from different keyboards don't collide.
 */
const taskKeyboard = (task, ideaId) => {
  const nextStatus = STATUSES[(STATUSES.indexOf(task.status) + 1) % STATUSES.length];
  return {
    inline_keyboard: [
      [
        { text: `${STATUS_ICON[nextStatus]} Set "${nextStatus}"`, callback_data: `status|${ideaId}|${task.id}|${nextStatus}` },
      ],
      [
        { text: '📋 All statuses',  callback_data: `status_menu|${ideaId}|${task.id}` },
        { text: '👤 Assign',        callback_data: `assign_menu|${ideaId}|${task.id}` },
      ],
      [
        { text: '🎯 Priority',      callback_data: `priority_menu|${ideaId}|${task.id}` },
        { text: '📅 Change date',   callback_data: `date_menu|${ideaId}|${task.id}` },
      ],
    ],
  };
};

const statusMenuKeyboard = (ideaId, taskId) => ({
  inline_keyboard: STATUSES.map(s => [
    { text: `${STATUS_ICON[s]} ${s}`, callback_data: `status|${ideaId}|${taskId}|${s}` },
  ]).concat([[{ text: '← Back', callback_data: `back_task|${ideaId}|${taskId}` }]]),
});

const assignMenuKeyboard = (ideaId, taskId) => ({
  inline_keyboard: [...PEOPLE.map(p => [
    { text: p, callback_data: `assign|${ideaId}|${taskId}|${p}` },
  ]), [
    { text: 'Unassigned', callback_data: `assign|${ideaId}|${taskId}|` },
    { text: '← Back',     callback_data: `back_task|${ideaId}|${taskId}` },
  ]],
});

const priorityMenuKeyboard = (ideaId, taskId) => ({
  inline_keyboard: PRIORITIES.map(p => [
    { text: `${PRIORITY_ICON[p]} ${p}`, callback_data: `priority|${ideaId}|${taskId}|${p}` },
  ]).concat([[{ text: '← Back', callback_data: `back_task|${ideaId}|${taskId}` }]]),
});

const dateMenuKeyboard = (ideaId, taskId) => {
  const td = today();
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const d  = inDays(i);
    const lbl = i === 0 ? `Today (${d})` : i === 1 ? `Tomorrow (${d})` : d;
    rows.push([{ text: lbl, callback_data: `date|${ideaId}|${taskId}|${d}` }]);
  }
  rows.push([{ text: '← Back', callback_data: `back_task|${ideaId}|${taskId}` }]);
  return { inline_keyboard: rows };
};

// ─── task list with numbered buttons ─────────────────────────────────────────
/**
 * Send a numbered list of tasks; below it, a row of numbered buttons so the
 * user can tap a number to open that task's action menu.
 */
const sendTaskList = async (bot, chatId, tasks, header) => {
  const text = renderTaskList(tasks, header);
  if (!tasks.length) {
    await bot.sendMessage(chatId, text, { parse_mode: 'MarkdownV2' });
    return;
  }
  // Build numbered button rows (5 per row max)
  const ROW = 5;
  const buttons = tasks.map((t, i) => ({
    text: String(i + 1),
    callback_data: `open_task|${t.ideaId}|${t.id}`,
  }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += ROW) rows.push(buttons.slice(i, i + ROW));

  await bot.sendMessage(chatId, text, {
    parse_mode: 'MarkdownV2',
    reply_markup: { inline_keyboard: rows },
  });
};

// ─── bot singleton ───────────────────────────────────────────────────────────
let _bot = null;

const getBot = () => _bot;

// ─── pending state for multi-step flows ──────────────────────────────────────
// { chatId: { action: 'add_task' | 'set_date', ideaId?, taskId? } }
const pending = {};

// ─── public API ──────────────────────────────────────────────────────────────

/**
 * Notify that a task was just marked Done.
 * Called from trackerRoutes after a successful PUT that flips status → Done.
 */
const notifyTaskDone = async ({ taskId, ideaId, task, ideaTitle, doneBy }) => {
  if (!_bot) return;
  const title   = task.title || 'Unnamed task';
  const person  = doneBy || task.assignee || 'Someone';
  const context = ideaTitle ? ` _(${escMd(ideaTitle)})_` : '';
  const msg = `✅ *Task completed\\!*\n\n📋 ${escMd(title)}${context}\n👤 Marked done by *${escMd(person)}*`;

  // Broadcast to group and to the assignee's private chat (if different)
  const destinations = new Set();
  if (process.env.TELEGRAM_GROUP_ID) destinations.add(process.env.TELEGRAM_GROUP_ID);
  const assigneeChat = chatOf(task.assignee);
  if (assigneeChat) destinations.add(assigneeChat);
  const doneByChat = doneBy ? chatOf(doneBy) : null;
  if (doneByChat) destinations.add(doneByChat);

  for (const dest of destinations) {
    await _bot.sendMessage(dest, msg, { parse_mode: 'MarkdownV2' }).catch(() => {});
  }
};

/**
 * Send today's open tasks to the group chat (and each person's private chat).
 * Called by the daily cron job.
 */
const sendDailyReminder = async () => {
  if (!_bot) return;
  const td    = today();
  const tasks = await tasksDueOn(td);
  // also include tasks that are overdue (past date, not done) — they carry over
  const overdue = await overdueTasks();
  const combined = [...overdue.filter(t => !tasks.find(x => x.id === t.id)), ...tasks];

  const header = `🌅 *Good morning\\! Tasks for today* \\(${escMd(td)}\\)`;
  const text   = renderTaskList(combined, header);

  const destinations = new Set();
  if (process.env.TELEGRAM_GROUP_ID) destinations.add(process.env.TELEGRAM_GROUP_ID);
  for (const name of PEOPLE) {
    const c = chatOf(name);
    if (c) destinations.add(c);
  }

  for (const dest of destinations) {
    await _bot.sendMessage(dest, text, { parse_mode: 'MarkdownV2' }).catch(() => {});
  }
};

// ─── bot startup ─────────────────────────────────────────────────────────────
const startBot = () => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('[Telegram] TELEGRAM_BOT_TOKEN not set — bot disabled.');
    return null;
  }

  _bot = new TelegramBot(token, { polling: true });
  console.log('[Telegram] Bot started (polling).');

  // ── /start ── link this chat to a team member name ───────────────────────
  _bot.onText(/^\/start(?:\s+(.+))?$/, async (msg, match) => {
    const chatId = String(msg.chat.id);
    const name   = match[1]?.trim();

    if (!name) {
      const known = nameOf(chatId);
      if (known) {
        return _bot.sendMessage(chatId,
          `You're already linked as *${escMd(known)}*\\.\nSend \`/start YourName\` to change\\.`,
          { parse_mode: 'MarkdownV2' });
      }
      const keyboard = { inline_keyboard: [PEOPLE.map(p => ({ text: p, callback_data: `link|${p}` }))] };
      return _bot.sendMessage(chatId,
        `👋 Welcome to the *Work Tracker bot*\\!\n\nWho are you?`,
        { parse_mode: 'MarkdownV2', reply_markup: keyboard });
    }

    const matched = PEOPLE.find(p => p.toLowerCase() === name.toLowerCase());
    if (!matched) {
      return _bot.sendMessage(chatId,
        `Unknown name\\. Try one of: ${PEOPLE.map(escMd).join(', ')}`,
        { parse_mode: 'MarkdownV2' });
    }
    userMap[chatId] = matched;
    saveUsers(userMap);
    _bot.sendMessage(chatId,
      `✅ Linked as *${escMd(matched)}*\\. Try /today to see your tasks\\.`,
      { parse_mode: 'MarkdownV2' });
  });

  // ── /today ───────────────────────────────────────────────────────────────
  _bot.onText(/^\/today$/, async (msg) => {
    const chatId = String(msg.chat.id);
    const td     = today();
    const tasks  = await tasksDueOn(td);
    const od     = await overdueTasks();
    const combined = [...od.filter(t => !tasks.find(x => x.id === t.id)), ...tasks];
    await sendTaskList(_bot, chatId, combined,
      `📋 *Tasks for today* \\(${escMd(td)}\\)\nTap a number to update a task\\.`);
  });

  // ── /mine ────────────────────────────────────────────────────────────────
  _bot.onText(/^\/mine$/, async (msg) => {
    const chatId = String(msg.chat.id);
    const me     = nameOf(chatId);
    if (!me) return _bot.sendMessage(chatId, 'Send /start first to link your name\\.',
      { parse_mode: 'MarkdownV2' });

    const td    = today();
    const tasks = await tasksDueOn(td);
    const od    = await overdueTasks();
    const combined = [...od, ...tasks]
      .filter((t, i, arr) => arr.findIndex(x => x.id === t.id) === i) // dedupe
      .filter(t => t.assignee === me);

    await sendTaskList(_bot, chatId, combined,
      `📋 *${escMd(me)}'s tasks for today* \\(${escMd(td)}\\)\nTap a number to update\\.`);
  });

  // ── /week ────────────────────────────────────────────────────────────────
  _bot.onText(/^\/week$/, async (msg) => {
    const chatId = String(msg.chat.id);
    const from   = today();
    const to     = inDays(6);
    const tasks  = await tasksDueInRange(from, to);
    await sendTaskList(_bot, chatId, tasks,
      `📆 *Tasks for the next 7 days*\nTap a number to update\\.`);
  });

  // ── /overdue ─────────────────────────────────────────────────────────────
  _bot.onText(/^\/overdue$/, async (msg) => {
    const chatId = String(msg.chat.id);
    const tasks  = await overdueTasks();
    await sendTaskList(_bot, chatId, tasks,
      `⚠️ *Overdue tasks*\nTap a number to update\\.`);
  });

  // ── /add <title> ─────────────────────────────────────────────────────────
  _bot.onText(/^\/add(?:\s+(.+))?$/, async (msg, match) => {
    const chatId = String(msg.chat.id);
    const me     = nameOf(chatId);
    const title  = match[1]?.trim();

    if (!me) return _bot.sendMessage(chatId, 'Send /start first to link your name\\.',
      { parse_mode: 'MarkdownV2' });

    if (!title) {
      pending[chatId] = { action: 'add_task' };
      return _bot.sendMessage(chatId, 'What\'s the task? Type it and press Send\\.',
        { parse_mode: 'MarkdownV2' });
    }

    await addDailyTask(title, me, today(), me);
    _bot.sendMessage(chatId,
      `✅ Added: *${escMd(title)}* for *${escMd(me)}* today\\.`,
      { parse_mode: 'MarkdownV2' });
  });

  // ── /help ─────────────────────────────────────────────────────────────────
  _bot.onText(/^\/help$/, (msg) => {
    _bot.sendMessage(msg.chat.id,
      `*Work Tracker Bot*\n\n` +
      `/today — all tasks due today\n` +
      `/mine — your tasks for today\n` +
      `/week — tasks for the next 7 days\n` +
      `/overdue — tasks past their due date\n` +
      `/add \\[task\\] — add a task for yourself today\n` +
      `/start — link your Telegram to your name\n` +
      `/help — show this message`,
      { parse_mode: 'MarkdownV2' });
  });

  // ── free-text messages (for multi-step flows) ────────────────────────────
  _bot.on('message', async (msg) => {
    if (msg.text?.startsWith('/')) return; // already handled above
    const chatId = String(msg.chat.id);
    const state  = pending[chatId];
    if (!state) return;
    delete pending[chatId];

    const me = nameOf(chatId);
    if (!me) return;

    if (state.action === 'add_task') {
      const title = msg.text?.trim();
      if (!title) return _bot.sendMessage(chatId, 'No text received\\. Task not added\\.', { parse_mode: 'MarkdownV2' });
      await addDailyTask(title, me, today(), me);
      _bot.sendMessage(chatId,
        `✅ Added: *${escMd(title)}* for *${escMd(me)}* today\\.`,
        { parse_mode: 'MarkdownV2' });
    }

    if (state.action === 'set_date') {
      const { ideaId, taskId, messageId } = state;
      const raw  = msg.text?.trim();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
      if (!date) {
        return _bot.sendMessage(chatId,
          `Invalid date\\. Use YYYY\\-MM\\-DD format, e\\.g\\. \`${escMd(inDays(1))}\``,
          { parse_mode: 'MarkdownV2' });
      }
      await patchTask(ideaId, taskId, { date });
      _bot.sendMessage(chatId,
        `📅 Date updated to *${escMd(date)}*\\.`, { parse_mode: 'MarkdownV2' });
      // try to remove old menu message
      _bot.deleteMessage(chatId, messageId).catch(() => {});
    }
  });

  // ── callback_query handler ───────────────────────────────────────────────
  _bot.on('callback_query', async (query) => {
    const chatId = String(query.message.chat.id);
    const data   = query.data || '';
    const [action, ...parts] = data.split('|');

    // acknowledge the tap immediately
    await _bot.answerCallbackQuery(query.id).catch(() => {});

    // ── link name from /start button ──────────────────────────────────────
    if (action === 'link') {
      const name = parts[0];
      if (!PEOPLE.includes(name)) return;
      userMap[chatId] = name;
      saveUsers(userMap);
      return _bot.editMessageText(
        `✅ Linked as *${escMd(name)}*\\. Try /today to see your tasks\\.`,
        { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'MarkdownV2' });
    }

    // ── open task details ─────────────────────────────────────────────────
    if (action === 'open_task') {
      const [ideaId, taskId] = parts;
      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return _bot.sendMessage(chatId, 'Task not found\\.', { parse_mode: 'MarkdownV2' });

      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const text =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      return _bot.sendMessage(chatId, text, {
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(task, ideaId),
      });
    }

    // ── back to task detail ───────────────────────────────────────────────
    if (action === 'back_task') {
      const [ideaId, taskId] = parts;
      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return;

      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const text =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      return _bot.editMessageText(text, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(task, ideaId),
      });
    }

    // ── status menus ──────────────────────────────────────────────────────
    if (action === 'status_menu') {
      const [ideaId, taskId] = parts;
      return _bot.editMessageReplyMarkup(
        statusMenuKeyboard(ideaId, taskId),
        { chat_id: chatId, message_id: query.message.message_id });
    }

    if (action === 'status') {
      const [ideaId, taskId, newStatus] = parts;
      if (!STATUSES.includes(newStatus)) return;

      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return;

      const wasDone = task.status === 'Done';
      await patchTask(ideaId, taskId, { status: newStatus });
      const updated = { ...task, status: newStatus };

      // update the message in-place
      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const msgText =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[newStatus]} ${escMd(newStatus)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      await _bot.editMessageText(msgText, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(updated, ideaId),
      }).catch(() => {});

      // fire completion notice to group/others when newly marked Done
      if (!wasDone && newStatus === 'Done') {
        const me = nameOf(chatId);
        await notifyTaskDone({
          taskId, ideaId, task: updated,
          ideaTitle: idea.studio ? idea.studio : idea.daily ? '' : idea.title,
          doneBy: me,
        });
      }
      return;
    }

    // ── assign menus ──────────────────────────────────────────────────────
    if (action === 'assign_menu') {
      const [ideaId, taskId] = parts;
      return _bot.editMessageReplyMarkup(
        assignMenuKeyboard(ideaId, taskId),
        { chat_id: chatId, message_id: query.message.message_id });
    }

    if (action === 'assign') {
      const [ideaId, taskId, newAssignee] = parts;
      if (newAssignee && !PEOPLE.includes(newAssignee)) return;
      await patchTask(ideaId, taskId, { assignee: newAssignee || '' });

      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return;

      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const msgText =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      return _bot.editMessageText(msgText, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(task, ideaId),
      }).catch(() => {});
    }

    // ── priority menus ────────────────────────────────────────────────────
    if (action === 'priority_menu') {
      const [ideaId, taskId] = parts;
      return _bot.editMessageReplyMarkup(
        priorityMenuKeyboard(ideaId, taskId),
        { chat_id: chatId, message_id: query.message.message_id });
    }

    if (action === 'priority') {
      const [ideaId, taskId, newPriority] = parts;
      if (!PRIORITIES.includes(newPriority)) return;
      await patchTask(ideaId, taskId, { priority: newPriority });

      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return;

      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const msgText =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      return _bot.editMessageText(msgText, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(task, ideaId),
      }).catch(() => {});
    }

    // ── date menus ────────────────────────────────────────────────────────
    if (action === 'date_menu') {
      const [ideaId, taskId] = parts;
      return _bot.editMessageReplyMarkup(
        dateMenuKeyboard(ideaId, taskId),
        { chat_id: chatId, message_id: query.message.message_id });
    }

    if (action === 'date') {
      const [ideaId, taskId, newDate] = parts;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
      await patchTask(ideaId, taskId, { date: newDate });

      const ideas = await store.list();
      const idea  = ideas.find(i => i.id === ideaId);
      const task  = idea?.subtasks?.find(s => s.id === taskId);
      if (!task) return;

      const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
      const msgText =
        `📋 *${escMd(task.title)}*${context}\n\n` +
        `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
        `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
        `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
        `Due:      📅 ${escMd(task.date || '—')}`;

      return _bot.editMessageText(msgText, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'MarkdownV2',
        reply_markup: taskKeyboard(task, ideaId),
      }).catch(() => {});
    }
  });

  _bot.on('polling_error', (err) => {
    console.error('[Telegram] Polling error:', err.message);
  });

  return _bot;
};

const stopBot = () => {
  if (_bot) { _bot.stopPolling(); _bot = null; }
};

module.exports = { startBot, stopBot, getBot, notifyTaskDone, sendDailyReminder };
