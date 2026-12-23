(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = text => { $('cloudStatus').textContent = text; };
  const url = typeof SUPABASE_URL === 'string' ? SUPABASE_URL : '';
  const key = typeof SUPABASE_KEY === 'string' ? SUPABASE_KEY : '';
  if (!url || !key || !window.supabase) {
    status('Cloud library or configuration unavailable. Local lists still work.');
    return;
  }
  const client = window.supabase.createClient(url, key);
  let user = null;
  let baseline = null;
  let cloudRowId = null;
  let dirty = false;
  let busy = false;
  let ready = false;
  let paused = false;
  let timer = null;
  let epoch = 0;
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const serialize = obj => JSON.stringify(obj);
  const local = () => window.MyListsBridge.getLocal();

  function showAuth() {
    $('loggedOut').hidden = !!user;
    $('loggedIn').hidden = !user;
    $('accountName').textContent = user ? 'Signed in: ' + user.email : '';
  }
  async function readCloud() {
    const result = await client.from('user_lists')
      .select('id,list_data').eq('user_id', user.id).maybeSingle();
    if (result.error) throw result.error;
    return result.data;
  }
  function remember(row) {
    cloudRowId = row ? row.id : null;
    baseline = row ? clone(row.list_data) : null;
  }
  async function initialise() {
    const ticket = ++epoch;
    ready = false;
    dirty = false;
    paused = false;
    remember(null);
    if (!user) { showAuth(); status('Signed out. Local lists are available.'); return; }
    showAuth();
    status('Checking cloud data...');
    try {
      const row = await readCloud();
      if (ticket !== epoch) return;
      remember(row);
      if (row) {
        // Never overwrite local data without consent during initial migration.
        status('Cloud lists found. Select Load cloud lists to use them here, or export a backup first.');
      } else {
        status('No cloud lists yet. Export a backup, then select Upload this device’s lists once.');
      }
    } catch (error) { status('Cloud read failed: ' + error.message); }
  }
  async function uploadFirst() {
    if (!user || busy) return;
    if (!confirm('Replace cloud data with THIS device’s lists? Back up both devices first.')) return;
    busy = true;
    const ticket = epoch;
    try {
      const latest = await readCloud();
      if (ticket !== epoch) return;
      if (latest && !confirm('Cloud data already exists. Overwrite it with this device’s lists?')) return;
      const payload = clone(local());
      const result = await client.from('user_lists').upsert(
        { user_id: user.id, list_data: payload }, { onConflict: 'user_id' }
      ).select('id,list_data').single();
      if (result.error) throw result.error;
      remember(result.data);
      ready = true;
      dirty = serialize(local()) !== serialize(payload);
      paused = false;
      status('Cloud connected. Changes will sync automatically while online.');
    } catch (error) { status('Upload failed: ' + error.message); }
    finally { busy = false; if (dirty) schedule(); }
  }
  async function loadCloud() {
    if (!user || busy) return;
    if (!confirm('Replace this device’s lists with the cloud copy? Export a local backup first.')) return;
    busy = true;
    try {
      const row = await readCloud();
      if (!row || !row.list_data) throw Error('No cloud data found');
      window.MyListsBridge.loadRemote(row.list_data);
      remember(row);
      ready = true;
      dirty = false;
      paused = false;
      status('Cloud connected. Automatic synchronisation is active.');
    } catch (error) { status('Could not load cloud lists: ' + error.message); }
    finally { busy = false; }
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 1000);
  }
  async function flush() {
    if (!user || !ready || paused || busy || !dirty) return;
    busy = true;
    const ticket = epoch;
    try {
      // Read before writing to avoid silently overwriting a changed cloud copy.
      const remote = await readCloud();
      if (ticket !== epoch) return;
      if (!remote || serialize(remote.list_data) !== serialize(baseline)) {
        paused = true;
        status('Sync paused: cloud data changed elsewhere. Export this device’s backup, then choose Load cloud lists or Upload this device’s lists.');
        return;
      }
      const snapshot = clone(local());
      const result = await client.from('user_lists')
        .update({ list_data: snapshot }).eq('user_id', user.id).eq('id', cloudRowId)
        .select('id,list_data').single();
      if (result.error) throw result.error;
      remember(result.data);
      dirty = serialize(local()) !== serialize(snapshot);
      status('Saved to cloud.');
    } catch (error) { status('Cloud save failed. Local changes kept: ' + error.message); }
    finally { busy = false; if (dirty && !paused && ticket === epoch) schedule(); }
  }
  async function poll() {
    if (!user || !ready || busy || dirty || paused) return;
    busy = true;
    const ticket = epoch;
    try {
      const remote = await readCloud();
      if (ticket !== epoch) return;
      if (remote && serialize(remote.list_data) !== serialize(baseline)) {
        // Do not discard unsynchronised local changes.
        if (serialize(local()) !== serialize(baseline)) {
          paused = true;
          status('Sync paused due to changes on both devices. Export a backup before choosing a copy.');
        } else {
          window.MyListsBridge.loadRemote(remote.list_data);
          remember(remote);
          status('Updated from cloud.');
        }
      }
    } catch (error) { status('Cloud check failed: ' + error.message); }
    finally { busy = false; }
  }
  window.MyListsSync = {
    localChanged: () => {
      if (!ready || !user) return;
      dirty = true;
      status('Local change saved; synchronising...');
      schedule();
    }
  };
  async function authenticate(create) {
    const email = $('cloudEmail').value.trim();
    const password = $('cloudPassword').value;
    if (!email || password.length < 12) { status('Enter your email and a password of at least 12 characters.'); return; }
    try {
      const response = create
        ? await client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
        : await client.auth.signInWithPassword({ email, password });
      if (response.error) throw response.error;
      $('cloudPassword').value = '';
      status(create ? 'Check your email for a confirmation link, then sign in.' : 'Signed in.');
    } catch (error) { status('Authentication failed: ' + error.message); }
  }
  $('signUp').onclick = () => authenticate(true);
  $('signIn').onclick = () => authenticate(false);
  $('uploadFirst').onclick = uploadFirst;
  $('loadCloud').onclick = loadCloud;
  $('signOut').onclick = async () => {
    if (dirty && !confirm('Local changes may not have synced. Sign out anyway?')) return;
    await client.auth.signOut();
  };
  client.auth.onAuthStateChange((_event, session) => {
    const next = session?.user || null;
    if (next?.id !== user?.id) {
      user = next;
      // Defer database calls outside auth callbacks.
      setTimeout(initialise, 0);
    }
  });
  client.auth.getSession().then(({ data }) => {
    if (data.session?.user && !user) { user = data.session.user; initialise(); }
    else showAuth();
  });
  setInterval(poll, 12000);
})();
