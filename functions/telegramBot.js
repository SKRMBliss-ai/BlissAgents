/**
 * Telegram bot for the Work Tracker (Webhook version for Cloud Functions).
 *
 * Commands:
 *   /today   — all tasks due today (grouped by person)
 *   /mine    — only your tasks for today
 *   /add     — add a daily task assigned to you, due today
 *   /week    — tasks for the next 7 days
 *   /overdue — tasks past due that are still open
 *   /help    — list all commands
 *
 * Inline buttons let you cycle statuses, assign/reassign, change priority/date.
 * On task completion the bot sends a "✅ Done!" message to the group.
 * Daily reminder at 9 AM IST via Cloud Scheduler.
 */

'use strict';

const TelegramBot = require('node-telegram-bot-api');
const store       = require('./trackerStore');

// ─── constants ────────────────────────────────────────────────────────────────
const PEOPLE   = ['Shruti', 'Sim', 'Rashmi'];
const STATUSES = ['Not started', 'In progress', 'Review needed', 'Reviewed', 'Done'];
const PRIORITIES = ['High', 'Medium', 'Low'];

const PRIORITY_ICON = { High: '🔴', Medium: '🟡', Low: '🟢' };
const STATUS_ICON = {
  'Not started':   '⬜',
  'In progress':   '🔄',
  'Review needed': '👀',
  'Reviewed':      '✅',
  'Done':          '✅',
};

// ─── user mapping (stored in Firestore) ──────────────────────────────────────
let userMap = {}; // { "chatId": "Name" }
const nameOf = (chatId) => userMap[String(chatId)] || null;
const chatOf = (name)   => Object.entries(userMap).find(([, n]) => n === name)?.[0] || null;

const loadUsers = async (db) => {
  const doc = await db.collection('config').doc('telegramUsers').get();
  userMap = doc.exists ? (doc.data().users || {}) : {};
};

const saveUsers = async (db) => {
  await db.collection('config').doc('telegramUsers').set({ users: userMap });
};

// ─── date helpers ─────────────────────────────────────────────────────────────
const toDay  = (d = new Date()) => d.toLocaleDateString('en-CA');
const today  = () => toDay();
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toDay(d); };

// ─── data helpers ─────────────────────────────────────────────────────────────
const allTasks = async () => {
  const ideas = await store.list();
  return ideas.flatMap(idea =>
    (idea.subtasks || []).map(t => ({
      ...t,
      ideaId:    idea.id,
      ideaTitle: idea.studio ? idea.studio : idea.daily ? '' : idea.title,
      isDaily:   Boolean(idea.daily),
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

const patchTask = (ideaId, taskId, patch) =>
  store.mutate(ideaId, idea => ({
    ...idea,
    subtasks: idea.subtasks.map(s => s.id === taskId ? { ...s, ...patch } : s),
  }));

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

// ─── formatting ───────────────────────────────────────────────────────────────
const escMd = (s = '') =>
  String(s).replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');

const fmtTask = (t, index) => {
  const icon     = STATUS_ICON[t.status] || '⬜';
  const pri      = PRIORITY_ICON[t.priority] || '';
  const assignee = t.assignee || 'Unassigned';
  const context  = t.ideaTitle ? ` _(${escMd(t.ideaTitle)})_` : '';
  const done     = t.status === 'Done';
  const title    = done ? `~${t.title}~` : t.title;
  return `${index}\\. ${icon} ${pri} ${escMd(title)}${context}\n   👤 ${escMd(assignee)}  📅 ${t.date || '—'}`;
};

const groupByAssignee = (tasks) => {
  const map = {};
  for (const t of tasks) {
    const key = t.assignee || 'Unassigned';
    (map[key] = map[key] || []).push(t);
  }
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

// ─── inline keyboards ─────────────────────────────────────────────────────────
const taskKeyboard = (task, ideaId) => {
  const nextStatus = STATUSES[(STATUSES.indexOf(task.status) + 1) % STATUSES.length];
  return {
    inline_keyboard: [
      [{ text: `${STATUS_ICON[nextStatus]} Set "${nextStatus}"`, callback_data: `status|${ideaId}|${task.id}|${nextStatus}` }],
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
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const d  = inDays(i);
    const lbl = i === 0 ? `Today (${d})` : i === 1 ? `Tomorrow (${d})` : d;
    rows.push([{ text: lbl, callback_data: `date|${ideaId}|${taskId}|${d}` }]);
  }
  rows.push([{ text: '← Back', callback_data: `back_task|${ideaId}|${taskId}` }]);
  return { inline_keyboard: rows };
};

const sendTaskList = async (bot, chatId, tasks, header) => {
  const text = renderTaskList(tasks, header);
  if (!tasks.length) {
    await bot.sendMessage(chatId, text, { parse_mode: 'MarkdownV2' });
    return;
  }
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

// ─── bot instance (created per request in webhook mode) ──────────────────────
const createBot = (token) => new TelegramBot(token);

// Telegram sends this back in a header on every webhook call, proving the call is from Telegram.
const webhookSecret = (token) => require('crypto').createHash('sha256').update(`webhook:${token}`).digest('hex');

// ─── pending state (in-memory, ephemeral for serverless) ─────────────────────
const pending = {};

// ─── handlers ─────────────────────────────────────────────────────────────────
const handleMessage = async (bot, db, msg) => {
  const chatId = String(msg.chat.id);
  const text   = msg.text || '';

  // /start
  if (/^\/start(?:\s+(.+))?$/.test(text)) {
    const match = text.match(/^\/start(?:\s+(.+))?$/);
    const name  = match[1]?.trim();

    if (!name) {
      const known = nameOf(chatId);
      if (known) {
        return bot.sendMessage(chatId,
          `You're already linked as *${escMd(known)}*\\.\nSend \`/start YourName\` to change\\.`,
          { parse_mode: 'MarkdownV2' });
      }
      const keyboard = { inline_keyboard: [PEOPLE.map(p => ({ text: p, callback_data: `link|${p}` }))] };
      return bot.sendMessage(chatId,
        `👋 Welcome to the *Work Tracker bot*\\!\n\nWho are you?`,
        { parse_mode: 'MarkdownV2', reply_markup: keyboard });
    }

    const matched = PEOPLE.find(p => p.toLowerCase() === name.toLowerCase());
    if (!matched) {
      return bot.sendMessage(chatId,
        `Unknown name\\. Try one of: ${PEOPLE.map(escMd).join(', ')}`,
        { parse_mode: 'MarkdownV2' });
    }
    userMap[chatId] = matched;
    await saveUsers(db);
    return bot.sendMessage(chatId,
      `✅ Linked as *${escMd(matched)}*\\. Try /today to see your tasks\\.`,
      { parse_mode: 'MarkdownV2' });
  }

  // /today
  if (text === '/today') {
    const td    = today();
    const tasks = await tasksDueOn(td);
    const od    = await overdueTasks();
    const combined = [...od.filter(t => !tasks.find(x => x.id === t.id)), ...tasks];
    return sendTaskList(bot, chatId, combined,
      `📋 *Tasks for today* \\(${escMd(td)}\\)\nTap a number to update a task\\.`);
  }

  // /mine
  if (text === '/mine') {
    const me = nameOf(chatId);
    if (!me) return bot.sendMessage(chatId, 'Send /start first to link your name\\.',
      { parse_mode: 'MarkdownV2' });

    const td    = today();
    const tasks = await tasksDueOn(td);
    const od    = await overdueTasks();
    const combined = [...od, ...tasks]
      .filter((t, i, arr) => arr.findIndex(x => x.id === t.id) === i)
      .filter(t => t.assignee === me);

    return sendTaskList(bot, chatId, combined,
      `📋 *${escMd(me)}'s tasks for today* \\(${escMd(td)}\\)\nTap a number to update\\.`);
  }

  // /week
  if (text === '/week') {
    const from  = today();
    const to    = inDays(6);
    const tasks = await tasksDueInRange(from, to);
    return sendTaskList(bot, chatId, tasks,
      `📆 *Tasks for the next 7 days*\nTap a number to update\\.`);
  }

  // /overdue
  if (text === '/overdue') {
    const tasks = await overdueTasks();
    return sendTaskList(bot, chatId, tasks,
      `⚠️ *Overdue tasks*\nTap a number to update\\.`);
  }

  // /add
  if (/^\/add(?:\s+(.+))?$/.test(text)) {
    const match = text.match(/^\/add(?:\s+(.+))?$/);
    const me    = nameOf(chatId);
    const title = match[1]?.trim();

    if (!me) return bot.sendMessage(chatId, 'Send /start first to link your name\\.',
      { parse_mode: 'MarkdownV2' });

    if (!title) {
      pending[chatId] = { action: 'add_task' };
      return bot.sendMessage(chatId, 'What\'s the task? Type it and press Send\\.',
        { parse_mode: 'MarkdownV2' });
    }

    await addDailyTask(title, me, today(), me);
    return bot.sendMessage(chatId,
      `✅ Added: *${escMd(title)}* for *${escMd(me)}* today\\.`,
      { parse_mode: 'MarkdownV2' });
  }

  // /help
  if (text === '/help') {
    return bot.sendMessage(chatId,
      `*Work Tracker Bot*\n\n` +
      `/today — all tasks due today\n` +
      `/mine — your tasks for today\n` +
      `/week — tasks for the next 7 days\n` +
      `/overdue — tasks past their due date\n` +
      `/add \\[task\\] — add a task for yourself today\n` +
      `/start — link your Telegram to your name\n` +
      `/help — show this message`,
      { parse_mode: 'MarkdownV2' });
  }

  // free-text (pending action)
  if (!text.startsWith('/')) {
    const state = pending[chatId];
    if (!state) return;
    delete pending[chatId];

    const me = nameOf(chatId);
    if (!me) return;

    if (state.action === 'add_task') {
      const title = text.trim();
      if (!title) return bot.sendMessage(chatId, 'No text received\\. Task not added\\.', { parse_mode: 'MarkdownV2' });
      await addDailyTask(title, me, today(), me);
      return bot.sendMessage(chatId,
        `✅ Added: *${escMd(title)}* for *${escMd(me)}* today\\.`,
        { parse_mode: 'MarkdownV2' });
    }
  }
};

const handleCallback = async (bot, db, query) => {
  const chatId = String(query.message.chat.id);
  const data   = query.data || '';
  const [action, ...parts] = data.split('|');

  await bot.answerCallbackQuery(query.id).catch(() => {});

  // link name
  if (action === 'link') {
    const name = parts[0];
    if (!PEOPLE.includes(name)) return;
    userMap[chatId] = name;
    await saveUsers(db);
    return bot.editMessageText(
      `✅ Linked as *${escMd(name)}*\\. Try /today to see your tasks\\.`,
      { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'MarkdownV2' });
  }

  // open task
  if (action === 'open_task') {
    const [ideaId, taskId] = parts;
    const ideas = await store.list();
    const idea  = ideas.find(i => i.id === ideaId);
    const task  = idea?.subtasks?.find(s => s.id === taskId);
    if (!task) return bot.sendMessage(chatId, 'Task not found\\.', { parse_mode: 'MarkdownV2' });

    const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
    const text =
      `📋 *${escMd(task.title)}*${context}\n\n` +
      `Status:   ${STATUS_ICON[task.status]} ${escMd(task.status)}\n` +
      `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
      `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
      `Due:      📅 ${escMd(task.date || '—')}`;

    return bot.sendMessage(chatId, text, {
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(task, ideaId),
    });
  }

  // back to task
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

    return bot.editMessageText(text, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(task, ideaId),
    });
  }

  // menus
  if (action === 'status_menu') {
    const [ideaId, taskId] = parts;
    return bot.editMessageReplyMarkup(
      statusMenuKeyboard(ideaId, taskId),
      { chat_id: chatId, message_id: query.message.message_id });
  }

  if (action === 'assign_menu') {
    const [ideaId, taskId] = parts;
    return bot.editMessageReplyMarkup(
      assignMenuKeyboard(ideaId, taskId),
      { chat_id: chatId, message_id: query.message.message_id });
  }

  if (action === 'priority_menu') {
    const [ideaId, taskId] = parts;
    return bot.editMessageReplyMarkup(
      priorityMenuKeyboard(ideaId, taskId),
      { chat_id: chatId, message_id: query.message.message_id });
  }

  if (action === 'date_menu') {
    const [ideaId, taskId] = parts;
    return bot.editMessageReplyMarkup(
      dateMenuKeyboard(ideaId, taskId),
      { chat_id: chatId, message_id: query.message.message_id });
  }

  // set status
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

    const context = idea.studio ? ` _(${escMd(idea.studio)})_` : idea.daily ? '' : ` _(${escMd(idea.title)})_`;
    const msgText =
      `📋 *${escMd(task.title)}*${context}\n\n` +
      `Status:   ${STATUS_ICON[newStatus]} ${escMd(newStatus)}\n` +
      `Priority: ${PRIORITY_ICON[task.priority] || ''} ${escMd(task.priority)}\n` +
      `Assignee: 👤 ${escMd(task.assignee || 'Unassigned')}\n` +
      `Due:      📅 ${escMd(task.date || '—')}`;

    await bot.editMessageText(msgText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(updated, ideaId),
    }).catch(() => {});

    if (!wasDone && newStatus === 'Done') {
      const me = nameOf(chatId);
      await notifyTaskDone(bot, {
        taskId, ideaId, task: updated,
        ideaTitle: idea.studio ? idea.studio : idea.daily ? '' : idea.title,
        doneBy: me,
      });
    }
    return;
  }

  // assign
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

    return bot.editMessageText(msgText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(task, ideaId),
    }).catch(() => {});
  }

  // priority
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

    return bot.editMessageText(msgText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(task, ideaId),
    }).catch(() => {});
  }

  // date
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

    return bot.editMessageText(msgText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'MarkdownV2',
      reply_markup: taskKeyboard(task, ideaId),
    }).catch(() => {});
  }
};

// ─── public API ───────────────────────────────────────────────────────────────
const notifyTaskDone = async (bot, { taskId, ideaId, task, ideaTitle, doneBy }) => {
  const title   = task.title || 'Unnamed task';
  const person  = doneBy || task.assignee || 'Someone';
  const context = ideaTitle ? ` _(${escMd(ideaTitle)})_` : '';
  const msg = `✅ *Task completed\\!*\n\n📋 ${escMd(title)}${context}\n👤 Marked done by *${escMd(person)}*`;

  const destinations = new Set();
  if (process.env.TELEGRAM_GROUP_ID) destinations.add(process.env.TELEGRAM_GROUP_ID);
  const assigneeChat = chatOf(task.assignee);
  if (assigneeChat) destinations.add(assigneeChat);
  const doneByChat = doneBy ? chatOf(doneBy) : null;
  if (doneByChat) destinations.add(doneByChat);

  for (const dest of destinations) {
    await bot.sendMessage(dest, msg, { parse_mode: 'MarkdownV2' }).catch(() => {});
  }
};

const sendDailyReminder = async (bot, db) => {
  await loadUsers(db);
  const td    = today();
  const tasks = await tasksDueOn(td);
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
    await bot.sendMessage(dest, text, { parse_mode: 'MarkdownV2' }).catch(() => {});
  }
};

module.exports = { webhookSecret, createBot, handleMessage, handleCallback, notifyTaskDone, sendDailyReminder, loadUsers };
