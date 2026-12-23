(() => {
  'use strict';
  // Preserve the storage format used by Versions 1, 2, 3 and 4.
  const KEY = 'susan-list-prototype-v1';
  const $ = id => document.getElementById(id);
  const norm = value => String(value).trim().toLowerCase();
  let data;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch (_) {}
  if (!data || !Array.isArray(data.lists) || !data.lists.length) {
    data = { lists: [{ id: 'shopping', name: 'Shopping', items: [], refs: {}, completed: {} }], current: 'shopping', ask: 'later' };
  }
  data.view ||= { group: false, hide: false };
  for (const list of data.lists) {
    list.completed ||= {};
    list.refs ||= {};
  }
  const current = () => data.lists.find(l => l.id === data.current) || data.lists[0];
  let pending = null;
  let recognition;
  let listening = false;
  let speaking = false;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); window.MyListsSync?.localChanged(data); }
    catch (_) { message('Saving failed. Export a backup.'); }
  }
  function message(text) { $('message').textContent = text; }
  function respond(text) {
    message(text);
    if ($('speak').checked && 'speechSynthesis' in window) {
      speaking = true;
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-GB';
      utterance.onend = utterance.onerror = () => { speaking = false; };
      speechSynthesis.speak(utterance);
    }
  }
  function button(text, callback, danger = false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (danger) b.className = 'danger';
    b.onclick = callback;
    return b;
  }
  function aisle(list, item) { return list.refs[norm(item)] || 'Aisle unknown'; }
  function compareAisles(list, a, b) {
    const x = list.refs[norm(a)] || '';
    const y = list.refs[norm(b)] || '';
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
    let entries = list.items.filter(x => !data.view.hide || !list.completed[norm(x)]);
    if (data.view.group) entries = [...entries].sort((a, b) => compareAisles(list, a, b));
    let lastGroup = null;
    for (const item of entries) {
      const location = aisle(list, item);
      if (data.view.group && lastGroup !== location) {
        const heading = document.createElement('h3');
        heading.className = 'group-title';
        heading.textContent = location;
        $('items').append(heading);
        lastGroup = location;
      }
      const row = document.createElement('div');
      row.className = 'item' + (list.completed[norm(item)] ? ' done' : '');
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = !!list.completed[norm(item)];
      checkbox.onchange = () => complete(item, checkbox.checked, false);
      const name = document.createElement('span');
      name.className = 'item-name';
      name.textContent = item + (data.view.group ? '' : ' (' + location + ')');
      label.append(checkbox, name);
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(button('Aisle', () => editAisle(item)),
        button('Remove', () => remove(item, false), true));
      row.append(label, actions);
      $('items').append(row);
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No items to display.';
      $('items').append(empty);
    }
    $('references').replaceChildren(...Object.entries(list.refs).sort().map(([item, location]) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = item + ': ' + location;
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(button('Edit', () => editReference(item)),
        button('Delete', () => forget(item, true), true));
      row.append(label, actions);
      return row;
    }));
  }
  function complete(item, value, reply = true) {
    const list = current();
    const found = list.items.find(x => norm(x) === norm(item));
    if (!found) return respond('Item not found: ' + item);
    if (value) list.completed[norm(found)] = true;
    else delete list.completed[norm(found)];
    save(); render();
    if (reply) respond((value ? 'Ticked off ' : 'Unticked ') + found);
  }
  function remove(item, reply = true) {
    const list = current();
    const found = list.items.find(x => norm(x) === norm(item));
    if (!found) return respond('Item not found: ' + item);
    list.items = list.items.filter(x => x !== found);
    delete list.completed[norm(found)];
    save(); render();
    if (reply) respond('Removed ' + found);
  }
  function clearCompleted() {
    const list = current();
    const count = list.items.filter(x => list.completed[norm(x)]).length;
    if (!count) return message('No completed items.');
    if (!confirm('Remove ' + count + ' completed items? Learned aisles will remain.')) return;
    list.items = list.items.filter(x => !list.completed[norm(x)]);
    list.completed = {};
    save(); render(); respond('Cleared ' + count + ' completed items');
  }
  function setAisle(item, value) {
    const text = String(value).trim().replace(/^aisle\s*/i, '');
    if (!text || text.length > 50) return message('Enter a valid aisle.');
    current().refs[norm(item)] = 'Aisle ' + text;
    pending = null;
    save(); render(); respond('Remembered ' + item + ' in aisle ' + text);
  }
  function editAisle(item) {
    const old = current().refs[norm(item)] || '';
    const value = prompt('Aisle for ' + item + ':', old.replace(/^Aisle /, ''));
    if (value !== null && value.trim()) setAisle(item, value);
  }
  function editReference(item) {
    const list = current();
    const name = prompt('Correct item name:', item);
    if (!name || !name.trim()) return;
    const newKey = norm(name);
    if (newKey !== item && Object.prototype.hasOwnProperty.call(list.refs, newKey))
      return message('That learned item already exists.');
    const value = prompt('Correct aisle:', String(list.refs[item]).replace(/^Aisle /, ''));
    if (value === null || !value.trim()) return;
    delete list.refs[item];
    list.refs[newKey] = 'Aisle ' + value.trim().replace(/^aisle\s*/i, '');
    list.items = list.items.map(x => norm(x) === item ? name.trim() : x);
    if (list.completed[item]) {
      delete list.completed[item];
      list.completed[newKey] = true;
    }
    save(); render(); message('Learned entry corrected.');
  }
  function forget(item, confirmFirst = false) {
    const list = current();
    if (!Object.prototype.hasOwnProperty.call(list.refs, norm(item))) return respond('No learned aisle for ' + item);
    if (confirmFirst && !confirm('Forget learned aisle for ' + item + '?')) return;
    delete list.refs[norm(item)];
    save(); render(); respond('Forgot ' + item);
  }
  function add(item) {
    item = item.trim();
    if (!item) return;
    if (current().items.some(x => norm(x) === norm(item))) return respond('Already on the list: ' + item);
    current().items.push(item);
    save(); render(); respond('Added ' + item);
    if (data.ask === 'now' && !current().refs[norm(item)]) {
      pending = { item, listId: data.current };
      respond('Which aisle is ' + item + ' in?');
    }
  }
  function createList(name) {
    name = name.trim();
    if (!name) return;
    if (data.lists.some(l => norm(l.name) === norm(name))) return respond('List already exists');
    const id = 'list-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    data.lists.push({ id, name, items: [], refs: {}, completed: {} });
    data.current = id; pending = null;
    save(); render(); respond('Created ' + name);
  }
  function sortItems() {
    current().items.sort((a, b) => compareAisles(current(), a, b));
    save(); render(); respond('Sorted by aisle');
  }
  function command(raw) {
    const text = raw.trim().replace(/[.!?]$/, '');
    if (!text) return;
    let m;
    if ((m = text.match(/^(?:forget|remove learned|delete learned)\s+(.+)$/i))) return forget(m[1]);
    if ((m = text.match(/^(?:bought|purchased|tick off|check off|mark bought)\s+(.+)$/i))) return complete(m[1], true);
    if ((m = text.match(/^(?:uncheck|untick|not bought)\s+(.+)$/i))) return complete(m[1], false);
    if (/^clear (?:my |the )?(?:completed|bought)(?: items)?$/i.test(text)) return clearCompleted();
    if ((m = text.match(/^(?:add|put)\s+(.+)$/i))) return add(m[1]);
    if ((m = text.match(/^(?:remove|delete)\s+(.+)$/i))) return remove(m[1]);
    if ((m = text.match(/^(?:where is|find)\s+(.+)$/i)))
      return respond(current().refs[norm(m[1])] || 'Aisle unknown for ' + m[1]);
    if ((m = text.match(/^(?:open|switch to)\s+(?:my\s+)?(.+?)(?:\s+list)?$/i))) {
      const list = data.lists.find(l => norm(l.name) === norm(m[1]));
      if (!list) return respond('List not found');
      data.current = list.id; pending = null;
      save(); render(); return respond('Opened ' + list.name);
    }
    if ((m = text.match(/^(?:create|new)\s+(?:list\s+)?(.+)$/i))) return createList(m[1]);
    if (/^(?:sort by aisle|sort (?:my |the )?list(?: by aisle)?)$/i.test(text)) return sortItems();
    if (/^read (?:my |the )?list$/i.test(text))
      return respond(current().items.length ? current().items.join(', ') : 'The list is empty');
    if ((m = text.match(/^(.+?)\s+(?:is\s+)?(?:in\s+)?(?:aisle|isle|lyle)\s+(.+)$/i))) return setAisle(m[1], m[2]);
    if (pending && pending.listId === data.current &&
        (m = text.match(/^(?:aisle\s+)?([\w -]+)$/i))) return setAisle(pending.item, m[1]);
    add(text);
  }

  // Build the print-only A4 sheet from the currently selected list.
  function printOutstanding() {
    const list = current();
    const outstanding = list.items.filter(x => !list.completed[norm(x)])
      .sort((a, b) => compareAisles(list, a, b));
    if (!outstanding.length) return message('There are no outstanding items to print.');
    $('printTitle').textContent = list.name;
    $('printDate').textContent = 'Printed: ' + new Date().toLocaleDateString('en-GB');
    const body = $('printRows');
    body.replaceChildren();
    for (const item of outstanding) {
      const row = document.createElement('tr');
      const tickCell = document.createElement('td');
      const square = document.createElement('span');
      square.className = 'print-box';
      tickCell.append(square);
      const nameCell = document.createElement('td');
      nameCell.textContent = item;
      const aisleCell = document.createElement('td');
      aisleCell.textContent = aisle(list, item);
      row.append(tickCell, nameCell, aisleCell);
      body.append(row);
    }
    window.print();
  }

  $('entryForm').onsubmit = event => {
    event.preventDefault(); command($('entry').value); $('entry').value = '';
  };
  $('lists').onchange = event => { data.current = event.target.value; pending = null; save(); render(); };
  $('ask').onchange = event => { data.ask = event.target.value; save(); };
  $('group').onchange = event => { data.view.group = event.target.checked; save(); render(); };
  $('hide').onchange = event => { data.view.hide = event.target.checked; save(); render(); };
  $('newList').onclick = () => { const name = prompt('New list name:'); if (name) createList(name); };
  $('renameList').onclick = () => {
    const name = prompt('Rename list:', current().name);
    if (!name || !name.trim()) return;
    if (data.lists.some(l => l !== current() && norm(l.name) === norm(name))) return message('Name already used.');
    current().name = name.trim(); save(); render();
  };
  $('deleteList').onclick = () => {
    if (data.lists.length === 1) return message('Keep at least one list.');
    if (!confirm('Delete this list and its information?')) return;
    data.lists = data.lists.filter(l => l.id !== data.current);
    data.current = data.lists[0].id; pending = null; save(); render();
  };
  $('sort').onclick = sortItems;
  $('clear').onclick = clearCompleted;
  $('printList').onclick = printOutstanding;
  $('export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'my-lists-backup.json'; link.click();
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
        data = incoming; data.view ||= { group: false, hide: false };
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
  // Remote updates enter through this bridge without triggering a cloud upload.
  window.MyListsBridge = {
    getLocal: () => JSON.parse(JSON.stringify(data)),
    loadRemote: incoming => {
      if (!incoming || !Array.isArray(incoming.lists) || !incoming.lists.length) throw Error('Invalid cloud data');
      data = incoming;
      data.view ||= { group: false, hide: false };
      for (const list of data.lists) { list.completed ||= {}; list.refs ||= {}; }
      pending = null;
      localStorage.setItem(KEY, JSON.stringify(data));
      render();
    }
  };
  render();
})();
