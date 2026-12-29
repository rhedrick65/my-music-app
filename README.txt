MY MUSIC V3 — cloud sync and offline playback

Set up Supabase once

1. In your Supabase project, run supabase-setup.sql in the SQL Editor.
2. Under Authentication → Users, create and confirm your personal user with
   an email and password. Disable new sign-ups if this is a personal app.
3. Put the project URL and the publishable key into cloud-config.js.
   Use the publishable key only. Keep secret and service-role keys private.
4. Publish index.html, sw.js, cloud-config.js and cloud-sync.js together to
   the existing GitHub Pages publishing folder. Keep the existing icons,
   manifest and Pages URL. The SQL is run in Supabase and need not be hosted.

Use My Music

Open My Music where your existing tracks are stored and sign in. On iPhone,
open the installed Home Screen app if that is where you imported songs.
Sign in with the same account on the other device. Leave each app in the
foreground during the initial sync. Add a song on the PC, wait for the Synced
status, then open your phone app and play it. Repeat in the opposite direction.
While the app is visible, it checks for changes about every 15 seconds. You
can also use Sync now. The cloud status reports upload or download failures.

The app downloads audio for offline playback, so each device needs adequate
storage. Uploads also depend on your project's storage limits and network
connection. Spotify bookmarks sync alongside playlists and imported music.
When two devices edit the same track or playlist, the most recent upload
wins. Items imported separately on different devices have separate IDs.
Deleting a track removes it from the synced library. Its uploaded audio is
retained in private storage, including audio replaced by restoring a backup.

Protect saved music requests persistent device storage. Export backup saves
tracks and playlists into a .mymusic file. Restore merges by ID. For large
libraries, export may exceed phone memory. Keep the original audio files.
Cloud sign-in is intended for your own devices. Downloaded audio remains
in browser storage for offline playback.
