(() => {
  'use strict';
  // Same storage key and data structure as Versions 1-3.
  const KEY = 'susan-list-prototype-v1';
  const $ = id => document.getElementById(id);
  const normal = text => String(text).trim().toLowerCase();
  let data;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch (_) {}
  if (!data || !Array.isArray(data.lists) || !data.lists.length) {
    data = { lists: [{ id: 'shopping', name: 'Shopping', items: [], refs: {} }], current: 'shopping', ask: 'later' };
  }
  // Old lists use strings in items. Keep them unchanged and store completion separately.
  for (const list of data.lists) {
    if (!list.completed || typeof list.completed !== 'object') list.completed = {};
    if (!list.refs || typeof list.refs !== 'object') list.refs = {};
  }
  data.view ||= { group: false, hide: false };
  let pending = null;
  let recognition = null;
  let listening = false;
  let speaking = false;
  const current = () => data.lists.find(l => l.id === data.current) || data.lists[0];

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (_) { message('Saving failed. Please export a backup.'); }
  }
  function message(text) { $('message').textContent = text; }
  function respond(text) {
    message(text);
    if ($('speak').checked && 'speechSynthesis' in window) {
      speaking = true;
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-GB';
      utterance.onend = () => { speaking = false; };
      utterance.onerror = () => { speaking = false; };
      speechSynthesis.speak(utterance);
    }
  }
  function button(text, callback, danger = false) {
    const b = document.createElement('button');
    b.textContent = text;
    b.type = 'button';
    if (danger) b.className = 'danger';
    b.onclick = callback;
    return b;
  }
  function aisleFor(list, item) { return list.refs[normal(item)] || 'Aisle unknown'; }
  function aisleOrder(list, a, b) {
    const x = list.refs[normal(a)] || '';
    const y = list.refs[normal(b)] || '';
    if (!x) return y ? 1 : a.localeCompare(b);
    if (!y) return -1;
    return x.localeCompare(y, undefined, { numeric: true }) || a.localeCompare(b);
  }
  function render() {
    if (!data.lists.some(l => l.id === data.current)) data.current = data.lists[0].id;
    const list = current();
    $('lists').replaceChildren(...data.lists.map(l => {
      const option = document.createElement('option');
      option.value = l.id;
      option.textContent = l.name;
      return option;
    }));
    $('lists').value = data.current;
    $('ask').value = data.ask === 'now' ? 'now' : 'later';
    $('group').checked = !!data.view.group;
    $('hide').checked = !!data.view.hide;
    $('items').replaceChildren();
    let entries = list.items.filter(item => !data.view.hide || !list.completed[normal(item)]);
    if (data.view.group) entries = [...entries].sort((a, b) => aisleOrder(list, a, b));
    let previousGroup = null;
    for (const item of entries) {
      const groupName = aisleFor(list, item);
      if (data.view.group && groupName !== previousGroup) {
        const heading = document.createElement('h3');
        heading.className = 'group-title';
        heading.textContent = groupName;
        $('items').append(heading);
        previousGroup = groupName;
      }
      const row = document.createElement('div');
      row.className = 'item' + (list.completed[normal(item)] ? ' done' : '');
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !!list.completed[normal(item)];
      check.onchange = () => setCompleted(item, check.checked, false);
      const name = document.createElement('span');
      name.className = 'item-name';
      name.textContent = item + (data.view.group ? '' : ' (' + groupName + ')');
      label.append(check, name);
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(button('Aisle', () => editAisle(item)),
        button('Remove', () => removeItem(item, false), true));
      row.append(label, actions);
      $('items').append(row);
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'No items to display.';
      $('items').append(empty);
    }
    $('references').replaceChildren(...Object.entries(list.refs).sort().map(([item, aisle]) => {
      const row = document.createElement('li');
      const text = document.createElement('span');
      text.textContent = item + ': ' + aisle;
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(button('Edit', () => editReference(item)),
        button('Delete', () => forget(item, true), true));
      row.append(text, actions);
      return row;
    }));
  }
  function setCompleted(item, value, speak = true) {
    const list = current();
    const found = list.items.find(x => normal(x) === normal(item));
    if (!found) return respond('Item not found: ' + item);
    if (value) list.completed[normal(found)] = true;
    else delete list.completed[normal(found)];
    save(); render();
    if (speak) respond((value ? 'Ticked off ' : 'Unticked ') + found);
  }
  function removeItem(item, speak = true) {
    const list = current();
    const found = list.items.find(x => normal(x) === normal(item));
    if (!found) return respond('Item not found: ' + item);
    list.items = list.items.filter(x => x !== found);
    delete list.completed[normal(found)];
    save(); render();
    if (speak) respond('Removed ' + found);
  }
  function clearCompleted() {
    const list = current();
    const count = list.items.filter(x => list.completed[normal(x)]).length;
    if (!count) return message('No completed items to clear.');
    if (!confirm('Remove ' + count + ' completed item(s)? Learned aisles will be kept.')) return;
    list.items = list.items.filter(x => !list.completed[normal(x)]);
    list.completed = {};
    save(); render(); respond('Cleared ' + count + ' completed items');
  }
  function setAisle(item, value) {
    const text = String(value).trim().replace(/^aisle\s*/i, '');
    if (!text || text.length > 50) return message('Please enter a valid aisle.');
    current().refs[normal(item)] = 'Aisle ' + text;
    pending = null;
    save(); render(); respond('Remembered ' + item + ' in aisle ' + text);
  }
  function editAisle(item) {
    const old = current().refs[normal(item)] || '';
    const value = prompt('Aisle for ' + item + ':', old.replace(/^Aisle /, ''));
    if (value !== null && value.trim()) setAisle(item, value);
  }
  function editReference(item) {
    const list = current();
    const name = prompt('Correct item name:', item);
    if (!name || !name.trim()) return;
    const newKey = normal(name);
    if (newKey !== normal(item) && Object.prototype.hasOwnProperty.call(list.refs, newKey))
      return message('That learned item already exists.');
    const value = prompt('Correct aisle:', String(list.refs[item]).replace(/^Aisle /, ''));
    if (value === null || !value.trim()) return;
    delete list.refs[item];
    list.refs[newKey] = 'Aisle ' + value.trim().replace(/^aisle\s*/i, '');
    list.items = list.items.map(x => normal(x) === item ? name.trim() : x);
    if (list.completed[item]) {
      delete list.completed[item];
      list.completed[newKey] = true;
    }
    save(); render(); message('Learned entry corrected.');
  }
  function forget(item, confirmFirst = false) {
    const list = current();
    if (!Object.prototype.hasOwnProperty.call(list.refs, normal(item)))
      return respond('No learned aisle for ' + item);
    if (confirmFirst && !confirm('Forget learned aisle for ' + item + '?')) return;
    delete list.refs[normal(item)];
    save(); render(); respond('Forgot ' + item);
  }
  function add(item) {
    item = item.trim();
    if (!item) return;
    if (current().items.some(x => normal(x) === normal(item))) return respond('Already on the list: ' + item);
    current().items.push(item);
    save(); render(); respond('Added ' + item);
    if (data.ask === 'now' && !current().refs[normal(item)]) {
      pending = { item, listId: data.current };
      respond('Which aisle is ' + item + ' in?');
    }
  }
  function newList(name) {
    name = name.trim();
    if (!name) return;
    if (data.lists.some(l => normal(l.name) === normal(name))) return respond('List already exists');
    const id = 'list-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    data.lists.push({ id, name, items: [], refs: {}, completed: {} });
    data.current = id;
    pending = null;
    save(); render(); respond('Created ' + name);
  }
  function sortEntries() {
    current().items.sort((a, b) => aisleOrder(current(), a, b));
    save(); render(); respond('Sorted by aisle');
  }
  function command(raw) {
    const text = raw.trim().replace(/[.!?]$/, '');
    if (!text) return;
    let match;
    // Explicit commands are checked before interpreting an aisle answer.
    if ((match = text.match(/^(?:forget|remove learned|delete learned)\s+(.+)$/i))) return forget(match[1]);
    if ((match = text.match(/^(?:bought|purchased|tick off|check off|mark bought)\s+(.+)$/i))) return setCompleted(match[1], true);
    if ((match = text.match(/^(?:uncheck|untick|not bought)\s+(.+)$/i))) return setCompleted(match[1], false);
    if (/^clear (?:my |the )?(?:completed|bought)(?: items)?$/i.test(text)) return clearCompleted();
    if ((match = text.match(/^(?:add|put)\s+(.+)$/i))) return add(match[1]);
    if ((match = text.match(/^(?:remove|delete)\s+(.+)$/i))) return removeItem(match[1]);
    if ((match = text.match(/^(?:where is|find)\s+(.+)$/i)))
      return respond(current().refs[normal(match[1])] || 'Aisle unknown for ' + match[1]);
    if ((match = text.match(/^(?:open|switch to)\s+(?:my\s+)?(.+?)(?:\s+list)?$/i))) {
      const list = data.lists.find(l => normal(l.name) === normal(match[1]));
      if (!list) return respond('List not found');
      data.current = list.id; pending = null;
      save(); render(); return respond('Opened ' + list.name);
    }
    if ((match = text.match(/^(?:create|new)\s+(?:list\s+)?(.+)$/i))) return newList(match[1]);
    if (/^(?:sort by aisle|sort (?:my |the )?list(?: by aisle)?)$/i.test(text)) return sortEntries();
    if (/^read (?:my |the )?list$/i.test(text))
      return respond(current().items.length ? current().items.join(', ') : 'The list is empty');
    if ((match = text.match(/^(.+?)\s+(?:is\s+)?(?:in\s+)?(?:aisle|isle|lyle)\s+(.+)$/i)))
      return setAisle(match[1], match[2]);
    if (pending && pending.listId === data.current &&
        (match = text.match(/^(?:aisle\s+)?([\w -]+)$/i)))
      return setAisle(pending.item, match[1]);
    add(text);
  }
  $('entryForm').onsubmit = event => {
    event.preventDefault();
    command($('entry').value);
    $('entry').value = '';
  };
  $('lists').onchange = event => { data.current = event.target.value; pending = null; save(); render(); };
  $('ask').onchange = event => { data.ask = event.target.value; save(); };
  $('group').onchange = event => { data.view.group = event.target.checked; save(); render(); };
  $('hide').onchange = event => { data.view.hide = event.target.checked; save(); render(); };
  $('newList').onclick = () => { const name = prompt('New list name:'); if (name) newList(name); };
  $('renameList').onclick = () => {
    const name = prompt('Rename list:', current().name);
    if (!name || !name.trim()) return;
    if (data.lists.some(l => l !== current() && normal(l.name) === normal(name))) return message('Name already used.');
    current().name = name.trim(); save(); render();
  };
  $('deleteList').onclick = () => {
    if (data.lists.length === 1) return message('Keep at least one list.');
    if (!confirm('Delete this list and its information?')) return;
    data.lists = data.lists.filter(l => l.id !== data.current);
    data.current = data.lists[0].id;
    pending = null; save(); render();
  };
  $('sort').onclick = sortEntries;
  $('clear').onclick = clearCompleted;
  $('export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'my-lists-backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('import').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text());
      if (!Array.isArray(incoming.lists) || !incoming.lists.length ||
          !incoming.lists.every(l => typeof l.id === 'string' && typeof l.name === 'string' &&
            Array.isArray(l.items) && l.items.every(x => typeof x === 'string') &&
            l.refs && typeof l.refs === 'object' && !Array.isArray(l.refs))) throw Error('Invalid backup');
      if (confirm('Replace ALL existing lists with this backup?')) {
        data = incoming;
        data.view ||= { group: false, hide: false };
        for (const list of data.lists) list.completed ||= {};
        pending = null; save(); render(); message('Backup imported.');
      }
    } catch (error) { message('Import failed: ' + error.message); }
    event.target.value = '';
  };
  const SpeechAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechAPI) {
    $('start').disabled = true;
    $('status').textContent = 'Speech recognition unavailable. Typed commands still work.';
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
          if (!speaking) command(heard);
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
    $('stop').onclick = () => {
      listening = false;
      try { recognition.stop(); } catch (_) {}
      $('status').textContent = 'Not listening';
    };
  }
  render();
})();
