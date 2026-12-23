(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const status = text => { $('cloudStatus').textContent = text; };
  const url = typeof SUPABASE_URL === 'string' ? SUPABASE_URL : '';
  const key = typeof SUPABASE_KEY === 'string' ? SUPABASE_KEY : '';
  if (!url || !key || !window.supabase || !window.MyListsBridge) {
    status('Offline: cloud library, configuration or app bridge missing. Local lists are safe.');
    return;
  }

  const client = window.supabase.createClient(url, key);
  const copy = value => JSON.parse(JSON.stringify(value));
  const json = value => JSON.stringify(value);
  const local = () => window.MyListsBridge.getLocal();
  let user = null;
  let baseline = null;
  let rowId = null;
  let active = false;
  let paused = false;
  let busy = false;
  let dirty = false;
  let generation = 0;
  let retryTimer = null;

  function baselineKey() {
    return 'my-lists-v5-sync-base:' + url + ':' + user.id;
  }
  function getSavedBaseline() {
    try { return JSON.parse(localStorage.getItem(baselineKey())); }
    catch (_) { return null; }
  }
  function setBaseline(row) {
    rowId = row?.id ?? null;
    baseline = row ? copy(row.list_data) : null;
    if (row) localStorage.setItem(baselineKey(), json(baseline));
  }
  function displayAuth() {
    $('loggedOut').hidden = !!user;
    $('loggedIn').hidden = !user;
    $('accountName').textContent = user ? 'Signed in: ' + user.email : '';
  }
  async function readCloud() {
    const { data, error } = await client.from('user_lists')
      .select('id,list_data').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  }
  function conflict(reason) {
    paused = true;
    active = false;
    status('Conflict: ' + reason + ' Export a backup before choosing Load cloud lists or Upload this device’s lists.');
  }

  async function initialise() {
    const token = ++generation;
    active = false;
    dirty = false;
    paused = false;
    displayAuth();
    if (!user) {
      baseline = null;
      status('Signed out. Local lists remain available.');
      return;
    }
    status('Checking cloud...');
    try {
      const saved = getSavedBaseline();
      const row = await readCloud();
      if (token !== generation) return;
      if (!row) {
        status('No cloud lists yet. Export a backup, then Upload this device’s lists.');
        return;
      }
      setBaseline(row);
      const onDevice = json(local());
      const inCloud = json(row.list_data);
      if (onDevice === inCloud) {
        active = true;
        status('Connected: local and cloud lists match. Automatic sync is active.');
      } else if (saved && json(saved) === onDevice) {
        // The device has not changed since the last successful sync.
        window.MyListsBridge.loadRemote(row.list_data);
        active = true;
        status('Connected: updated from cloud. Automatic sync is active.');
      } else if (saved && json(saved) === inCloud) {
        // Offline changes can be uploaded after checking cloud is unchanged.
        active = true;
        dirty = true;
        status('Connected: saving changes made on this device...');
        schedule();
      } else if (saved) {
        conflict('both copies changed since the last successful sync.');
      } else {
        status('Cloud lists found. Export a backup, then select Load cloud lists to connect this device.');
      }
    } catch (error) {
      status('Offline: cloud read failed: ' + error.message + '. Local lists remain available.');
    }
  }

  async function loadCloud() {
    if (!user || busy) return;
    if (!confirm('Replace this device’s lists with the cloud copy? Export a backup first.')) return;
    busy = true;
    try {
      const row = await readCloud();
      if (!row?.list_data) throw Error('No cloud lists found');
      window.MyListsBridge.loadRemote(row.list_data);
      setBaseline(row);
      active = true;
      paused = false;
      dirty = false;
      status('Connected: cloud lists loaded. Automatic sync is active.');
    } catch (error) { status('Load failed: ' + error.message); }
    finally { busy = false; }
  }

  async function uploadDevice() {
    if (!user || busy) return;
    if (!confirm('Replace the cloud copy with THIS device’s lists? Export backups first.')) return;
    busy = true;
    try {
      const row = await readCloud();
      if (row && !confirm('Cloud data exists. Overwrite it with this device’s lists?')) return;
      const snapshot = copy(local());
      const { data, error } = await client.from('user_lists')
        .upsert({ user_id: user.id, list_data: snapshot }, { onConflict: 'user_id' })
        .select('id,list_data').single();
      if (error) throw error;
      setBaseline(data);
      active = true;
      paused = false;
      dirty = json(local()) !== json(snapshot);
      status('Connected: uploaded to cloud. Automatic sync is active.');
    } catch (error) { status('Upload failed: ' + error.message); }
    finally { busy = false; if (dirty) schedule(); }
  }

  function schedule() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(flush, 1200);
  }
  async function flush() {
    if (!user || !active || paused || busy || !dirty) return;
    busy = true;
    const token = generation;
    try {
      const row = await readCloud();
      if (token !== generation) return;
      if (!row || json(row.list_data) !== json(baseline)) {
        conflict('cloud changed before your local changes could be saved.');
        return;
      }
      const snapshot = copy(local());
      const { data, error } = await client.from('user_lists')
        .update({ list_data: snapshot })
        .eq('id', rowId).eq('user_id', user.id)
        .select('id,list_data').single();
      if (error) throw error;
      setBaseline(data);
      dirty = json(local()) !== json(snapshot);
      status('Saved to cloud.');
    } catch (error) {
      status('Offline: cloud save failed. Changes are kept locally: ' + error.message);
    } finally {
      busy = false;
      if (dirty && active && !paused && token === generation) schedule();
    }
  }
  async function checkUpdates() {
    if (!user || !active || busy || paused) return;
    if (dirty) { schedule(); return; }
    busy = true;
    const token = generation;
    try {
      const row = await readCloud();
      if (token !== generation) return;
      if (!row || json(row.list_data) === json(baseline)) return;
      if (json(local()) !== json(baseline)) {
        conflict('unsaved local and cloud changes were detected.');
        return;
      }
      window.MyListsBridge.loadRemote(row.list_data);
      setBaseline(row);
      status('Connected: updated from cloud.');
    } catch (error) {
      status('Offline: could not check for updates. Local lists are available.');
    } finally { busy = false; }
  }

  window.MyListsSync = {
    localChanged: () => {
      if (!user || !active || paused) return;
      dirty = true;
      status('Saving to cloud...');
      schedule();
    }
  };

  async function authenticate(signUp) {
    const email = $('cloudEmail').value.trim();
    const password = $('cloudPassword').value;
    if (!email || password.length < 12) {
      status('Enter your email and a password of at least 12 characters.');
      return;
    }
    try {
      const { error } = signUp
        ? await client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
        : await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      $('cloudPassword').value = '';
      if (signUp) status('Check your email for a confirmation link, then sign in.');
    } catch (error) { status('Authentication failed: ' + error.message); }
  }
  $('signIn').onclick = () => authenticate(false);
  $('signUp').onclick = () => authenticate(true);
  $('loadCloud').onclick = loadCloud;
  $('uploadFirst').onclick = uploadDevice;
  $('signOut').onclick = async () => {
    if (dirty && !confirm('Changes may not have synced. Sign out anyway?')) return;
    await client.auth.signOut();
  };

  client.auth.onAuthStateChange((_event, session) => {
    const next = session?.user || null;
    if (next?.id !== user?.id) {
      user = next;
      setTimeout(initialise, 0);
    }
  });
  client.auth.getSession().then(({ data }) => {
    if (data.session?.user && !user) {
      user = data.session.user;
      initialise();
    } else displayAuth();
  });
  setInterval(checkUpdates, 12000);
  window.addEventListener('online', () => {
    if (dirty) schedule();
    else checkUpdates();
  });
})();
