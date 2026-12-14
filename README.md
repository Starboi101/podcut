# Audilio

A private place for podcast and audio-essay episodes in progress: record ideas, play rough cuts with a synced transcript, collect notes that carry over between versions, and share one link that always plays the latest cut.

This is the first prototype. It is a website that you can add to your phone's home screen, where it opens full screen like an app.

## Try it on your phone

1. Open **https://starboi101.github.io/podcut/** in Safari (iPhone) or Chrome (Android).
2. iPhone: tap the Share button, then **Add to Home Screen**. Android: tap the menu, then **Install app**.
3. Open Audilio from your home screen. Tap **Explore an example show** to look around, or start your own.

## What works in this prototype

- **Library**: your shows, episodes (with their stage) and recent ideas. Search, filter, list or grid.
- **Ideas**: record voice memos, write text ideas, add notes, mark what goes in the episode, and send a memo through your phone's share screen.
- **Rough cut**: upload a cut as a new version. Play it with a mini player that grows into a full player. Leave notes on transcript lines or at a time, then resolve or reopen them. Switch between versions.
- **Notes carry over**: a note remembers the words it was left on. On a new version it moves to the same words, or is marked "line not in this cut".
- **Social clips**: pick a 5 to 60 second moment, style it (format, art, captions, colours, font, saved styles) and make a real video to share or save.
- **Edit room**: four tracks (voice, guest, music, room tone). Move clips between tracks, trim, split, ripple delete, duplicate, set volume and fades, mute tracks, zoom, undo and redo. Add music or memos, then save the mix as the next version.
- **Share link and listener view**: the link always plays the live version, shows "What changed", and asks a listener for their name before their first note.

## What is not here yet

- **Everything is stored on the phone.** There is no online storage yet, so a share link only opens on the same phone (use "Preview as listener"). Deleting the app or clearing Safari data deletes your work.
- **No automatic transcripts yet.** You can paste a transcript into a cut. A transcription service will be chosen later.
- **AI clip picks, text-based cutting and teams** are later phases. Shows already record an owner and members so teams can be added without starting over.

## For developers

```sh
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
```

Built with Vite, React and TypeScript, made installable with `vite-plugin-pwa`. All reading and writing of data goes through `src/lib/store.ts` (IndexedDB today), so an online backend can be added in one place. Each push to `main` (and to the prototype branch) publishes to GitHub Pages through `.github/workflows/pages.yml`.
