import { readFileSync } from 'node:fs';
import { statePath, initialize, updatePolicy, readState } from './store.js';
import { defaultPolicy } from './policy.js';

// Password is read from hidden TTY input or stdin, never from argv/environment.
async function readPassword() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  const input = process.stdin;
  process.stdout.write('Parent password (hidden): ');
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = error => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      error ? reject(error) : resolve(value);
    };
    const onData = data => {
      for (const char of data.toString('utf8')) {
        if (char === '\u0003') return finish(new Error('Cancelled'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && value.length < 256) value += char;
      }
    };
    input.on('data', onData);
  });
}

try {
  const [command, mode, stage, entertainment] = process.argv.slice(2);
  const path = statePath();
  if (command === 'status') {
    console.log(JSON.stringify(readState(path).policy, null, 2));
  } else if (command === 'init') {
    initialize(path, await readPassword(), defaultPolicy);
    console.log('Initialized protected policy.');
  } else if (command === 'set' && ['true', 'false'].includes(entertainment)) {
    const password = await readPassword();
    const current = readState(path);
    updatePolicy(path, password, {
      ...current.policy, mode, stage, entertainment: entertainment === 'true',
    }, { expectedRevision: current.revision });
    console.log('Policy updated.');
  } else {
    console.error('Usage: npm run parent -- init|status|set <child|student> <primary|middle|high> <true|false>');
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
