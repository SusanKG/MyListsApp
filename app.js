console.log("Hello Susan - JavaScript is working!");
(() => {
  'use strict';

  // This is the SAME storage key as Version 2, preserving existing data.
  const STORAGE_KEY = 'susan-list-prototype-v1';
  const $ = id => document.getElementById(id);
  const SpeechAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  let state;

  try { state = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (_) {}
  if (!state || !Array.isArray(state.lists) || !state.lists.length) {
    state = { lists: [{ id: 'shopping', name: 'Shopping', items: [], refs: {} }], current: 'shopping', ask: 'later' };
  }

  let recognition = null;
  let listening = false;
  let pendingItem = null;
  let pendingListId = null;
  const current = () => state.lists.find(l => l.id === state.current) || state.lists[0];
  const keyOf = text => text.trim().toLowerCase();

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (_) { message('Unable to save. Please export a backup.'); }
  }

  function message(text) { $('message').textContent = text; }

  function respond(text) {
    message(text);
    if ($('speak').checked && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      const speech = new SpeechSynthesisUtterance(text);
      speech.lang = 'en-GB';
      speechSynthesis.speak(speech);
    }
  }

  function action(label, handler, danger = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (danger) button.className = 'danger';
    button.addEventListener('click', handler);
    return button;
  }

  function render() {
    if (!state.lists.some(l => l.id === state.current)) state.current = state.lists[0].id;
    const list = current();
    $('lists').replaceChildren(...state.lists.map(l => {
      const option = document.createElement('option');
      option.value = l.id;
      option.textContent = l.name;
      return option;
    }));
    $('lists').value = state.current;
    $('ask').value = state.ask === 'now' ? 'now' : 'later';

    $('items').replaceChildren(...list.items.map(item => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const controls = document.createElement('span');
      controls.className = 'actions';
      name.textContent = item + ' (' + (list.refs[keyOf(item)] || 'Aisle ?') + ')';
      controls.append(
        action('Aisle', () => editAisle(item)),
        action('Remove', () => {
          list.items = list.items.filter(x => x !== item);
          save(); render();
        }, true)
      );
      row.append(name, controls);
      return row;
    }));

    $('references').replaceChildren(...Object.entries(list.refs).sort().map(([item, aisle]) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      const controls = document.createElement('span');
      controls.className = 'actions';
      label.textContent = item + ': ' + aisle;
      controls.append(
        action('Edit', () => editReference(item)),
        action('Delete', () => forget(item, true), true)
      );
      row.append(label, controls);
      return row;
    }));
  }

  function assignAisle(item, value) {
    const aisle = String(value).trim().replace(/^aisle\s*/i, '');
    if (!aisle) return message('No aisle entered.');
    if (aisle.length > 50) return message('Aisle description is too long.');
    current().refs[keyOf(item)] = 'Aisle ' + aisle;
    pendingItem = null;
    pendingListId = null;
    save(); render();
    respond('Remembered ' + item + ' in aisle ' + aisle);
  }

  function editAisle(item) {
    const previous = current().refs[keyOf(item)] || '';
    const value = prompt('Which aisle is ' + item + ' in?', previous.replace(/^Aisle /, ''));
    if (value !== null && value.trim()) assignAisle(item, value);
  }

  function editReference(item) {
    const list = current();
    const renamed = prompt('Correct the item name:', item);
    if (renamed === null || !renamed.trim()) return;
    const name = renamed.trim();
    const oldKey = keyOf(item);
    const newKey = keyOf(name);
    if (newKey !== oldKey && Object.prototype.hasOwnProperty.call(list.refs, newKey)) {
      return message('That learned item already exists.');
    }
    const value = prompt('Correct the aisle:', String(list.refs[oldKey]).replace(/^Aisle /, ''));
    if (value === null || !value.trim()) return;
    delete list.refs[oldKey];
    list.refs[newKey] = 'Aisle ' + value.trim().replace(/^aisle\s*/i, '');
    list.items = list.items.map(x => keyOf(x) === oldKey ? name : x);
    save(); render(); message('Learned entry corrected.');
  }

  function forget(item, confirmFirst = false) {
    const list = current();
    const key = keyOf(item);
    if (!Object.prototype.hasOwnProperty.call(list.refs, key)) return respond('No learned aisle for ' + item);
    if (confirmFirst && !confirm('Forget the learned aisle for ' + item + '?')) return;
    delete list.refs[key];
    save(); render(); respond('Forgot the aisle for ' + item);
  }

  function add(item) {
    item = item.trim();
    if (!item) return;
    if (current().items.some(x => keyOf(x) === keyOf(item))) return respond(item + ' is already on the list');
    current().items.push(item);
    save(); render();
    respond('Added ' + item);
    if (!current().refs[keyOf(item)] && state.ask === 'now') {
      pendingItem = item;
      pendingListId = state.current;
      respond('Which aisle is ' + item + ' in?');
    }
  }

  function makeList(name) {
    name = name.trim();
    if (!name) return;
    if (state.lists.some(l => keyOf(l.name) === keyOf(name))) return respond('List already exists');
    const id = 'list-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    state.lists.push({ id, name, items: [], refs: {} });
    state.current = id;
    save(); render(); respond('Created ' + name);
  }

  function sortEntries() {
    const list = current();
    list.items.sort((a, b) => {
      const x = list.refs[keyOf(a)] || '';
      const y = list.refs[keyOf(b)] || '';
      if (!x) return y ? 1 : a.localeCompare(b);
      if (!y) return -1;
      return x.localeCompare(y, undefined, { numeric: true }) || a.localeCompare(b);
    });
    save(); render(); respond('Sorted by aisle');
  }

  function command(raw) {
    const text = raw.trim().replace(/[.!?]$/, '');
    if (!text) return;
    let match;

    if ((match = text.match(/^(?:forget|remove learned|delete learned)\s+(.+)$/i))) {
      forget(match[1]); return;
    }
    if ((match = text.match(/^(.+?)\s+(?:is\s+)?(?:in\s+)?(?:aisle|isle|lyle)\s+(.+)$/i))) {
      assignAisle(match[1], match[2]); return;
    }
    if (pendingItem && pendingListId === state.current &&
        (match = text.match(/^(?:aisle\s+)?([\w -]+)$/i)) &&
        !/^(add|remove|open|delete|where|read|sort|create|forget)\b/i.test(text)) {
      assignAisle(pendingItem, match[1]); return;
    }
    if ((match = text.match(/^(?:add|put)\s+(.+)$/i))) { add(match[1]); return; }
    if ((match = text.match(/^(?:remove|delete)\s+(.+)$/i))) {
      const list = current();
      const item = list.items.find(x => keyOf(x) === keyOf(match[1]));
      if (!item) return respond('Item not found');
      list.items = list.items.filter(x => x !== item);
      save(); render(); respond('Removed ' + item); return;
    }
    if ((match = text.match(/^(?:where is|find)\s+(.+)$/i))) {
      respond(current().refs[keyOf(match[1])] || 'Aisle unknown for ' + match[1]); return;
    }
    if ((match = text.match(/^(?:open|switch to)\s+(?:my\s+)?(.+?)(?:\s+list)?$/i))) {
      const list = state.lists.find(l => keyOf(l.name) === keyOf(match[1]));
      if (!list) return respond('List not found');
      state.current = list.id; pendingItem = null;
      save(); render(); respond('Opened ' + list.name); return;
    }
    if ((match = text.match(/^(?:create|new)\s+(?:list\s+)?(.+)$/i))) { makeList(match[1]); return; }
    if (/^read (?:my |the )?list$/i.test(text)) {
      respond(current().items.length ? current().items.join(', ') : 'The list is empty'); return;
    }
    if (/^sort (?:my |the )?list(?: by aisle)?$/i.test(text)) { sortEntries(); return; }
    add(text);
  }

  $('entryForm').addEventListener('submit', event => {
    event.preventDefault(); command($('entry').value); $('entry').value = '';
  });
  $('lists').addEventListener('change', event => {
    state.current = event.target.value; pendingItem = null; save(); render();
  });
  $('ask').addEventListener('change', event => { state.ask = event.target.value; save(); });
  $('newList').onclick = () => { const name = prompt('New list name:'); if (name) makeList(name); };
  $('renameList').onclick = () => {
    const name = prompt('Rename list:', current().name);
    if (!name || !name.trim()) return;
    if (state.lists.some(l => l !== current() && keyOf(l.name) === keyOf(name))) return message('Name already in use.');
    current().name = name.trim(); save(); render();
  };
  $('deleteList').onclick = () => {
    if (state.lists.length === 1) return message('Keep at least one list.');
    if (!confirm('Delete this list, entries and learned aisles?')) return;
    state.lists = state.lists.filter(l => l.id !== state.current);
    state.current = state.lists[0].id; pendingItem = null; save(); render();
  };
  $('sort').onclick = sortEntries;
  $('export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'my-lists-backup.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('import').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      if (!Array.isArray(imported.lists) || !imported.lists.length ||
          !imported.lists.every(l => typeof l.id === 'string' && typeof l.name === 'string' &&
            Array.isArray(l.items) && l.items.every(x => typeof x === 'string') &&
            l.refs && typeof l.refs === 'object' && !Array.isArray(l.refs))) throw Error('Invalid backup');
      if (confirm('Replace all existing lists with this backup?')) {
        state = imported; pendingItem = null; save(); render(); message('Backup imported.');
      }
    } catch (error) { message('Import failed: ' + error.message); }
    event.target.value = '';
  };

  if (!SpeechAPI) {
    $('start').disabled = true;
    $('status').textContent = 'Speech recognition unavailable here. Typing still works.';
  } else {
    recognition = new SpeechAPI();
    recognition.lang = 'en-GB';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onstart = () => { $('status').textContent = 'Listening...'; };
    recognition.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          const heard = event.results[i][0].transcript;
          $('status').textContent = 'Heard: ' + heard;
          command(heard);
        }
      }
    };
    recognition.onerror = event => { $('status').textContent = 'Microphone: ' + event.error; };
    recognition.onend = () => {
      listening = false;
      if (!$('status').textContent.startsWith('Microphone:'))
        $('status').textContent = 'Not listening. Tap Start to resume.';
    };
    $('start').onclick = () => {
      if (listening) return;
      try { recognition.start(); listening = true; }
      catch (error) { $('status').textContent = 'Cannot start: ' + error.message; }
    };
    $('stop').onclick = () => { listening = false; recognition.stop(); $('status').textContent = 'Not listening'; };
  }
  render();
})();
