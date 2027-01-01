(() => {
  'use strict';

  const config = window.myMusicCloud;
  let client;
  let account;
  let running = false;
  let rerun = false;

  function status(message) {
    $('cloudStatus').textContent = message;
  }

  async function initializeCloud() {
    if (!config?.url || !config?.publishableKey) {
      status('Cloud sync is waiting for Supabase setup.');
      return;
    }

    status('Connecting to cloud sync…');
    try {
      if (!client) {
        const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
        client = createClient(config.url, config.publishableKey);
      }
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data.session) await connect(data.session.user);
      else showSignIn();
    } catch (error) {
      status('Cloud connection unavailable. ' + error.message);
      $('cloudConnect').classList.remove('hidden');
      $('cloudConnect').onclick = initializeCloud;
    }
  }

  function showSignIn() {
    status('Sign in with the same account on each device to sync music and playlists.');
    const button = $('cloudConnect');
    button.textContent = 'Sign in';
    button.classList.remove('hidden');
    button.onclick = () => showModal('Sign in to My Music',
      '<label>Email<input type="email" name="email" autocomplete="username" required></label>' +
      '<label>Password<input type="password" name="password" autocomplete="current-password" required></label>',
      async form => {
        const { data, error } = await client.auth.signInWithPassword({
          email: String(form.get('email')).trim(), password: String(form.get('password'))
        });
        if (error) throw error;
        try {
          await connect(data.user);
        } catch (error) {
          await client.auth.signOut({ scope: 'local' });
          throw error;
        }
      }, 'Sign in');
  }

  async function connect(user) {
    const binding = config.url + '/' + user.id;
    await new Promise((resolve, reject) => {
      const tx = db.transaction('syncSettings', 'readwrite');
      const settings = tx.objectStore('syncSettings');
      const request = settings.get('account');
      let conflict = false;
      request.onsuccess = () => {
        conflict = Boolean(request.result && request.result.binding !== binding);
        if (conflict) tx.abort();
        else settings.put({ id: 'account', binding });
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(conflict
        ? Error('This device library is linked to another account. Open a separate browser profile.')
        : tx.error || Error('Could not link device library.'));
    });
    account = user;
    $('cloudConnect').classList.add('hidden');
    $('cloudNow').classList.remove('hidden');
    sync();
  }

  function applyRemote(row, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction([row.collection, 'syncQueue'], 'readwrite');
      const pending = tx.objectStore('syncQueue').get(row.collection + '/' + row.item_id);
      pending.onsuccess = () => {
        if (pending.result) return;
        const store = tx.objectStore(row.collection);
        if (row.deleted) store.delete(row.item_id);
        else store.put(value);
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Could not update this device.'));
    });
  }

  async function upload(change, value) {
    const { file, cloudPath, cloudName, cloudType, ...metadata } = value || {};
    let path = cloudPath || null;
    if (file && !path) {
      path = account.id + '/' + change.version;
      // Send raw bytes so Safari does not have to serialize an IndexedDB File as multipart data.
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) throw Error('This device has an empty audio file for “' + value.title + '”. Reimport the original.');
      const { error } = await client.storage.from('my-music-audio').upload(path, bytes, {
        upsert: true,
        contentType: file.type || 'application/octet-stream'
      });
      if (error) throw error;
    }
    const { error } = await client.from('my_music_entries').upsert({
      user_id: account.id,
      collection: change.collection,
      item_id: change.itemId,
      deleted: !value,
      metadata,
      audio_path: path,
      audio_type: file?.type || cloudType || '',
      audio_name: file?.name || cloudName || ''
    });
    if (error) throw error;
    await new Promise((resolve, reject) => {
      const tx = db.transaction([change.collection, 'syncQueue'], 'readwrite');
      const pending = tx.objectStore('syncQueue');
      const request = pending.get(change.id);
      request.onsuccess = () => {
        if (request.result?.version !== change.version) return;
        if (file) tx.objectStore(change.collection).put({
          ...value, cloudPath: path, cloudName: file.name, cloudType: file.type
        });
        pending.delete(change.id);
      };
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Could not record upload.'));
    });
  }

  async function pull() {
    const local = {
      tracks: new Map((await all('tracks')).map(track => [track.id, track])),
      lists: new Map((await all('lists')).map(list => [list.id, list]))
    };
    let changed = false;
    let downloadFailure;
    const pageSize = 200;
    for (let start = 0; ; start += pageSize) {
      const { data, error } = await client.from('my_music_entries').select()
        .eq('user_id', account.id).order('collection').order('item_id')
        .range(start, start + pageSize - 1);
      if (error) throw error;
      for (const row of data) {
        const previous = local[row.collection].get(row.item_id);
        if (row.deleted && !previous) continue;
        if (row.deleted) {
          await applyRemote(row);
          changed = true;
          continue;
        }
        const { file, cloudPath, cloudName, cloudType, ...metadata } = previous || {};
        const keepAudio = Boolean(row.audio_path && keepOnDevice(row.item_id));
        const sameAudio = keepAudio && cloudPath === row.audio_path && Boolean(file);
        if (previous && (cloudPath || null) === row.audio_path &&
            (cloudName || '') === row.audio_name && (cloudType || '') === row.audio_type &&
            (keepAudio ? sameAudio : !file) &&
            Object.keys(row.metadata).length === Object.keys(metadata).length &&
            Object.keys(metadata).every(key =>
              JSON.stringify(metadata[key]) === JSON.stringify(row.metadata[key]))) continue;
        const value = { ...row.metadata, id: row.item_id };
        if (row.audio_path) {
          value.cloudPath = row.audio_path;
          value.cloudName = row.audio_name;
          value.cloudType = row.audio_type;
          if (sameAudio) value.file = file;
          else if (keepAudio) {
            try {
              value.file = await downloadAudio(value);
            } catch (error) {
              downloadFailure ||= error;
              continue;
            }
          }
        }
        await applyRemote(row, value);
        changed = true;
      }
      if (data.length < pageSize) {
        if (downloadFailure) throw downloadFailure;
        return changed;
      }
    }
  }

  function audioBucket() {
    if (!account || !navigator.onLine) throw Error('Go online and sign in to access cloud audio.');
    return client.storage.from('my-music-audio');
  }

  async function downloadAudio(track) {
    try {
      // Keep whole-file sync downloads separate from the streaming range cache.
      const { data, error } = await audioBucket().createSignedUrl(track.cloudPath, 60, { download: true });
      if (error) throw error;
      const url = new URL(data.signedUrl);
      url.searchParams.set('sync', crypto.randomUUID());
      const response = await fetch(url, { cache: 'no-store' });
      if (response.status !== 200) throw Error('Expected a complete file (HTTP ' + response.status + ').');
      const blob = await response.blob();
      if (!blob.size) throw Error('The downloaded file is empty.');
      return new File([blob], track.cloudName || track.title, { type: track.cloudType || blob.type });
    } catch (error) {
      throw Error('Could not download “' + track.title + '”. ' + error.message);
    }
  }

  async function streamAudio(track) {
    const { data, error } = await audioBucket().createSignedUrl(track.cloudPath, 3600);
    if (error) throw error;
    return data.signedUrl;
  }

  async function sync(manual = false) {
    if (!account) return;
    if (navigator.locks) {
      await navigator.locks.request('my-music-cloud-sync', { ifAvailable: !manual }, lock => {
        if (lock) return syncLibrary(manual);
        if (running) rerun = true;
      });
    } else {
      await syncLibrary(manual);
    }
  }

  async function syncLibrary(manual) {
    if (!account) return;
    if (running) {
      rerun = true;
      return;
    }
    if (!navigator.onLine) {
      status('Offline. Changes will sync when you reconnect.');
      return;
    }
    running = true;
    status('Syncing music and playlists…');
    // Keep a quick manual sync visible long enough to register as feedback.
    const feedback = manual ? new Promise(resolve => setTimeout(resolve, 600)) : Promise.resolve();
    try {
      const changes = await all('syncQueue');
      let failure;
      for (const change of changes) {
        try {
          const entry = await readPending(change);
          if (entry) await upload(change, entry.value);
        } catch (error) {
          failure ||= error;
        }
      }
      if (await pull()) await reload();
      if (failure) throw failure;
      await feedback;
      status('Synced at ' + new Date().toLocaleTimeString() + ' · ' + account.email);
    } catch (error) {
      await reload();
      await feedback;
      status('Sync incomplete. Changes will retry. ' + error.message);
    } finally {
      running = false;
      if (rerun) {
        rerun = false;
        window.requestMyMusicSync();
      }
    }
  }

  function readPending(change) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction([change.collection, 'syncQueue']);
      const pending = tx.objectStore('syncQueue').get(change.id);
      const value = tx.objectStore(change.collection).get(change.itemId);
      tx.oncomplete = () => resolve(pending.result?.version === change.version ? { value: value.result } : null);
      tx.onabort = () => reject(tx.error || Error('Could not read pending changes.'));
    });
  }

  window.initializeMyMusicCloud = initializeCloud;
  window.downloadMyMusicAudio = downloadAudio;
  window.streamMyMusicAudio = streamAudio;
  window.requestMyMusicSync = () => {
    clearTimeout(window.myMusicSyncTimer);
    window.myMusicSyncTimer = setTimeout(sync, 750);
  };
  $('cloudNow').onclick = async () => {
    const button = $('cloudNow');
    button.disabled = true;
    button.classList.add('sync-busy');
    $('cloudNowLabel').textContent = 'Syncing now…';
    try {
      applyOfflineSelections();
      await sync(true);
    } catch (error) {
      status('Sync incomplete. Changes will retry. ' + error.message);
    } finally {
      $('cloudNowLabel').textContent = 'Sync now';
      button.classList.remove('sync-busy');
      button.disabled = false;
    }
  };
  window.addEventListener('online', () => account ? sync() : initializeCloud());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync();
  });
  setInterval(() => {
    if (!document.hidden) sync();
  }, 15000);
})();
