// Creates or changes the sign-ins for Shruti and Sim. Run: node set-logins.js
// Only password hashes are saved, in logins.json. Deploy afterwards to apply them.
const crypto = require('crypto');
const fs = require('fs');
const readline = require('readline');
const { hashPassword, LOGINS_FILE } = require('./auth');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const write = rl._writeToOutput.bind(rl);
let hidden = false;
rl._writeToOutput = (text) => { if (!hidden) write(text); };

const ask = (question, secret) => new Promise((resolve) => {
  rl.question(question, (answer) => {
    hidden = false;
    if (secret) process.stdout.write('\n');
    resolve(answer);
  });
  hidden = Boolean(secret);
});

(async () => {
  let logins = [];
  try { logins = JSON.parse(fs.readFileSync(LOGINS_FILE, 'utf8')); } catch { /* first run */ }

  for (const name of ['Shruti', 'Sim']) {
    const saved = logins.find(u => u.name === name);
    console.log(`\n${name}${saved ? ` (now ${saved.username}; press Enter to keep it unchanged)` : ''}`);
    let username = '';
    while (!username) {
      username = (await ask('  Username: ')).trim().toLowerCase();
      if (!username && saved) break;
    }
    if (!username) continue;
    let password;
    for (;;) {
      password = await ask('  Password (at least 8 characters, hidden as you type): ', true);
      if (password.length < 8) console.log('  Too short.');
      else if (password !== await ask('  Type it again: ', true)) console.log('  They did not match.');
      else break;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    logins = [...logins.filter(u => u.name !== name), { name, username, salt, hash: hashPassword(password, salt).toString('hex') }];
  }

  fs.writeFileSync(LOGINS_FILE, `${JSON.stringify(logins, null, 2)}\n`);
  console.log(`\nSaved ${logins.length} login(s). Deploy to apply them.`);
  rl.close();
})();
